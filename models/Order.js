const mongoose = require('mongoose')

const orderSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  },
  type: {
    type: String,
    enum: ['stock', 'futures', 'options'],
    required: true,
  },
  action: {
    type: String,
    enum: ['buy', 'sell', 'short', 'cover', 'long', 'close_futures', 'open_option', 'close_option'],
    required: true,
  },
  symbol: {
    type: String,
    required: true,
  },
  name: {
    type: String,
    default: '',
  },
  quantity: {
    type: Number,
    required: true,
  },
  price: {
    type: Number,
    required: true,
  },
  total: {
    type: Number,
    required: true,
  },
  // Futures-specific fields
  leverage: { type: Number, default: null },
  direction: { type: String, enum: ['long', 'short', null], default: null },
  contracts: { type: Number, default: null },
  marginUsed: { type: Number, default: null },
  pnl: { type: Number, default: null },
}, {
  timestamps: true,
})

// Index for efficient querying
orderSchema.index({ userId: 1, createdAt: -1 })

module.exports = mongoose.model('Order', orderSchema)
