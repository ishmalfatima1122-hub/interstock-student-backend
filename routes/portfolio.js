const express = require('express')
const router = express.Router()
const authMiddleware = require('../middleware/auth')
const Portfolio = require('../models/Portfolio')
const Order = require('../models/Order')

// All routes require authentication
router.use(authMiddleware)

// ──────────────────────────────────────────────────────────
// GET /api/portfolio
// Get or create user's portfolio
// ──────────────────────────────────────────────────────────
router.get('/', async (req, res) => {
  try {
    const DEFAULT_BALANCE = 50000

    let portfolio = await Portfolio.findOne({ userId: req.user._id })
    if (!portfolio) {
      portfolio = await Portfolio.create({ userId: req.user._id })
    } else if (
      portfolio.balance === 0 &&
      portfolio.holdings.length === 0 &&
      portfolio.futuresPositions.length === 0
    ) {
      // Fix stale/empty portfolios created before the balance system was added
      portfolio.balance = DEFAULT_BALANCE
      portfolio.initialBalance = DEFAULT_BALANCE
      await portfolio.save()
    }
    res.json({ success: true, portfolio })
  } catch (error) {
    console.error('Get portfolio error:', error)
    res.status(500).json({ success: false, message: 'Failed to fetch portfolio' })
  }
})

// ──────────────────────────────────────────────────────────
// POST /api/portfolio/stock/buy
// Buy stocks - deducts balance, adds/updates holding
// Body: { symbol, name, shares, price }
// ──────────────────────────────────────────────────────────
router.post('/stock/buy', async (req, res) => {
  try {
    const { symbol, name, shares, price } = req.body

    if (!symbol || !shares || !price || shares <= 0 || price <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid order parameters' })
    }

    const total = shares * price

    let portfolio = await Portfolio.findOne({ userId: req.user._id })
    if (!portfolio) {
      portfolio = await Portfolio.create({ userId: req.user._id })
    }

    // Safeguard: check available balance
    const availableBalance = portfolio.getAvailableBalance()
    if (total > availableBalance) {
      return res.status(400).json({
        success: false,
        message: `Insufficient balance. Available: $${availableBalance.toFixed(2)}, Required: $${total.toFixed(2)}`,
      })
    }

    // Deduct balance
    portfolio.balance -= total

    // Update or add holding
    const existingHolding = portfolio.holdings.find(h => h.symbol === symbol)
    if (existingHolding) {
      const newTotalInvested = existingHolding.totalInvested + total
      const newShares = existingHolding.shares + shares
      existingHolding.avgPrice = newTotalInvested / newShares
      existingHolding.shares = newShares
      existingHolding.totalInvested = newTotalInvested
      if (name) existingHolding.name = name
    } else {
      portfolio.holdings.push({
        symbol,
        name: name || symbol,
        shares,
        avgPrice: price,
        totalInvested: total,
      })
    }

    await portfolio.save()

    // Record the order
    await Order.create({
      userId: req.user._id,
      type: 'stock',
      action: 'buy',
      symbol,
      name: name || symbol,
      quantity: shares,
      price,
      total,
    })

    res.json({ success: true, portfolio, message: `Bought ${shares.toFixed(4)} shares of ${symbol}` })
  } catch (error) {
    console.error('Buy stock error:', error)
    res.status(500).json({ success: false, message: 'Failed to execute buy order' })
  }
})

// ──────────────────────────────────────────────────────────
// POST /api/portfolio/stock/sell
// Sell stocks - adds to balance, reduces holding
// Body: { symbol, shares, price }
// ──────────────────────────────────────────────────────────
router.post('/stock/sell', async (req, res) => {
  try {
    const { symbol, shares, price } = req.body

    if (!symbol || !shares || !price || shares <= 0 || price <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid order parameters' })
    }

    const portfolio = await Portfolio.findOne({ userId: req.user._id })
    if (!portfolio) {
      return res.status(400).json({ success: false, message: 'Portfolio not found' })
    }

    const holding = portfolio.holdings.find(h => h.symbol === symbol)
    if (!holding || holding.shares < shares) {
      return res.status(400).json({
        success: false,
        message: `Insufficient shares. You own ${holding ? holding.shares.toFixed(4) : 0} shares of ${symbol}`,
      })
    }

    const total = shares * price
    const pnl = (price - holding.avgPrice) * shares

    // Add to balance
    portfolio.balance += total

    // Reduce holding
    holding.shares -= shares
    holding.totalInvested = holding.shares * holding.avgPrice

    // Remove holding if no shares left
    if (holding.shares <= 0.0001) {
      portfolio.holdings = portfolio.holdings.filter(h => h.symbol !== symbol)
    }

    await portfolio.save()

    await Order.create({
      userId: req.user._id,
      type: 'stock',
      action: 'sell',
      symbol,
      name: holding.name || symbol,
      quantity: shares,
      price,
      total,
      pnl,
    })

    res.json({ success: true, portfolio, message: `Sold ${shares.toFixed(4)} shares of ${symbol}`, pnl })
  } catch (error) {
    console.error('Sell stock error:', error)
    res.status(500).json({ success: false, message: 'Failed to execute sell order' })
  }
})

// ──────────────────────────────────────────────────────────
// POST /api/portfolio/futures/open
// Open a futures position
// Body: { symbol, name, direction, contracts, entryPrice, leverage }
// ──────────────────────────────────────────────────────────
router.post('/futures/open', async (req, res) => {
  try {
    const { symbol, name, direction, contracts, entryPrice, leverage } = req.body

    if (!symbol || !direction || !contracts || !entryPrice || !leverage) {
      return res.status(400).json({ success: false, message: 'Invalid futures order parameters' })
    }

    if (!['long', 'short'].includes(direction)) {
      return res.status(400).json({ success: false, message: 'Direction must be long or short' })
    }

    if (contracts <= 0 || entryPrice <= 0 || leverage <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid values' })
    }

    let portfolio = await Portfolio.findOne({ userId: req.user._id })
    if (!portfolio) {
      portfolio = await Portfolio.create({ userId: req.user._id })
    }

    const contractValue = entryPrice * contracts
    const marginRequired = contractValue / leverage

    // Safeguard: check available balance for margin
    const availableBalance = portfolio.getAvailableBalance()
    if (marginRequired > availableBalance) {
      return res.status(400).json({
        success: false,
        message: `Insufficient margin. Available: $${availableBalance.toFixed(2)}, Required: $${marginRequired.toFixed(2)}`,
      })
    }

    // Deduct margin from balance
    portfolio.balance -= marginRequired

    // Add futures position
    portfolio.futuresPositions.push({
      symbol,
      name: name || symbol,
      direction,
      contracts,
      entryPrice,
      leverage,
      marginUsed: marginRequired,
      contractValue,
    })

    await portfolio.save()

    await Order.create({
      userId: req.user._id,
      type: 'futures',
      action: direction === 'long' ? 'long' : 'short',
      symbol,
      name: name || symbol,
      quantity: contracts,
      price: entryPrice,
      total: contractValue,
      leverage,
      direction,
      contracts,
      marginUsed: marginRequired,
    })

    res.json({
      success: true,
      portfolio,
      message: `Opened ${direction} position: ${contracts} contract(s) of ${symbol} at ${leverage}x leverage`,
    })
  } catch (error) {
    console.error('Open futures error:', error)
    res.status(500).json({ success: false, message: 'Failed to open futures position' })
  }
})

// ──────────────────────────────────────────────────────────
// POST /api/portfolio/futures/close
// Close a futures position
// Body: { positionId, currentPrice }
// ──────────────────────────────────────────────────────────
router.post('/futures/close', async (req, res) => {
  try {
    const { positionId, currentPrice } = req.body

    if (!positionId || !currentPrice || currentPrice <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid parameters' })
    }

    const portfolio = await Portfolio.findOne({ userId: req.user._id })
    if (!portfolio) {
      return res.status(400).json({ success: false, message: 'Portfolio not found' })
    }

    const position = portfolio.futuresPositions.id(positionId)
    if (!position) {
      return res.status(400).json({ success: false, message: 'Position not found' })
    }

    // Calculate P&L with leverage
    const priceChange = currentPrice - position.entryPrice
    const pnl = position.direction === 'long'
      ? priceChange * position.contracts * position.leverage
      : -priceChange * position.contracts * position.leverage

    // Return margin + P&L to balance (safeguard: minimum 0)
    const returnAmount = Math.max(0, position.marginUsed + pnl)
    portfolio.balance += returnAmount

    // Record the close order
    await Order.create({
      userId: req.user._id,
      type: 'futures',
      action: 'close_futures',
      symbol: position.symbol,
      name: position.name,
      quantity: position.contracts,
      price: currentPrice,
      total: returnAmount,
      leverage: position.leverage,
      direction: position.direction,
      contracts: position.contracts,
      marginUsed: position.marginUsed,
      pnl,
    })

    // Remove position
    portfolio.futuresPositions.pull(positionId)
    await portfolio.save()

    res.json({
      success: true,
      portfolio,
      pnl,
      message: `Closed ${position.direction} position on ${position.symbol}. P&L: $${pnl.toFixed(2)}`,
    })
  } catch (error) {
    console.error('Close futures error:', error)
    res.status(500).json({ success: false, message: 'Failed to close futures position' })
  }
})

// ──────────────────────────────────────────────────────────
// GET /api/portfolio/orders
// Get order/transaction history
// ──────────────────────────────────────────────────────────
router.get('/orders', async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 50
    const orders = await Order.find({ userId: req.user._id })
      .sort({ createdAt: -1 })
      .limit(limit)

    res.json({ success: true, orders })
  } catch (error) {
    console.error('Get orders error:', error)
    res.status(500).json({ success: false, message: 'Failed to fetch orders' })
  }
})

// ──────────────────────────────────────────────────────────
// POST /api/portfolio/reset
// Reset portfolio to initial state (for demo/testing)
// ──────────────────────────────────────────────────────────
router.post('/reset', async (req, res) => {
  try {
    let portfolio = await Portfolio.findOne({ userId: req.user._id })
    if (portfolio) {
      portfolio.balance = portfolio.initialBalance
      portfolio.holdings = []
      portfolio.futuresPositions = []
      await portfolio.save()
    } else {
      portfolio = await Portfolio.create({ userId: req.user._id })
    }

    // Clear order history
    await Order.deleteMany({ userId: req.user._id })

    res.json({ success: true, portfolio, message: 'Portfolio reset to initial state' })
  } catch (error) {
    console.error('Reset portfolio error:', error)
    res.status(500).json({ success: false, message: 'Failed to reset portfolio' })
  }
})

module.exports = router
