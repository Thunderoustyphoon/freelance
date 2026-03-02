const mongoose = require('mongoose');

const programSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true },
  description: { type: String, required: true },
  mentor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  status: { type: String, enum: ['draft', 'active', 'archived'], default: 'draft' },
  duration: { type: Number, required: true, min: 1 }, // weeks
  tags: [{ type: String, trim: true }],
}, { timestamps: true });

// ── Compound Indexes ──────────────────────────────────────────────────────────
// Most common query: list active programs, sorted by creation date
programSchema.index({ status: 1, createdAt: -1 });
// Mentor dashboard: find programs by mentor
programSchema.index({ mentor: 1, status: 1 });

// ── FIX: Cascading Delete (Ghost Data Prevention) ────────────────────────────
// When a Program is deleted, delete its Tasks and UserProgress orphans.
programSchema.pre('deleteOne', { document: true, query: false }, async function (next) {
  const programId = this._id;
  const Task = mongoose.model('Task');
  const UserProgress = mongoose.model('UserProgress');
  await Task.deleteMany({ program: programId });
  await UserProgress.deleteMany({ program: programId });
  const ProgramEnrollment = mongoose.model('ProgramEnrollment');
  await ProgramEnrollment.deleteMany({ program: programId });
  console.log(`[CASCADE] Cleaned up tasks and progress for program ${programId}`);
  next();
});

// Also handle findOneAndDelete queries (e.g., from controllers)
programSchema.pre('findOneAndDelete', async function (next) {
  const doc = await this.model.findOne(this.getFilter());
  if (doc) {
    const Task = mongoose.model('Task');
    const UserProgress = mongoose.model('UserProgress');
    await Task.deleteMany({ program: doc._id });
    await UserProgress.deleteMany({ program: doc._id });
    const ProgramEnrollment = mongoose.model('ProgramEnrollment');
    await ProgramEnrollment.deleteMany({ program: doc._id });
  }
  next();
});

module.exports = mongoose.model('Program', programSchema);

