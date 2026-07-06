const mongoose = require('mongoose')

const userAchievementSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    achievementKey: {
      type: String,
      required: true,
    },
    earnedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: true }
)

userAchievementSchema.index({ userId: 1, achievementKey: 1 }, { unique: true })

module.exports = mongoose.model('UserAchievement', userAchievementSchema)