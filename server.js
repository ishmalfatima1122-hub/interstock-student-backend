const express = require('express')
const http = require('http')
const mongoose = require('mongoose')
const cors = require('cors')
const dns = require('dns')
require('dotenv').config()

dns.setServers(['8.8.8.8', '1.1.1.1'])

const app = express()
const httpServer = http.createServer(app)

// Initialise Socket.IO for student direct messaging
const { init: initSocket } = require('./socket')
initSocket(httpServer)

// Middleware
app.use(cors())
app.use(express.json({ limit: '25mb' }))
app.use(express.urlencoded({ extended: true, limit: '25mb' }))

// Routes
app.use('/api/auth', require('./routes/auth'))
app.use('/api/student', require('./routes/student'))
app.use('/api/chat', require('./routes/chat'))
app.use('/api/chatbot', require('./routes/chatbot'))
app.use('/api/stocks', require('./routes/stocks'))
app.use('/api/portfolio', require('./routes/portfolio'))
app.use('/api/submissions', require('./routes/submissions'))
app.use('/api/options', require('./routes/options'))
app.use('/api/achievements', require('./routes/achievements'))

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'OK', message: 'Server is running' })
})

// Connect to MongoDB
mongoose.connect(process.env.MONGO_URI || 'mongodb://localhost:27017/inter-stock', {
  useNewUrlParser: true,
  useUnifiedTopology: true,
})
  .then(() => {
    console.log('Connected to MongoDB')
  })
  .catch((error) => {
    console.error('MongoDB connection error:', error)
  })

const PORT = process.env.PORT || 5001

httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`Server is running on port ${PORT}`)
  console.log(`Network: http://0.0.0.0:${PORT}`)
})