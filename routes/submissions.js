const express = require('express')
const router = express.Router()
const authMiddleware = require('../middleware/auth')
const AssignmentSubmission = require('../models/AssignmentSubmission')
const QuizSubmission = require('../models/QuizSubmission')
const Portfolio = require('../models/Portfolio')
const User = require('../models/User')
const { computeUserRankScore, computeFullLeaderboard } = require('../utils/rank')

// ────────────────────────────────────────────────────────────────
// ASSIGNMENT SUBMISSIONS
// ────────────────────────────────────────────────────────────────

// POST /api/submissions/assignment  – student submits an assignment
router.post('/assignment', authMiddleware, async (req, res) => {
  try {
    const { assignmentId, teacherAssignmentId, assignmentTitle, content, fileName, fileData } = req.body

    if (!assignmentTitle) {
      return res.status(400).json({ success: false, message: 'Assignment title is required' })
    }

    // Prevent duplicate submission for same assignment
    const query = teacherAssignmentId
      ? { student: req.user._id, teacherAssignmentId }
      : { student: req.user._id, assignment: assignmentId }

    const existing = await AssignmentSubmission.findOne(query)
    if (existing) {
      return res.status(400).json({ success: false, message: 'You have already submitted this assignment' })
    }

    const submission = await AssignmentSubmission.create({
      student: req.user._id,
      studentName: req.user.name,
      assignment: assignmentId || undefined,
      teacherAssignmentId: teacherAssignmentId || '',
      assignmentTitle,
      content: content || '',
      fileName: fileName || '',
      fileData: fileData || '',
    })

    res.status(201).json({ success: true, submission })
  } catch (error) {
    console.error('Assignment submission error:', error)
    res.status(500).json({ success: false, message: 'Failed to submit assignment' })
  }
})

// GET /api/submissions/assignment/:assignmentId  – check if student submitted
router.get('/assignment/:assignmentId', authMiddleware, async (req, res) => {
  try {
    const { assignmentId } = req.params
    // check both formats
    const submission = await AssignmentSubmission.findOne({
      student: req.user._id,
      $or: [
        { assignment: assignmentId.length === 24 ? assignmentId : null },
        { teacherAssignmentId: assignmentId },
      ],
    })
    res.json({ success: true, submission: submission || null })
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to check submission' })
  }
})

// GET /api/submissions/assignment/:assignmentId/my  – student's own graded submission
router.get('/assignment/:assignmentId/my', authMiddleware, async (req, res) => {
  try {
    const { assignmentId } = req.params
    const submission = await AssignmentSubmission.findOne({
      student: req.user._id,
      $or: [
        { teacherAssignmentId: assignmentId },
        { assignment: assignmentId.length === 24 ? assignmentId : null },
      ],
    })
    res.json({ success: true, submission: submission || null })
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch submission' })
  }
})

// ────────────────────────────────────────────────────────────────
// QUIZ SUBMISSIONS
// ────────────────────────────────────────────────────────────────

// POST /api/submissions/quiz  – student submits quiz answers
router.post('/quiz', authMiddleware, async (req, res) => {
  try {
    const { quizId, teacherQuizId, quizTitle, answers, score, totalQuestions, percentage, fileName, fileData } = req.body

    if (!quizTitle) {
      return res.status(400).json({ success: false, message: 'Quiz title is required' })
    }

    // Prevent duplicate submission for same quiz
    const query = teacherQuizId
      ? { student: req.user._id, teacherQuizId }
      : { student: req.user._id, quiz: quizId }

    const existing = await QuizSubmission.findOne(query)
    if (existing) {
      return res.status(400).json({ success: false, message: 'You have already submitted this quiz' })
    }

    const submission = await QuizSubmission.create({
      student: req.user._id,
      studentName: req.user.name,
      quiz: quizId || undefined,
      teacherQuizId: teacherQuizId || '',
      quizTitle,
      answers: answers || {},
      score: score ?? null,
      totalQuestions: totalQuestions || 0,
      percentage: percentage ?? null,
      fileName: fileName || '',
      fileData: fileData || '',
    })

    res.status(201).json({ success: true, submission })
  } catch (error) {
    console.error('Quiz submission error:', error)
    res.status(500).json({ success: false, message: 'Failed to submit quiz' })
  }
})

// GET /api/submissions/quiz/:quizId/my  – student's own graded quiz
router.get('/quiz/:quizId/my', authMiddleware, async (req, res) => {
  try {
    const { quizId } = req.params
    const submission = await QuizSubmission.findOne({
      student: req.user._id,
      $or: [
        { teacherQuizId: quizId },
        { quiz: quizId.length === 24 ? quizId : null },
      ],
    })
    res.json({ success: true, submission: submission || null })
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch quiz submission' })
  }
})

// ────────────────────────────────────────────────────────────────
// TEACHER GRADING ENDPOINTS (called by teacher's server)
// These are internal endpoints that the teacher backend calls via HTTP
// They require a shared secret header instead of student JWT
// ────────────────────────────────────────────────────────────────

const TEACHER_SECRET = process.env.JWT_SECRET // re-use the shared secret

const teacherAuth = (req, res, next) => {
  const secret = req.headers['x-teacher-secret']
  if (!secret || secret !== TEACHER_SECRET) {
    return res.status(403).json({ success: false, message: 'Forbidden' })
  }
  next()
}

// GET /api/submissions/all  – teacher fetches all submissions
router.get('/all', teacherAuth, async (req, res) => {
  try {
    const [assignments, quizzes] = await Promise.all([
      AssignmentSubmission.find().sort({ createdAt: -1 }),
      QuizSubmission.find().sort({ createdAt: -1 }),
    ])

    const formatted = [
      ...assignments.map(s => ({
        _id: s._id,
        type: 'assignment',
        studentId: s.student,
        studentName: s.studentName,
        title: s.assignmentTitle,
        teacherAssignmentId: s.teacherAssignmentId,
        content: s.content,
        fileName: s.fileName,
        fileData: s.fileData,           // base64 student-submitted file
        marks: s.marks,
        feedback: s.feedback,
        gradedAt: s.gradedAt,
        submittedAt: s.createdAt,
        status: s.marks !== null ? 'graded' : 'pending',
      })),
      ...quizzes.map(s => ({
        _id: s._id,
        type: 'quiz',
        studentId: s.student,
        studentName: s.studentName,
        title: s.quizTitle,
        teacherQuizId: s.teacherQuizId,
        answers: s.answers,
        score: s.score,
        totalQuestions: s.totalQuestions,
        percentage: s.percentage,
        fileName: s.fileName,
        fileData: s.fileData,           // base64 student-submitted quiz file
        marks: s.marks,
        feedback: s.feedback,
        gradedAt: s.gradedAt,
        submittedAt: s.createdAt,
        status: s.marks !== null ? 'graded' : 'pending',
      })),
    ].sort((a, b) => new Date(b.submittedAt) - new Date(a.submittedAt))

    res.json({ success: true, submissions: formatted })
  } catch (error) {
    console.error('Fetch all submissions error:', error)
    res.status(500).json({ success: false, message: 'Failed to fetch submissions' })
  }
})

// PUT /api/submissions/grade/:id  – teacher grades a submission
router.put('/grade/:id', teacherAuth, async (req, res) => {
  try {
    const { type, marks, feedback } = req.body

    if (marks === undefined || marks === null) {
      return res.status(400).json({ success: false, message: 'Marks are required' })
    }

    let submission
    if (type === 'assignment') {
      submission = await AssignmentSubmission.findByIdAndUpdate(
        req.params.id,
        { marks, feedback: feedback || '', gradedAt: new Date() },
        { new: true }
      )
    } else {
      submission = await QuizSubmission.findByIdAndUpdate(
        req.params.id,
        { marks, feedback: feedback || '', gradedAt: new Date() },
        { new: true }
      )
    }

    if (!submission) {
      return res.status(404).json({ success: false, message: 'Submission not found' })
    }

    res.json({ success: true, submission })
  } catch (error) {
    console.error('Grade submission error:', error)
    res.status(500).json({ success: false, message: 'Failed to grade submission' })
  }
})

// ────────────────────────────────────────────────────────────────
// STUDENT PERFORMANCE  – teacher fetches all students' P/L data
// ────────────────────────────────────────────────────────────────

// GET /api/submissions/performance  – all students' portfolio performance
router.get('/performance', teacherAuth, async (req, res) => {
  try {
    const portfolios = await Portfolio.find({}).populate('userId', 'name email')

    const data = portfolios
      .filter(p => p.userId) // skip orphaned portfolios
      .map(p => {
        const initialBalance = p.initialBalance || 50000
        const totalInvested = p.getTotalInvested()
        const profitLoss = p.balance - initialBalance
        const tradingPercentage = ((profitLoss) / initialBalance) * 100

        return {
          studentId: p.userId._id,
          name: p.userId.name,
          email: p.userId.email,
          tradingBalance: parseFloat(p.balance.toFixed(2)),
          initialBalance,
          totalInvested: parseFloat(totalInvested.toFixed(2)),
          profitLoss: parseFloat(profitLoss.toFixed(2)),
          tradingPercentage: parseFloat(tradingPercentage.toFixed(2)),
          holdingsCount: p.holdings.length,
          futuresCount: p.futuresPositions.length,
          status: 'active',
        }
      })

    res.json({ success: true, students: data })
  } catch (error) {
    console.error('Performance fetch error:', error)
    res.status(500).json({ success: false, message: 'Failed to fetch performance data' })
  }
})

// ────────────────────────────────────────────────────────────────
// RANK  – student fetches their rank score (ML-computed by teacher)
// ────────────────────────────────────────────────────────────────

// GET /api/submissions/rank  – student's own rank value
router.get('/rank', authMiddleware, async (req, res) => {
  try {
    const result = await computeUserRankScore(req.user._id)
    res.json({ success: true, ...result })
  } catch (error) {
    console.error('Rank fetch error:', error)
    res.status(500).json({ success: false, message: 'Failed to compute rank' })
  }
})

// GET /api/submissions/leaderboard – full class leaderboard (real data, sorted)
router.get('/leaderboard', authMiddleware, async (req, res) => {
  try {
    const { participants, total } = await computeFullLeaderboard()
    const myId = req.user._id.toString()

    // Mark current user
    const enriched = participants.map(p => ({
      ...p,
      isYou: p.userId === myId,
    }))

    const myEntry = enriched.find(p => p.isYou) || null

    res.json({
      success: true,
      participants: enriched,
      total,
      myRank: myEntry?.rank || null,
      myEntry,
    })
  } catch (error) {
    console.error('Leaderboard fetch error:', error)
    res.status(500).json({ success: false, message: 'Failed to fetch leaderboard' })
  }
})

module.exports = router