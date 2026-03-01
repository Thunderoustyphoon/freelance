const UserProgress = require('../models/UserProgress');
const Task = require('../models/Task');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');

// ─── Upsert Progress ──────────────────────────────────────────────────────────
exports.updateProgress = asyncHandler(async (req, res, next) => {
  const { taskId, programId, status, score, feedback } = req.body;

  // Verify task belongs to program
  const task = await Task.findOne({ _id: taskId, program: programId });
  if (!task) return next(new AppError('Task not found in this program', 404));

  const completedAt = status === 'completed' ? new Date() : undefined;

  const progress = await UserProgress.findOneAndUpdate(
    { user: req.user._id, task: taskId },
    { $set: { program: programId, status, score, feedback, ...(completedAt && { completedAt }) } },
    { upsert: true, new: true, runValidators: true }
  );

  res.json({ success: true, data: progress });
});

// ─── Get My Progress for a Program (FIX: $in instead of loop) ────────────────
// OLD: fetch tasks, then loop and query progress per task → N+1 queries
// NEW: fetch all in two queries, merge in JS
exports.getMyProgress = asyncHandler(async (req, res, next) => {
  const { programId } = req.params;

  const [tasks, progressList] = await Promise.all([
    Task.find({ program: programId }).sort({ order: 1 }),
    UserProgress.find({ user: req.user._id, program: programId }),
  ]);

  // Build a map for O(1) lookups
  const progressMap = new Map(progressList.map(p => [p.task.toString(), p]));

  const enriched = tasks.map(task => ({
    task,
    progress: progressMap.get(task._id.toString()) || null,
  }));

  const stats = {
    total: tasks.length,
    completed: progressList.filter(p => p.status === 'completed').length,
    totalScore: progressList.reduce((sum, p) => sum + (p.score || 0), 0),
  };

  res.json({ success: true, data: enriched, stats });
});
