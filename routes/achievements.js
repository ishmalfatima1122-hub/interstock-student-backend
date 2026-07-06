const express = require('express')
const router = express.Router()
const authMiddleware = require('../middleware/auth')
const Portfolio = require('../models/Portfolio')
const Order = require('../models/Order')
const QuizSubmission = require('../models/QuizSubmission')
const AssignmentSubmission = require('../models/AssignmentSubmission')
const ChatRoomMessage = require('../models/ChatRoomMessage')
const Message = require('../models/Message')
const UserAchievement = require('../models/UserAchievement')
const { computeUserRankScore, computeLeaderboardPosition } = require('../utils/rank')

// ────────────────────────────────────────────────────────────────

const ACHIEVEMENT_DEFINITIONS = [
  {
    key: 'first_profit',
    title: 'First Profit',
    description: 'Achieved your first profitable trade',
    category: 'Trading Milestone',
    icon: 'Trophy',
    iconColor: 'text-green-600',
    bgColor: 'bg-green-50',
    progressColor: 'bg-green-500',
    requirements: [
      'Execute at least 1 trade',
      'Achieve a positive return on the trade',
    ],
  },
  {
    key: 'risk_master',
    title: 'Risk Master',
    description: 'Maintained a diversified portfolio for 30 days',
    category: 'Skill Certificate',
    icon: 'Shield',
    iconColor: 'text-blue-600',
    bgColor: 'bg-blue-50',
    progressColor: 'bg-blue-500',
    requirements: [
      'Hold at least 3 different assets',
      'Maintain qualifying portfolio for 30 days',
    ],
  },
  {
    key: 'diversification_pro',
    title: 'Diversification Pro',
    description: 'Built a well-diversified portfolio across multiple stocks',
    category: 'Skill Certificate',
    icon: 'Eye',
    iconColor: 'text-purple-600',
    bgColor: 'bg-purple-50',
    progressColor: 'bg-purple-500',
    requirements: [
      'Hold at least 5 different stocks',
      'No single stock exceeds 30% of total portfolio value',
    ],
  },
  {
    key: 'quiz_champion',
    title: 'Quiz Champion',
    description: 'Score 80%+ on 10 quizzes',
    category: 'Learning Award',
    icon: 'BookOpen',
    iconColor: 'text-orange-600',
    bgColor: 'bg-orange-50',
    progressColor: 'bg-orange-500',
    requirements: [
      'Submit at least 10 quizzes',
      'Score 80% or higher on each quiz',
    ],
  },
  {
    key: 'assignment_streak',
    title: 'Assignment Streak',
    description: 'Submit and pass 5 graded assignments',
    category: 'Learning Award',
    icon: 'Target',
    iconColor: 'text-red-600',
    bgColor: 'bg-red-50',
    progressColor: 'bg-red-500',
    requirements: [
      'Submit 5 assignments',
      'Each must be graded by the teacher',
    ],
  },
  {
    key: 'social_trader',
    title: 'Social Trader',
    description: 'Active in community discussions',
    category: 'Community Badge',
    icon: 'MessageCircle',
    iconColor: 'text-teal-600',
    bgColor: 'bg-teal-50',
    progressColor: 'bg-teal-500',
    requirements: [
      'Send at least 100 messages in chat rooms',
      'Participate in at least 3 different chat rooms',
    ],
  },
  {
    key: 'top_performer',
    title: 'Top Performer',
    description: 'Ranked in top 10% of your class',
    category: 'Ranking Title',
    icon: 'Crown',
    iconColor: 'text-purple-600',
    bgColor: 'bg-purple-50',
    progressColor: 'bg-purple-500',
    requirements: [
      'Achieve a rank score in the top 10% of all students',
      'Stay above the threshold to keep this title',
    ],
  },
]

// ────────────────────────────────────────────────────────────────
// PROGRESS COMPUTATION — pulls real data from database
// Each function returns: { current, total, completed, text, percentage }
// ────────────────────────────────────────────────────────────────

async function computeFirstProfit(userId) {
  const portfolio = await Portfolio.findOne({ userId })
  const initial = portfolio?.initialBalance || 50000
  const balance = portfolio?.balance || initial
  const tradeCount = await Order.countDocuments({ userId })
  const inProfit = balance > initial && tradeCount > 0
  return {
    current: inProfit ? 1 : 0,
    total: 1,
    completed: inProfit,
    text: inProfit ? '1/1 completed' : `${tradeCount} trades, P/L ${(balance - initial).toFixed(2)}`,
    percentage: inProfit ? 100 : Math.min(50, tradeCount * 25),
  }
}

async function computeRiskMaster(userId) {
  const portfolio = await Portfolio.findOne({ userId })
  if (!portfolio) {
    return { current: 0, total: 30, completed: false, text: '0/30 days', percentage: 0 }
  }
  const distinctAssets = portfolio.holdings.length
    + (portfolio.futuresPositions.length > 0 ? 1 : 0)
    + (portfolio.optionPositions.length > 0 ? 1 : 0)
  if (distinctAssets < 3) {
    return {
      current: 0,
      total: 30,
      completed: false,
      text: `${distinctAssets}/3 asset types held`,
      percentage: Math.round((distinctAssets / 3) * 30),
    }
  }
  const portfolioCreatedAt = portfolio.createdAt || portfolio.updatedAt || new Date()
  const daysHeld = Math.floor((Date.now() - new Date(portfolioCreatedAt).getTime()) / 86400000)
  const current = Math.min(daysHeld, 30)
  return {
    current,
    total: 30,
    completed: current >= 30,
    text: `${current}/30 days`,
    percentage: Math.round((current / 30) * 100),
  }
}

async function computeDiversificationPro(userId) {
  const portfolio = await Portfolio.findOne({ userId })
  const holdings = portfolio?.holdings || []
  const distinctSymbols = new Set(holdings.map(h => h.symbol)).size
  const totalInvested = holdings.reduce((s, h) => s + (h.totalInvested || 0), 0)
  const maxSingle = totalInvested > 0
    ? Math.max(...holdings.map(h => h.totalInvested / totalInvested))
    : 0
  const concentrationOk = maxSingle <= 0.3 || distinctSymbols === 0
  const completed = distinctSymbols >= 5 && concentrationOk
  return {
    current: Math.min(distinctSymbols, 5),
    total: 5,
    completed,
    text: `${distinctSymbols}/5 stocks`
      + (totalInvested > 0 ? ` · top ${Math.round(maxSingle * 100)}%` : ''),
    percentage: Math.round((Math.min(distinctSymbols, 5) / 5) * 100),
  }
}

async function computeQuizChampion(userId) {
  const subs = await QuizSubmission.find({ student: userId })
  const highScores = subs.filter(s => {
    if (s.percentage != null && s.percentage >= 80) return true
    if (s.marks != null && s.marks >= 80) return true
    return false
  }).length
  const current = Math.min(highScores, 10)
  return {
    current,
    total: 10,
    completed: highScores >= 10,
    text: `${highScores}/10 quizzes 80%+`,
    percentage: Math.round((current / 10) * 100),
  }
}

async function computeAssignmentStreak(userId) {
  const graded = await AssignmentSubmission.countDocuments({
    student: userId,
    marks: { $ne: null },
  })
  const current = Math.min(graded, 5)
  return {
    current,
    total: 5,
    completed: graded >= 5,
    text: `${graded}/5 graded`,
    percentage: Math.round((current / 5) * 100),
  }
}

async function computeSocialTrader(userId) {
  const [roomMsgs, distinctRooms, dmCount] = await Promise.all([
    ChatRoomMessage.countDocuments({ senderId: userId, isDeleted: { $ne: true } }),
    ChatRoomMessage.distinct('roomId', { senderId: userId, isDeleted: { $ne: true } }),
    Message.countDocuments({ senderId: userId }),
  ])
  const totalMsgs = roomMsgs + dmCount
  const distinctRoomCount = distinctRooms.length
  const current = Math.min(totalMsgs, 100)
  const completed = totalMsgs >= 100 && distinctRoomCount >= 3
  return {
    current,
    total: 100,
    completed,
    text: `${totalMsgs}/100 messages · ${distinctRoomCount} rooms`,
    percentage: Math.round((current / 100) * 100),
  }
}

async function computeTopPerformer(userId) {
  const { rank, totalUsers } = await computeLeaderboardPosition(userId)
  if (totalUsers === 0 || rank == null) {
    return { current: 0, total: 100, completed: false, text: 'No ranking yet', percentage: 0 }
  }
  const percentile = Math.round(((totalUsers - rank + 1) / totalUsers) * 100)
  const top10Threshold = Math.max(1, Math.ceil(totalUsers * 0.1))
  const completed = rank <= top10Threshold
  return {
    current: percentile,
    total: 100,
    completed,
    text: `Rank #${rank} of ${totalUsers} (top ${100 - percentile + 1}%)`,
    percentage: percentile,
  }
}

const COMPUTE_BY_KEY = {
  first_profit: computeFirstProfit,
  risk_master: computeRiskMaster,
  diversification_pro: computeDiversificationPro,
  quiz_champion: computeQuizChampion,
  assignment_streak: computeAssignmentStreak,
  social_trader: computeSocialTrader,
  top_performer: computeTopPerformer,
}

// ────────────────────────────────────────────────────────────────
// GET /api/achievements — full list with live progress for current user
// ────────────────────────────────────────────────────────────────
router.get('/', authMiddleware, async (req, res) => {
  try {
    const userId = req.user._id

    // Fetch user's earned achievements (already-claimed badges)
    const earnedDocs = await UserAchievement.find({ userId })
    const earnedMap = new Map(earnedDocs.map(d => [d.achievementKey, d.earnedAt]))

    const enriched = await Promise.all(
      ACHIEVEMENT_DEFINITIONS.map(async (def) => {
        const compute = COMPUTE_BY_KEY[def.key]
        const progress = await compute(userId)

        // Auto-award: if criteria met and not yet recorded, persist now
        let earnedAt = earnedMap.get(def.key) || null
        if (progress.completed && !earnedAt) {
          try {
            const newRecord = await UserAchievement.create({
              userId,
              achievementKey: def.key,
            })
            earnedAt = newRecord.earnedAt
          } catch (err) {
            // race condition: someone else just inserted — fetch existing
            const existing = await UserAchievement.findOne({
              userId,
              achievementKey: def.key,
            })
            earnedAt = existing?.earnedAt || null
          }
        }

        return {
          ...def,
          progress: {
            current: progress.current,
            total: progress.total,
            text: progress.text,
            percentage: progress.percentage,
          },
          completed: !!earnedAt,
          earnedDate: earnedAt ? new Date(earnedAt).toISOString().slice(0, 10) : null,
        }
      })
    )

    const completedCount = enriched.filter(a => a.completed).length
    res.json({
      success: true,
      achievements: enriched,
      completedCount,
      totalCount: enriched.length,
    })
  } catch (error) {
    console.error('Achievements fetch error:', error)
    res.status(500).json({ success: false, message: 'Failed to fetch achievements' })
  }
})

// ────────────────────────────────────────────────────────────────
// GET /api/achievements/:key — single achievement with live progress
// ────────────────────────────────────────────────────────────────
router.get('/:key', authMiddleware, async (req, res) => {
  try {
    const { key } = req.params
    const def = ACHIEVEMENT_DEFINITIONS.find(d => d.key === key)
    if (!def) {
      return res.status(404).json({ success: false, message: 'Achievement not found' })
    }

    const userId = req.user._id
    const compute = COMPUTE_BY_KEY[key]
    const progress = await compute(userId)

    let earned = await UserAchievement.findOne({ userId, achievementKey: key })
    if (progress.completed && !earned) {
      try {
        earned = await UserAchievement.create({ userId, achievementKey: key })
      } catch {
        earned = await UserAchievement.findOne({ userId, achievementKey: key })
      }
    }

    res.json({
      success: true,
      achievement: {
        ...def,
        progress,
        completed: !!earned,
        earnedDate: earned ? new Date(earned.earnedAt).toISOString().slice(0, 10) : null,
      },
    })
  } catch (error) {
    console.error('Achievement detail error:', error)
    res.status(500).json({ success: false, message: 'Failed to fetch achievement' })
  }
})

module.exports = router