const mongoose = require('mongoose')

const assignmentSubmissionSchema = new mongoose.Schema(
  {
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    studentName: { type: String, required: true },
    // For student-backend assignment IDs
    assignment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Assignment',
    },
    // For teacher-side assignment IDs (ObjectId string from finalFYP DB)
    teacherAssignmentId: { type: String, default: '' },
    assignmentTitle: { type: String, required: true },
    content: { type: String, default: '' },        // text submission
    fileName: { type: String, default: '' },        // uploaded filename
    fileData: { type: String, default: '' },        // base64 encoded file (small files)
    marks: { type: Number, default: null },
    feedback: { type: String, default: '' },
    gradedAt: { type: Date, default: null },
  },
  { timestamps: true }
)

module.exports = mongoose.model('AssignmentSubmission', assignmentSubmissionSchema)
