// Black-Scholes options pricing model (Black, Scholes, Merton — 1973).
// Computes the fair price (premium) and the Greeks (Δ, Γ, Θ, V) for a
// European call/put option, assuming no dividends.
//
// Inputs:
//   S     = current underlying price
//   K     = strike price
//   T     = time to expiration in YEARS (e.g. 30 days = 30/365)
//   r     = annual risk-free interest rate (decimal, e.g. 0.05 for 5%)
//   sigma = annual implied volatility (decimal, e.g. 0.30 for 30%)
//   type  = 'call' or 'put'

// Standard normal cumulative distribution function.
// Abramowitz & Stegun approximation (5 decimal places of accuracy).
function normalCdf(x) {
  const a1 =  0.254829592
  const a2 = -0.284496736
  const a3 =  1.421413741
  const a4 = -1.453152027
  const a5 =  1.061405429
  const p  =  0.3275911

  const sign = x < 0 ? -1 : 1
  const ax = Math.abs(x) / Math.sqrt(2)
  const t = 1.0 / (1.0 + p * ax)
  const y = 1.0 - (((((a5 * t + a4) * t) + a3) * t + a2) * t + a1) * t * Math.exp(-ax * ax)
  return 0.5 * (1.0 + sign * y)
}

// Standard normal probability density function.
function normalPdf(x) {
  return Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI)
}

function blackScholes({ S, K, T, r = 0.05, sigma = 0.30, type }) {
  // Edge case: at expiration, return intrinsic value with zero Greeks.
  if (T <= 0) {
    const intrinsic = type === 'call' ? Math.max(0, S - K) : Math.max(0, K - S)
    return { premium: intrinsic, delta: 0, gamma: 0, theta: 0, vega: 0 }
  }

  const sqrtT = Math.sqrt(T)
  const d1 = (Math.log(S / K) + (r + (sigma * sigma) / 2) * T) / (sigma * sqrtT)
  const d2 = d1 - sigma * sqrtT

  const Nd1 = normalCdf(d1)
  const Nd2 = normalCdf(d2)
  const phiD1 = normalPdf(d1)
  const discK = K * Math.exp(-r * T)

  let premium, delta, theta
  if (type === 'call') {
    premium = S * Nd1 - discK * Nd2
    delta   = Nd1
    theta   = -(S * phiD1 * sigma) / (2 * sqrtT) - r * discK * Nd2
  } else {
    premium = discK * normalCdf(-d2) - S * normalCdf(-d1)
    delta   = Nd1 - 1
    theta   = -(S * phiD1 * sigma) / (2 * sqrtT) + r * discK * normalCdf(-d2)
  }

  const gamma = phiD1 / (S * sigma * sqrtT)
  const vega  = (S * phiD1 * sqrtT) / 100   // per 1% change in IV
  const thetaPerDay = theta / 365           // per calendar day

  return {
    premium: Math.max(0, premium),
    delta,
    gamma,
    theta: thetaPerDay,
    vega,
  }
}

// Build a synthesized options chain from a current stock price.
// Returns 3 expirations (7d, 30d, 90d) × 5 strikes (±10%, ±5%, ATM)
// with both call and put for every (expiration, strike) cell.
function buildOptionsChain(symbol, currentPrice, opts = {}) {
  const r = opts.riskFreeRate ?? 0.05
  const sigma = opts.impliedVolatility ?? 0.30

  const now = Date.now()
  const expirations = [
    { label: '1W', daysOut: 7,  expiresAt: new Date(now + 7  * 24 * 3600 * 1000) },
    { label: '1M', daysOut: 30, expiresAt: new Date(now + 30 * 24 * 3600 * 1000) },
    { label: '3M', daysOut: 90, expiresAt: new Date(now + 90 * 24 * 3600 * 1000) },
  ]

  const offsets = [-0.10, -0.05, 0, 0.05, 0.10]
  const strikes = offsets.map(off => Math.max(1, Math.round(currentPrice * (1 + off))))

  const chain = expirations.map(exp => ({
    label: exp.label,
    daysOut: exp.daysOut,
    expiresAt: exp.expiresAt,
    contracts: strikes.map(K => {
      const T = exp.daysOut / 365
      const call = blackScholes({ S: currentPrice, K, T, r, sigma, type: 'call' })
      const put  = blackScholes({ S: currentPrice, K, T, r, sigma, type: 'put'  })
      return { strike: K, call, put }
    }),
  }))

  return {
    symbol,
    currentPrice,
    riskFreeRate: r,
    impliedVolatility: sigma,
    expirations: chain,
  }
}

module.exports = { blackScholes, buildOptionsChain }
