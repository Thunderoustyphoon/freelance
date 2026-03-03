const mongoose = require('mongoose');

const programEnrollmentSchema = new mongoose.Schema({
  program: { type: mongoose.Schema.Types.ObjectId, ref: 'Program', required: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  status: { type: String, enum: ['invited', 'active', 'completed', 'dropped'], default: 'active' },
  invitedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  joinedAt: { type: Date, default: Date.now },
}, { timestamps: true });

programEnrollmentSchema.index({ program: 1, user: 1 }, { unique: true });
programEnrollmentSchema.index({ user: 1, status: 1 });

module.exports = mongoose.model('ProgramEnrollment', programEnrollmentSchema);
