const mongoose = require('mongoose');

const taskSchema = new mongoose.Schema({
  program: { type: mongoose.Schema.Types.ObjectId, ref: 'Program', required: true },
  title: { type: String, required: true, trim: true },
  description: { type: String, required: true },
  order: { type: Number, required: true, min: 0 },
  dueOffsetDays: { type: Number, default: 7 }, // days from program start
  type: { type: String, enum: ['reading', 'assignment', 'quiz', 'project'], required: true },
  points: { type: Number, default: 10, min: 0 },
}, { timestamps: true });

// ── Compound Indexes ──────────────────────────────────────────────────────────
// Fetch all tasks for a program, in order
taskSchema.index({ program: 1, order: 1 });

module.exports = mongoose.model('Task', taskSchema);
