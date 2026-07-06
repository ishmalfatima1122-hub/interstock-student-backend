const express = require('express')
const jwt = require('jsonwebtoken')
const nodemailer = require('nodemailer')
const { OAuth2Client } = require('google-auth-library')
const User = require('../models/User')

const router = express.Router()

const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key-change-this-in-production'
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID
const googleClient = GOOGLE_CLIENT_ID ? new OAuth2Client(GOOGLE_CLIENT_ID) : null

const nameRegex = /^[A-Za-z\s.'-]+$/
const strongPasswordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/

const validateName = (name = '') => {
  const trimmedName = name.trim()
  if (!trimmedName) {
    return 'Please provide name, email, and password'
  }
  if (!nameRegex.test(trimmedName)) {
    return 'Full name must contain letters only. Numbers are not allowed.'
  }
  if (trimmedName.length < 2) {
    return 'Full name must be at least 2 characters'
  }
  return null
}

const validateStrongPassword = (password = '', fieldLabel = 'Password') => {
  if (!strongPasswordRegex.test(password)) {
    return `${fieldLabel} must be at least 8 characters and include uppercase, lowercase, and numbers`
  }
  return null
}

const getTokenFromRequest = (req) => req.headers.authorization?.split(' ')[1]

// Generate JWT token
const generateToken = (userId) => {
  return jwt.sign({ userId }, JWT_SECRET, {
    expiresIn: '30d'
  })
}

// Sign Up
router.post('/signup', async (req, res) => {
  try {
    const { name, email, password, phone } = req.body

    if (!name || !email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Please provide name, email, and password'
      })
    }

    const nameError = validateName(name)
    if (nameError) {
      return res.status(400).json({
        success: false,
        message: nameError
      })
    }

    const passwordError = validateStrongPassword(password)
    if (passwordError) {
      return res.status(400).json({
        success: false,
        message: passwordError
      })
    }

    // Check if user already exists
    const existingUser = await User.findOne({ email: email.toLowerCase() })
    if (existingUser) {
      return res.status(400).json({
        success: false,
        message: 'User with this email already exists'
      })
    }

    // Create new user
    const user = new User({
      name: name.trim(),
      email: email.toLowerCase(),
      password,
      phone: phone || '',
      isActive: true
    })

    await user.save()

    // Generate token
    const token = generateToken(user._id)

    // Return user data (password is automatically excluded by toJSON method)
    res.status(201).json({
      success: true,
      message: 'User registered successfully',
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        avatar: user.avatar,
        isActive: user.isActive
      }
    })
  } catch (error) {
    console.error('Sign up error:', error)
    res.status(500).json({
      success: false,
      message: error.message || 'Server error during registration'
    })
  }
})

// Sign In
router.post('/signin', async (req, res) => {
  try {
    const { email, password } = req.body

    // Validation
    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Please provide email and password'
      })
    }

    // Find user
    const user = await User.findOne({ email: email.toLowerCase() })
    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password'
      })
    }

    // Check password
    const isPasswordValid = await user.comparePassword(password)
    if (!isPasswordValid) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password'
      })
    }

    // Generate token
    const token = generateToken(user._id)

    // Return user data
    res.json({
      success: true,
      message: 'Login successful',
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        avatar: user.avatar,
        isActive: user.isActive
      }
    })
  } catch (error) {
    console.error('Sign in error:', error)
    res.status(500).json({
      success: false,
      message: error.message || 'Server error during login'
    })
  }
})

// Get current user (protected route - requires token)
router.get('/me', async (req, res) => {
  try {
    const token = req.headers.authorization?.split(' ')[1] // Bearer <token>

    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'No token provided'
      })
    }

    const decoded = jwt.verify(token, JWT_SECRET)
    const user = await User.findById(decoded.userId)

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      })
    }

    res.json({
      success: true,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        avatar: user.avatar,
        isActive: user.isActive
      }
    })
  } catch (error) {
    console.error('Get user error:', error)
    res.status(401).json({
      success: false,
      message: 'Invalid or expired token'
    })
  }
})

// Change Password (protected route - requires token)
router.put('/change-password', async (req, res) => {
  try {
    const token = getTokenFromRequest(req)

    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'No token provided'
      })
    }

    const decoded = jwt.verify(token, JWT_SECRET)
    const user = await User.findById(decoded.userId)

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      })
    }

    const { currentPassword, newPassword } = req.body

    // Validation
    if (!currentPassword || !newPassword) {
      return res.status(400).json({
        success: false,
        message: 'Please provide current password and new password'
      })
    }

    const passwordError = validateStrongPassword(newPassword, 'New password')
    if (passwordError) {
      return res.status(400).json({
        success: false,
        message: passwordError
      })
    }

    // Verify current password
    const isCurrentPasswordValid = await user.comparePassword(currentPassword)
    if (!isCurrentPasswordValid) {
      return res.status(401).json({
        success: false,
        message: 'Current password is incorrect'
      })
    }

    // Check if new password is same as current password
    const isSamePassword = await user.comparePassword(newPassword)
    if (isSamePassword) {
      return res.status(400).json({
        success: false,
        message: 'New password must be different from current password'
      })
    }

    // Update password (will be hashed automatically by pre-save hook)
    user.password = newPassword
    await user.save()

    res.json({
      success: true,
      message: 'Password changed successfully'
    })
  } catch (error) {
    console.error('Change password error:', error)
    res.status(500).json({
      success: false,
      message: error.message || 'Server error during password change'
    })
  }
})

// Update Avatar (protected route - requires token)
router.put('/avatar', async (req, res) => {
  try {
    const token = getTokenFromRequest(req)
    if (!token) {
      return res.status(401).json({ success: false, message: 'No token provided' })
    }

    const decoded = jwt.verify(token, JWT_SECRET)
    const user = await User.findById(decoded.userId)
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' })
    }

    const { avatar } = req.body
    if (typeof avatar !== 'string') {
      return res.status(400).json({ success: false, message: 'Avatar must be a string' })
    }

    user.avatar = avatar
    await user.save()

    res.json({
      success: true,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        avatar: user.avatar,
        isActive: user.isActive
      }
    })
  } catch (error) {
    console.error('Update avatar error:', error)
    res.status(500).json({ success: false, message: 'Failed to update avatar' })
  }
})

// Google Sign-In
router.post('/google', async (req, res) => {
  try {
    if (!googleClient) {
      return res.status(500).json({
        success: false,
        message: 'Google Sign-In is not configured on the server'
      })
    }

    const { credential } = req.body
    if (!credential) {
      return res.status(400).json({
        success: false,
        message: 'Google credential is required'
      })
    }

    const ticket = await googleClient.verifyIdToken({
      idToken: credential,
      audience: GOOGLE_CLIENT_ID
    })

    const payload = ticket.getPayload()
    const { sub: googleId, email, name, picture, email_verified } = payload

    if (!email_verified) {
      return res.status(401).json({
        success: false,
        message: 'Google email is not verified'
      })
    }

    const normalizedEmail = email.toLowerCase()
    let user = await User.findOne({ $or: [{ googleId }, { email: normalizedEmail }] })

    if (user) {
      if (!user.googleId) {
        user.googleId = googleId
      }
      if (picture && !user.avatar) {
        user.avatar = picture
      }
      await user.save()
    } else {
      const safeName = (name || email.split('@')[0]).replace(/[^A-Za-z\s.'-]/g, '').trim() || 'User'
      user = await User.create({
        name: safeName,
        email: normalizedEmail,
        googleId,
        avatar: picture || '',
        isActive: true
      })
    }

    const token = generateToken(user._id)

    res.json({
      success: true,
      message: 'Google sign-in successful',
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        avatar: user.avatar,
        isActive: user.isActive
      }
    })
  } catch (error) {
    console.error('Google sign-in error:', error)
    res.status(401).json({
      success: false,
      message: 'Invalid Google credential'
    })
  }
})

// Forgot Password — send reset email
router.post('/forgot-password', async (req, res) => {
  try {
    const { email } = req.body
    if (!email) {
      return res.status(400).json({ success: false, message: 'Please provide your email' })
    }

    const user = await User.findOne({ email: email.toLowerCase() })
    // Always return success to prevent email enumeration
    if (!user) {
      return res.json({ success: true, message: 'If this email exists, a reset link has been sent.' })
    }

    const resetToken = jwt.sign(
      { userId: user._id, type: 'password-reset' },
      JWT_SECRET,
      { expiresIn: '15m' }
    )

    const resetLink = `${process.env.FRONTEND_URL}/create-password?token=${resetToken}`

    const transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS,
      },
    })

    await transporter.sendMail({
      from: `"InterStock" <${process.env.EMAIL_USER}>`,
      to: user.email,
      subject: 'Reset your InterStock password',
      html: `
        <div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px;border:1px solid #e5e7eb;border-radius:8px;">
          <h2 style="color:#1a1a2e;font-size:20px;margin-bottom:8px;">Password Reset Request</h2>
          <p style="color:#6b7280;font-size:14px;">Hi ${user.name},</p>
          <p style="color:#6b7280;font-size:14px;">Click the button below to reset your password. This link expires in <strong>15 minutes</strong>.</p>
          <a href="${resetLink}" style="display:inline-block;margin:16px 0;padding:12px 24px;background:#6366f1;color:#fff;text-decoration:none;border-radius:6px;font-size:14px;font-weight:600;">
            Reset Password
          </a>
          <p style="color:#9ca3af;font-size:12px;">If you did not request this, you can safely ignore this email.</p>
        </div>
      `,
    })

    res.json({ success: true, message: 'If this email exists, a reset link has been sent.' })
  } catch (error) {
    console.error('Forgot password error:', error)
    res.status(500).json({ success: false, message: 'Failed to send reset email. Please try again.' })
  }
})

// Reset Password — verify token and update password
router.post('/reset-password', async (req, res) => {
  try {
    const { token, newPassword } = req.body

    if (!token || !newPassword) {
      return res.status(400).json({ success: false, message: 'Token and new password are required' })
    }

    let decoded
    try {
      decoded = jwt.verify(token, JWT_SECRET)
    } catch {
      return res.status(400).json({ success: false, message: 'Reset link is invalid or has expired' })
    }

    if (decoded.type !== 'password-reset') {
      return res.status(400).json({ success: false, message: 'Invalid reset token' })
    }

    const passwordError = validateStrongPassword(newPassword, 'Password')
    if (passwordError) {
      return res.status(400).json({ success: false, message: passwordError })
    }

    const user = await User.findById(decoded.userId)
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' })
    }

    user.password = newPassword
    await user.save()

    res.json({ success: true, message: 'Password reset successfully. You can now log in.' })
  } catch (error) {
    console.error('Reset password error:', error)
    res.status(500).json({ success: false, message: 'Failed to reset password. Please try again.' })
  }
})

module.exports = router
