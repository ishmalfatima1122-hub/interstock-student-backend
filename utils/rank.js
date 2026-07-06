const Portfolio = require('../models/Portfolio')
const QuizSubmission = require('../models/QuizSubmission')
const AssignmentSubmission = require('../models/AssignmentSubmission')

// Single source of truth for the weighted rank formula used across:
//   GET /api/submissions/rank
//   GET /api/submissions/leaderboard
//   GET /api/achievements (Top Performer criteria)
//
// Weights: P/L 40%, Quiz 30%, Assignment 20%, Participation 10%

function computeRankScoreFromInputs(plRatio, avgQuizMark, avgAssignmentMark) {
  const clampedPL = Math.max(-100, Math.min(100, plRatio))
  const normalizedPL = ((clampedPL + 100) / 200) * 100
  return Math.round(
    normalizedPL * 0.4 +
    avgQuizMark * 0.3 +
    avgAssignmentMark * 0.2 +
    50 * 0.1 // participation placeholder
  )
}

async function computeUserRankScore(userId) {
  const portfolio = await Portfolio.findOne({ userId })
  const initialBalance = portfolio?.initialBalance || 50000
  const balance = portfolio?.balance || initialBalance
  const profitLoss = balance - initialBalance
  const plRatio = ((profitLoss) / initialBalance) * 100

  const [assignmentSubs, quizSubs] = await Promise.all([
    AssignmentSubmission.find({ student: userId, marks: { $ne: null } }),
    QuizSubmission.find({ student: userId, marks: { $ne: null } }),
  ])

  const avgAssignmentMark = assignmentSubs.length
    ? assignmentSubs.reduce((s, a) => s + a.marks, 0) / assignmentSubs.length
    : 0
  const avgQuizMark = quizSubs.length
    ? quizSubs.reduce((s, q) => s + q.marks, 0) / quizSubs.length
    : 0

  const rankScore = computeRankScoreFromInputs(plRatio, avgQuizMark, avgAssignmentMark)

  return {
    rankScore,
    plRatio: parseFloat(plRatio.toFixed(2)),
    avgAssignmentMark: parseFloat(avgAssignmentMark.toFixed(1)),
    avgQuizMark: parseFloat(avgQuizMark.toFixed(1)),
  }
}

// Compute every active student's rank score and sort.
// Returns: { participants: [...], total, populatedScoresByUserId }
async function computeFullLeaderboard() {
  const portfolios = await Portfolio.find({}).populate('userId', 'name email avatar')

  const participants = await Promise.all(
    portfolios
      .filter(p => p.userId)
      .map(async (p) => {
        const initial = p.initialBalance || 50000
        const balance = p.balance || initial
        const plRatio = ((balance - initial) / initial) * 100

        const [assignSubs, quizSubs] = await Promise.all([
          AssignmentSubmission.find({ student: p.userId._id, marks: { $ne: null } }),
          QuizSubmission.find({ student: p.userId._id, marks: { $ne: null } }),
        ])
        const avgAssign = assignSubs.length
          ? assignSubs.reduce((s, a) => s + a.marks, 0) / assignSubs.length
          : 0
        const avgQuiz = quizSubs.length
          ? quizSubs.reduce((s, q) => s + q.marks, 0) / quizSubs.length
          : 0

        const rankScore = computeRankScoreFromInputs(plRatio, avgQuiz, avgAssign)

        return {
          userId: p.userId._id.toString(),
          name: p.userId.name,
          avatar: p.userId.avatar || '',
          rankScore,
          plRatio: parseFloat(plRatio.toFixed(2)),
          avgQuizMark: parseFloat(avgQuiz.toFixed(1)),
          avgAssignmentMark: parseFloat(avgAssign.toFixed(1)),
        }
      })
  )

  // Sort by rankScore desc, then by plRatio desc as tie-breaker (per Rank Page rules)
  participants.sort((a, b) => {
    if (b.rankScore !== a.rankScore) return b.rankScore - a.rankScore
    return b.plRatio - a.plRatio
  })

  participants.forEach((p, i) => { p.rank = i + 1 })

  return { participants, total: participants.length }
}

// Lightweight: just figure out where a single user sits in the leaderboard.
async function computeLeaderboardPosition(userId) {
  const { participants, total } = await computeFullLeaderboard()
  const found = participants.find(p => p.userId === userId.toString())
  return { rank: found?.rank || null, totalUsers: total }
}

module.exports = {
  computeUserRankScore,
  computeFullLeaderboard,
  computeLeaderboardPosition,
  computeRankScoreFromInputs,
}
