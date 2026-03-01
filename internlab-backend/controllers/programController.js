const mongoose = require('mongoose');
const Program = require('../models/Program');
const Task = require('../models/Task');
const UserProgress = require('../models/UserProgress');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');

// ─── Create Program ───────────────────────────────────────────────────────────
exports.createProgram = asyncHandler(async (req, res) => {
  const program = await Program.create({ ...req.body });
  res.status(201).json({ success: true, data: program });
});

// ─── Get All Programs (with filters) ─────────────────────────────────────────
exports.getPrograms = asyncHandler(async (req, res) => {
  const { status, page = 1, limit = 20 } = req.query;
  const filter = {};
  if (status) filter.status = status;

  const [programs, total] = await Promise.all([
    Program.find(filter)
      .populate('mentor', 'name email')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(parseInt(limit)),
    Program.countDocuments(filter),
  ]);

  res.json({ success: true, data: programs, meta: { total, page: +page, limit: +limit } });
});

// ─── Get Single Program with Tasks ───────────────────────────────────────────
exports.getProgramById = asyncHandler(async (req, res, next) => {
  const program = await Program.findById(req.params.id).populate('mentor', 'name email');
  if (!program) return next(new AppError('Program not found', 404));

  const tasks = await Task.find({ program: program._id }).sort({ order: 1 });
  res.json({ success: true, data: { ...program.toObject(), tasks } });
});

// ─── Update Program ───────────────────────────────────────────────────────────
exports.updateProgram = asyncHandler(async (req, res, next) => {
  const program = await Program.findByIdAndUpdate(req.params.id, req.body, {
    new: true, runValidators: true,
  });
  if (!program) return next(new AppError('Program not found', 404));
  res.json({ success: true, data: program });
});

// ─── Delete Program — cascades via Mongoose middleware ────────────────────────
exports.deleteProgram = asyncHandler(async (req, res, next) => {
  const program = await Program.findById(req.params.id);
  if (!program) return next(new AppError('Program not found', 404));
  await program.deleteOne(); // triggers the pre('deleteOne') cascade hook
  res.json({ success: true, message: 'Program and all related data deleted' });
});

// ─── Get Program Dashboard (FIX: N+1 → single aggregation) ──────────────────
// OLD (broken): for each user, query UserProgress individually → N+1
// NEW: single aggregation pipeline
exports.getProgramDashboard = asyncHandler(async (req, res, next) => {
  const programId = new mongoose.Types.ObjectId(req.params.id);
  const program = await Program.findById(programId);
  if (!program) return next(new AppError('Program not found', 404));

  const dashboard = await UserProgress.aggregate([
    { $match: { program: programId } },
    {
      $group: {
        _id: '$user',
        totalTasks: { $sum: 1 },
        completedTasks: {
          $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] },
        },
        totalScore: { $sum: { $ifNull: ['$score', 0] } },
        lastActivity: { $max: '$updatedAt' },
      },
    },
    {
      $lookup: {
        from: 'users',
        localField: '_id',
        foreignField: '_id',
        as: 'user',
        pipeline: [{ $project: { name: 1, email: 1, role: 1 } }],
      },
    },
    { $unwind: '$user' },
    {
      $project: {
        user: 1,
        totalTasks: 1,
        completedTasks: 1,
        completionRate: {
          $round: [
            { $multiply: [{ $divide: ['$completedTasks', '$totalTasks'] }, 100] },
            1,
          ],
        },
        totalScore: 1,
        lastActivity: 1,
      },
    },
    { $sort: { completionRate: -1, totalScore: -1 } },
  ]);

  res.json({ success: true, data: { program, participants: dashboard } });
});
