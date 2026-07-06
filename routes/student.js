const express = require('express')
const axios = require('axios')
const Assignment = require('../models/Assignment')
const Quiz = require('../models/Quiz')
const Notification = require('../models/Notification')
const Note = require('../models/Note')

const router = express.Router()

const timeAgo = (dateValue) => {
  const diffMs = Date.now() - new Date(dateValue).getTime()
  const mins = Math.floor(diffMs / (1000 * 60))
  if (mins < 1) return 'Just now'
  if (mins < 60) return `${mins} minute${mins > 1 ? 's' : ''} ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours} hour${hours > 1 ? 's' : ''} ago`
  const days = Math.floor(hours / 24)
  return `${days} day${days > 1 ? 's' : ''} ago`
}

router.get('/assignments', async (req, res) => {
  try {
    const assignments = await Assignment.find().sort({ createdAt: -1 })
    res.json({ success: true, assignments })
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch assignments' })
  }
})

router.get('/assignments/:id', async (req, res) => {
  try {
    const assignment = await Assignment.findById(req.params.id)
    if (!assignment) {
      return res.status(404).json({ success: false, message: 'Assignment not found' })
    }
    res.json({ success: true, assignment })
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch assignment' })
  }
})

router.get('/quizzes', async (req, res) => {
  try {
    const quizzes = await Quiz.find().sort({ createdAt: -1 })
    res.json({ success: true, quizzes })
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch quizzes' })
  }
})

// GET /api/student/quizzes/generate – fetch randomly generated MCQs from teacher's question bank
// IMPORTANT: This route must come BEFORE /quizzes/:id to be matched correctly
router.get('/quizzes/generate', async (req, res) => {
  try {
    const count = parseInt(req.query.count) || 10
    
    // Call teacher backend's generate endpoint
    const teacherApiUrl = process.env.TEACHER_API_URL || 'http://localhost:5000/api'
    
    const response = await axios.get(`${teacherApiUrl}/quizzes/generate?count=${count}`)
    const data = response.data
    
    // Transform questions from teacher format to McqPage format
    // Teacher format: { question, options: {A,B,C,D}, answer: 'A'|'B'|'C'|'D', explanation, difficulty, ... }
    // McqPage expects: { question, options: [A,B,C,D], correct: indexNumber, explanation }
    const transformedQuestions = (data.questions || []).map(q => {
      const optionsArray = q.options ? Object.values(q.options) : []
      const answerIndex = q.answer 
        ? optionsArray.findIndex(opt => opt === (q.options ? q.options[q.answer] : null))
        : 0
      
      return {
        question: q.question,
        options: optionsArray,
        correct: Math.max(0, answerIndex), // Ensure valid index
        explanation: q.explanation || '',
        answer: q.answer, // Keep original answer letter for result display
        difficulty: q.difficulty,
        _id: q._id,
      }
    })
    
    res.json({ 
      success: true, 
      count: transformedQuestions.length,
      questions: transformedQuestions,
      requestedCount: count 
    })
  } catch (error) {
    console.error('Generate MCQ error:', error.message)
    res.status(500).json({ 
      success: false, 
      message: 'Failed to generate quiz questions. Please try again.' 
    })
  }
})

router.get('/quizzes/:id', async (req, res) => {
  try {
    const quiz = await Quiz.findById(req.params.id)
    if (!quiz) {
      return res.status(404).json({ success: false, message: 'Quiz not found' })
    }
    res.json({ success: true, quiz })
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch quiz' })
  }
})

const authMiddleware = require('../middleware/auth')

router.get('/notifications', authMiddleware, async (req, res) => {
  try {
    // 1. Identify the logged-in user (from authMiddleware)
    // The authMiddleware should already attach `req.user` to the request.
    const userId = req.user ? req.user._id : null;

    if (!userId) {
      return res.status(401).json({ success: false, message: 'Unauthorized: User ID not found in token' });
    }

    // 2. Fetch Notifications
    // Look for notifications where the user is the explicit recipient OR
    // it's a broadcast notification (recipientId is null/missing)
    const broadcastConditions = [
      { recipientId: null },
      { recipientId: { $exists: false } },
    ];

    const query = {
      $or: [
        ...broadcastConditions,
        { recipientId: userId } // 🎯 This is the critical fix!
      ]
    };

    const notifications = await Notification.find(query)
      .sort({ createdAt: -1 })
      .limit(50);

    const formatted = notifications.map((item) => ({
      id: item._id,
      title: item.title,
      message: item.message,
      type: item.type,
      time: timeAgo(item.createdAt),
      referenceId: item.referenceId,
      teacherName: item.teacherName,
      isRead: item.isRead,
      createdAt: item.createdAt,
    }));

    res.json({ success: true, notifications: formatted });
  } catch (error) {
    console.error('Fetch notifications error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch notifications' });
  }
});

// PUT /api/student/notifications/:id/read  – mark one notification as read
router.put('/notifications/:id/read', authMiddleware, async (req, res) => {
  try {
    // Match the notification by ID, allowing both:
    // - Personal notifications (recipientId === userId)
    // - Broadcast notifications (recipientId === null)
    const notif = await Notification.findOneAndUpdate(
      {
        _id: req.params.id,
        $or: [
          { recipientId: req.user._id },
          { recipientId: null },
          { recipientId: { $exists: false } },
        ],
      },
      { isRead: true },
      { new: true }
    )

    if (!notif) {
      return res.status(404).json({ success: false, message: 'Notification not found' })
    }

    res.json({ success: true, notification: notif })
  } catch (error) {
    console.error('Mark as read error:', error)
    res.status(500).json({ success: false, message: 'Failed to mark as read' })
  }
})

router.post('/assignments', async (req, res) => {
  try {
    const { title, subject, description, deadline, time, teacherName, uploadedBy } = req.body

    if (!title || !subject || !deadline || !teacherName) {
      return res.status(400).json({
        success: false,
        message: 'title, subject, deadline and teacherName are required',
      })
    }

    const assignment = await Assignment.create({
      title,
      subject,
      description: description || '',
      deadline,
      time: time || '11:59 PM',
      teacherName,
      uploadedBy: uploadedBy || null,
    })

    // NOTE: Notification is created by the teacher backend's POST /api/assignments
    // which calls createBroadcastNotification() — creating it here would DUPLICATE it.
    // No notification created here.

    res.status(201).json({ success: true, assignment })
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to upload assignment' })
  }
})

router.post('/quizzes', async (req, res) => {
  try {
    const { title, subject, description, deadline, time, questions, duration, teacherName, uploadedBy } = req.body

    if (!title || !subject || !deadline || !teacherName) {
      return res.status(400).json({
        success: false,
        message: 'title, subject, deadline and teacherName are required',
      })
    }

    const quiz = await Quiz.create({
      title,
      subject,
      description: description || '',
      deadline,
      time: time || '10:00 AM',
      questions: questions || 10,
      duration: duration || `${questions || 10} min`,
      teacherName,
      uploadedBy: uploadedBy || null,
    })

    // NOTE: Notification is created by the teacher backend's POST /api/quizzes
    // which calls createBroadcastNotification() — creating it here would DUPLICATE it.
    // No notification created here.

    res.status(201).json({ success: true, quiz })
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to upload quiz' })
  }
})

router.get('/notes', async (req, res) => {
  try {
    const notes = await Note.find().sort({ createdAt: -1 })
    res.json({ success: true, notes })
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch notes' })
  }
})

router.post('/notes', async (req, res) => {
  try {
    const { title, content, username, userId } = req.body

    if (!title || !content || !username || !userId) {
      return res.status(400).json({
        success: false,
        message: 'title, content, username and userId are required',
      })
    }

    const note = await Note.create({
      title: title.trim(),
      content,
      preview: content.length > 50 ? `${content.substring(0, 50)}...` : content,
      date: new Date().toISOString().split('T')[0],
      username,
      userId,
    })

    res.status(201).json({ success: true, note })
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to save note' })
  }
})

router.put('/notes/:id', async (req, res) => {
  try {
    const { title, content, userId } = req.body

    const note = await Note.findById(req.params.id)
    if (!note) {
      return res.status(404).json({ success: false, message: 'Note not found' })
    }

    if (!userId || note.userId !== userId) {
      return res.status(403).json({ success: false, message: 'You can only edit your own notes' })
    }

    note.title = title?.trim() || note.title
    note.content = content || note.content
    note.preview = note.content.length > 50 ? `${note.content.substring(0, 50)}...` : note.content
    await note.save()

    res.json({ success: true, note })
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to update note' })
  }
})

router.delete('/notes/:id', async (req, res) => {
  try {
    const { userId } = req.body

    const note = await Note.findById(req.params.id)
    if (!note) {
      return res.status(404).json({ success: false, message: 'Note not found' })
    }

    if (!userId || note.userId !== userId) {
      return res.status(403).json({ success: false, message: 'You can only delete your own notes' })
    }

    await Note.findByIdAndDelete(req.params.id)
    res.json({ success: true, message: 'Note deleted successfully' })
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to delete note' })
  }
})

module.exports = router
