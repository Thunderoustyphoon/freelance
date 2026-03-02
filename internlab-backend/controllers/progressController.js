const UserProgress = require('../models/UserProgress');
const Task = require('../models/Task');
const { AppError } = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { getProgramAccessContext } = require('../utils/programAccess');

exports.updateProgress = asyncHandler(async (req, res, next) => {
  const { taskId, programId, status, score, feedback } = req.body;

  await getProgramAccessContext(req.user, programId);

  const task = await Task.findOne({ _id: taskId, program: programId });
  if (!task) return next(new AppError(404,'Task not found in this program'));

  const completedAt = status === 'completed' ? new Date() : undefined;

  const progress = await UserProgress.findOneAndUpdate(
    { user: req.user._id, task: taskId },
    { $set: { program: programId, status, score, feedback, ...(completedAt && { completedAt }) } },
    { upsert: true, new: true, runValidators: true }
  );

  res.json({ success: true, data: progress });
});

exports.getMyProgress = asyncHandler(async (req, res) => {
  const { programId } = req.params;

  await getProgramAccessContext(req.user, programId);

  const [tasks, progressList] = await Promise.all([
    Task.find({ program: programId }).sort({ order: 1 }),
    UserProgress.find({ user: req.user._id, program: programId }),
  ]);

  const progressMap = new Map(progressList.map((p) => [p.task.toString(), p]));

  const enriched = tasks.map((task) => ({
    task,
    progress: progressMap.get(task._id.toString()) || null,
  }));

  const stats = {
    total: tasks.length,
    completed: progressList.filter((p) => p.status === 'completed').length,
    totalScore: progressList.reduce((sum, p) => sum + (p.score || 0), 0),
  };

  res.json({ success: true, data: enriched, stats });
});
