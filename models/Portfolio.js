const mongoose = require('mongoose')

const holdingSchema = new mongoose.Schema({
  symbol: { type: String, required: true },
  name: { type: String, default: '' },
  shares: { type: Number, required: true, default: 0 },
  avgPrice: { type: Number, required: true, default: 0 },
  totalInvested: { type: Number, required: true, default: 0 },
}, { _id: false })

const futuresPositionSchema = new mongoose.Schema({
  symbol: { type: String, required: true },
  name: { type: String, default: '' },
  direction: { type: String, enum: ['long', 'short'], required: true },
  contracts: { type: Number, required: true },
  entryPrice: { type: Number, required: true },
  leverage: { type: Number, required: true, default: 10 },
  marginUsed: { type: Number, required: true },
  contractValue: { type: Number, required: true },
  openedAt: { type: Date, default: Date.now },
}, { _id: true })

const optionPositionSchema = new mongoose.Schema({
  symbol:        { type: String, required: true, uppercase: true },
  type:          { type: String, enum: ['call', 'put'], required: true },
  strike:        { type: Number, required: true },
  expiration:    { type: Date,   required: true },
  contracts:     { type: Number, required: true, min: 1 },
  premiumPaid:   { type: Number, required: true }, // per share
  totalCost:     { type: Number, required: true }, // premiumPaid * 100 * contracts
  openedAt:      { type: Date,   default: Date.now },
}, { _id: true })

const portfolioSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    unique: true,
  },
  balance: {
    type: Number,
    required: true,
    default: 50000, // Starting balance: $50,000
    min: [0, 'Balance cannot be negative'],
  },
  initialBalance: {
    type: Number,
    required: true,
    default: 50000,
  },
  holdings: [holdingSchema],
  futuresPositions: [futuresPositionSchema],
  optionPositions: [optionPositionSchema],
}, {
  timestamps: true,
})

// Get total invested in stock holdings
portfolioSchema.methods.getTotalInvested = function () {
  return this.holdings.reduce((sum, h) => sum + h.totalInvested, 0)
}

// Get total margin locked in futures
portfolioSchema.methods.getTotalMarginUsed = function () {
  return this.futuresPositions.reduce((sum, p) => sum + p.marginUsed, 0)
}

// Get available balance (balance minus locked margin)
portfolioSchema.methods.getAvailableBalance = function () {
  return this.balance - this.getTotalMarginUsed()
}

module.exports = mongoose.model('Portfolio', portfolioSchema)
