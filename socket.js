const { Server } = require('socket.io')
const jwt = require('jsonwebtoken')
const User = require('./models/User')

const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key-change-this-in-production'

let io = null

const init = (httpServer) => {
  io = new Server(httpServer, {
    cors: { origin: '*', methods: ['GET', 'POST'] },
  })

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth.token
      if (!token) return next(new Error('No token'))
      const decoded = jwt.verify(token, JWT_SECRET)
      const user = await User.findById(decoded.userId).select('_id name')
      if (!user) return next(new Error('User not found'))
      socket.userId = String(user._id)
      socket.userName = user.name
      next()
    } catch {
      next(new Error('Auth failed'))
    }
  })

  io.on('connection', (socket) => {
    // Each student joins their own room so DMs can be delivered
    socket.join(socket.userId)

    socket.on('disconnect', () => {})
  })

  return io
}

const getIO = () => io

module.exports = { init, getIO }
