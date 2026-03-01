const mongoose = require('mongoose');

const userProgressSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  program: { type: mongoose.Schema.Types.ObjectId, ref: 'Program', required: true },
  task: { type: mongoose.Schema.Types.ObjectId, ref: 'Task', required: true },
  status: { type: String, enum: ['pending', 'in_progress', 'completed', 'skipped'], default: 'pending' },
  completedAt: { type: Date },
  score: { type: Number, min: 0 },
  feedback: { type: String, trim: true, maxlength: 1000 },
}, { timestamps: true });

// ── Compound Indexes ──────────────────────────────────────────────────────────
// FIX: Unique constraint prevents duplicate progress records (was missing)
userProgressSchema.index({ user: 1, task: 1 }, { unique: true });
// Leaderboard / progress dashboard: user progress within a program
userProgressSchema.index({ program: 1, user: 1 });
// Mentor view: all completions in a program sorted by time
userProgressSchema.index({ program: 1, status: 1, completedAt: -1 });

module.exports = mongoose.model('UserProgress', userProgressSchema);
