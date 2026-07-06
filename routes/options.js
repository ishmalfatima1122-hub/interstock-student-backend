const express = require('express')
const router = express.Router()
const authMiddleware = require('../middleware/auth')
const Portfolio = require('../models/Portfolio')
const Order = require('../models/Order')
const { blackScholes, buildOptionsChain } = require('../utils/optionsPricing')

// All endpoints require auth
router.use(authMiddleware)

// Helper: fetch the live underlying price from Yahoo Finance's public chart
// endpoint. Matches the pattern used in routes/stocks.js so we don't pull in
// an extra npm dependency.
const YF_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
}

async function getLivePrice(symbol) {
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1d&interval=1d`
    const res = await fetch(url, { headers: YF_HEADERS })
    if (!res.ok) return null
    const json = await res.json()
    return json.chart?.result?.[0]?.meta?.regularMarketPrice || null
  } catch (err) {
    console.error('Yahoo quote error:', err?.message || err)
    return null
  }
}

// ──────────────────────────────────────────────────────────
// GET /api/options/chain/:symbol
// Returns 3 expirations × 5 strikes with computed call+put for each.
// ──────────────────────────────────────────────────────────
router.get('/chain/:symbol', async (req, res) => {
  try {
    const symbol = req.params.symbol.toUpperCase()
    const livePrice = await getLivePrice(symbol)
    if (!livePrice) {
      return res.status(404).json({ success: false, message: `Could not fetch price for ${symbol}` })
    }
    const chain = buildOptionsChain(symbol, livePrice)
    res.json({ success: true, chain })
  } catch (error) {
    console.error('Build chain error:', error)
    res.status(500).json({ success: false, message: 'Failed to build options chain' })
  }
})

// ──────────────────────────────────────────────────────────
// POST /api/options/buy
// Open a long call or long put.
// Body: { symbol, type, strike, expiration (ISO date), contracts }
// Premium is recomputed on the server (never trust the client).
// Cost = premium × 100 × contracts is debited from the user's balance.
// ──────────────────────────────────────────────────────────
router.post('/buy', async (req, res) => {
  try {
    const { symbol, type, strike, expiration, contracts } = req.body

    if (!symbol || !type || !strike || !expiration || !contracts) {
      return res.status(400).json({ success: false, message: 'Missing fields' })
    }
    if (!['call', 'put'].includes(type)) {
      return res.status(400).json({ success: false, message: 'type must be call or put' })
    }
    if (contracts <= 0 || strike <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid contract or strike' })
    }

    const expDate = new Date(expiration)
    const msToExp = expDate.getTime() - Date.now()
    if (msToExp <= 0) {
      return res.status(400).json({ success: false, message: 'Expiration is in the past' })
    }

    const livePrice = await getLivePrice(symbol)
    if (!livePrice) {
      return res.status(404).json({ success: false, message: `Could not fetch price for ${symbol}` })
    }

    const T = msToExp / (1000 * 60 * 60 * 24 * 365)
    const { premium } = blackScholes({
      S: livePrice, K: Number(strike), T, type,
    })

    const totalCost = premium * 100 * Number(contracts)

    let portfolio = await Portfolio.findOne({ userId: req.user._id })
    if (!portfolio) portfolio = await Portfolio.create({ userId: req.user._id })

    const available = portfolio.getAvailableBalance()
    if (totalCost > available) {
      return res.status(400).json({
        success: false,
        message: `Insufficient balance. Available: $${available.toFixed(2)}, Required: $${totalCost.toFixed(2)}`,
      })
    }

    portfolio.balance -= totalCost
    portfolio.optionPositions.push({
      symbol: symbol.toUpperCase(),
      type,
      strike: Number(strike),
      expiration: expDate,
      contracts: Number(contracts),
      premiumPaid: premium,
      totalCost,
    })
    await portfolio.save()

    await Order.create({
      userId: req.user._id,
      type: 'options',
      action: 'open_option',
      symbol: symbol.toUpperCase(),
      name: `${symbol.toUpperCase()} ${type.toUpperCase()} $${strike} ${expDate.toISOString().slice(0,10)}`,
      quantity: Number(contracts),
      price: premium,
      total: totalCost,
    })

    res.json({
      success: true,
      portfolio,
      premium,
      totalCost,
      message: `Bought ${contracts} ${type} contract(s) on ${symbol} at strike $${strike}`,
    })
  } catch (error) {
    console.error('Buy option error:', error)
    res.status(500).json({ success: false, message: 'Failed to buy option' })
  }
})

// ──────────────────────────────────────────────────────────
// POST /api/options/close
// Sell-to-close a long position at the current Black-Scholes premium.
// Body: { positionId }
// P&L = (current premium - premium paid) × 100 × contracts
// ──────────────────────────────────────────────────────────
router.post('/close', async (req, res) => {
  try {
    const { positionId } = req.body
    if (!positionId) {
      return res.status(400).json({ success: false, message: 'positionId required' })
    }

    const portfolio = await Portfolio.findOne({ userId: req.user._id })
    if (!portfolio) {
      return res.status(404).json({ success: false, message: 'Portfolio not found' })
    }

    const position = portfolio.optionPositions.id(positionId)
    if (!position) {
      return res.status(404).json({ success: false, message: 'Position not found' })
    }

    const msToExp = position.expiration.getTime() - Date.now()
    if (msToExp <= 0) {
      return res.status(400).json({ success: false, message: 'Position has expired and cannot be closed' })
    }

    const livePrice = await getLivePrice(position.symbol)
    if (!livePrice) {
      return res.status(404).json({ success: false, message: `Could not fetch price for ${position.symbol}` })
    }

    const T = msToExp / (1000 * 60 * 60 * 24 * 365)
    const { premium: currentPremium } = blackScholes({
      S: livePrice, K: position.strike, T, type: position.type,
    })

    const proceeds = currentPremium * 100 * position.contracts
    const pnl = proceeds - position.totalCost

    portfolio.balance += proceeds
    portfolio.optionPositions.pull(positionId)
    await portfolio.save()

    await Order.create({
      userId: req.user._id,
      type: 'options',
      action: 'close_option',
      symbol: position.symbol,
      name: `${position.symbol} ${position.type.toUpperCase()} $${position.strike}`,
      quantity: position.contracts,
      price: currentPremium,
      total: proceeds,
      pnl,
    })

    res.json({
      success: true,
      portfolio,
      proceeds,
      pnl,
      currentPremium,
      message: `Closed ${position.contracts} ${position.type} contract(s) on ${position.symbol}. P&L: $${pnl.toFixed(2)}`,
    })
  } catch (error) {
    console.error('Close option error:', error)
    res.status(500).json({ success: false, message: 'Failed to close position' })
  }
})

// ──────────────────────────────────────────────────────────
// GET /api/options/positions
// Returns the user's option positions with live computed
// currentPremium, currentValue, and unrealized P&L.
// ──────────────────────────────────────────────────────────
router.get('/positions', async (req, res) => {
  try {
    const portfolio = await Portfolio.findOne({ userId: req.user._id })
    if (!portfolio) return res.json({ success: true, positions: [] })

    // Cache live prices to avoid duplicate Yahoo calls
    const priceCache = {}
    const positions = []

    for (const p of portfolio.optionPositions) {
      if (!(p.symbol in priceCache)) {
        priceCache[p.symbol] = await getLivePrice(p.symbol)
      }
      const livePrice = priceCache[p.symbol]
      const msToExp = p.expiration.getTime() - Date.now()
      const expired = msToExp <= 0

      let currentPremium = 0
      if (livePrice && !expired) {
        const T = msToExp / (1000 * 60 * 60 * 24 * 365)
        currentPremium = blackScholes({
          S: livePrice, K: p.strike, T, type: p.type,
        }).premium
      } else if (livePrice && expired) {
        // Intrinsic value at expiration
        currentPremium = p.type === 'call'
          ? Math.max(0, livePrice - p.strike)
          : Math.max(0, p.strike - livePrice)
      }

      const currentValue = currentPremium * 100 * p.contracts
      const pnl = currentValue - p.totalCost

      positions.push({
        _id: p._id,
        symbol: p.symbol,
        type: p.type,
        strike: p.strike,
        expiration: p.expiration,
        contracts: p.contracts,
        premiumPaid: p.premiumPaid,
        totalCost: p.totalCost,
        livePrice,
        currentPremium,
        currentValue,
        pnl,
        expired,
        openedAt: p.openedAt,
      })
    }

    res.json({ success: true, positions })
  } catch (error) {
    console.error('Get positions error:', error)
    res.status(500).json({ success: false, message: 'Failed to fetch positions' })
  }
})

module.exports = router
