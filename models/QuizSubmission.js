const mongoose = require('mongoose')

const quizSubmissionSchema = new mongoose.Schema(
  {
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    studentName: { type: String, required: true },
    quiz: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Quiz',
    },
    // For teacher-side quiz IDs (ObjectId string from finalFYP DB)
    teacherQuizId: { type: String, default: '' },
    quizTitle: { type: String, required: true },
    answers: { type: mongoose.Schema.Types.Mixed, default: {} },
    score: { type: Number, default: null },        // raw score (correct answers)
    totalQuestions: { type: Number, default: 0 },
    percentage: { type: Number, default: null },
    fileName: { type: String, default: '' },        // student-uploaded file name
    fileData: { type: String, default: '' },        // student-uploaded base64 file
    marks: { type: Number, default: null },         // teacher-assigned marks
    feedback: { type: String, default: '' },
    gradedAt: { type: Date, default: null },
  },
  { timestamps: true }
)

module.exports = mongoose.model('QuizSubmission', quizSubmissionSchema)
