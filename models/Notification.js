const mongoose = require('mongoose')

const notificationSchema = new mongoose.Schema(
  {
    // Primary recipient field used by the teacher bell (GET /api/notifications queries this)
    recipient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },

    // Secondary recipient field — same value, dual-written for cross-backend compatibility
    // null = broadcast visible to ALL students (assignment/quiz/material/announcement)
    // ObjectId = targeted notification (submission to teacher, or confirmation to student)
    recipientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },

    // Who triggered this notification
    senderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },

    type: {
      type: String,
      enum: [
        'assignment', 'quiz', 'submission', 'announcement', 'study_material', 'material',
        'submissionassignment', // student graded on an assignment
        'submissionquiz',       // student graded on a quiz
      ],
      required: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    message: {
      type: String,
      required: true,
    },
    referenceId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    teacherName: {
      type: String,
      default: '',
      trim: true,
    },
    // Legacy string-based studentId for older records
    studentId: {
      type: String,
      default: null,
    },
    isRead: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  }
)

module.exports = mongoose.model('Notification', notificationSchema)