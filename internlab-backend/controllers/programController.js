const mongoose = require('mongoose');
const Program = require('../models/Program');
const Task = require('../models/Task');
const User = require('../models/User');
const UserProgress = require('../models/UserProgress');
const ProgramEnrollment = require('../models/ProgramEnrollment');
const { AppError } = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { getProgramAccessContext } = require('../utils/programAccess');

exports.createProgram = asyncHandler(async (req, res, next) => {
  if (req.user.role === 'intern') {
    return next(new AppError(403,'Insufficient permissions'));
  }

  const payload = { ...req.body };
  if (req.user.role === 'mentor') {
    payload.mentor = req.user._id;
  }

  const program = await Program.create(payload);
  res.status(201).json({ success: true, data: program });
});

exports.getPrograms = asyncHandler(async (req, res) => {
  const { status, page, limit } = req.query;
  const filter = {};
  if (status) filter.status = status;

  if (req.user.role === 'mentor') {
    filter.mentor = req.user._id;
  }

  if (req.user.role === 'intern') {
    const enrollments = await ProgramEnrollment.find({
      user: req.user._id,
      status: { $in: ['active', 'completed'] },
    }).select('program');

    const programIds = enrollments.map((e) => e.program);
    filter._id = { $in: programIds };
  }

  const [programs, total] = await Promise.all([
    Program.find(filter)
      .populate('mentor', 'name email')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Program.countDocuments(filter),
  ]);

  res.json({ success: true, data: programs, meta: { total, page, limit } });
});

exports.getProgramById = asyncHandler(async (req, res, next) => {
  const { program } = await getProgramAccessContext(req.user, req.params.id);
  if (!program) return next(new AppError(404,'Program not found'));

  const fullProgram = await Program.findById(program._id).populate('mentor', 'name email');
  const tasks = await Task.find({ program: program._id }).sort({ order: 1 });

  res.json({ success: true, data: { ...fullProgram.toObject(), tasks } });
});

exports.updateProgram = asyncHandler(async (req, res, next) => {
  const existing = await Program.findById(req.params.id);
  if (!existing) return next(new AppError(404,'Program not found'));

  const isOwner = existing.mentor && existing.mentor.equals(req.user._id);
  const isAdmin = req.user.role === 'admin';
  if (!isAdmin && !isOwner) return next(new AppError(403,'Insufficient permissions'));

  const updateData = { ...req.body };
  if (!isAdmin && 'mentor' in updateData) {
    delete updateData.mentor;
  }

  const updated = await Program.findByIdAndUpdate(req.params.id, updateData, {
    new: true,
    runValidators: true,
  });

  res.json({ success: true, data: updated });
});

exports.deleteProgram = asyncHandler(async (req, res, next) => {
  const program = await Program.findById(req.params.id);
  if (!program) return next(new AppError(404,'Program not found'));

  const isOwner = program.mentor && program.mentor.equals(req.user._id);
  const isAdmin = req.user.role === 'admin';
  if (!isAdmin && !isOwner) return next(new AppError(403,'Insufficient permissions'));

  await program.deleteOne();
  res.json({ success: true, message: 'Program and all related data deleted' });
});

exports.getProgramDashboard = asyncHandler(async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return next(new AppError(400,'Invalid program id'));
  }

  const programId = new mongoose.Types.ObjectId(req.params.id);
  const program = await Program.findById(programId);
  if (!program) return next(new AppError(404,'Program not found'));

  if (req.user.role === 'mentor' && (!program.mentor || !program.mentor.equals(req.user._id))) {
    return next(new AppError(403,'Insufficient permissions'));
  }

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
          $round: [{ $multiply: [{ $divide: ['$completedTasks', '$totalTasks'] }, 100] }, 1],
        },
        totalScore: 1,
        lastActivity: 1,
      },
    },
    { $sort: { completionRate: -1, totalScore: -1 } },
  ]);

  res.json({ success: true, data: { program, participants: dashboard } });
});

exports.enrollUserInProgram = asyncHandler(async (req, res, next) => {
  const { id } = req.params;
  const { userId, status } = req.body;

  if (!mongoose.isValidObjectId(id)) return next(new AppError(400,'Invalid program id'));

  const program = await Program.findById(id).select('mentor');
  if (!program) return next(new AppError(404,'Program not found'));

  if (req.user.role === 'mentor' && (!program.mentor || !program.mentor.equals(req.user._id))) {
    return next(new AppError(403,'Insufficient permissions'));
  }

  const user = await User.findById(userId).select('role isActive');
  if (!user || !user.isActive) return next(new AppError(404,'User not found or inactive'));
  if (user.role !== 'intern') return next(new AppError(400,'Only interns can be enrolled'));

  const enrollment = await ProgramEnrollment.findOneAndUpdate(
    { program: id, user: userId },
    { $set: { status, invitedBy: req.user._id }, $setOnInsert: { joinedAt: new Date() } },
    { new: true, upsert: true, runValidators: true }
  );

  res.status(201).json({ success: true, data: enrollment });
});

exports.removeEnrollment = asyncHandler(async (req, res, next) => {
  const { id, userId } = req.params;

  if (!mongoose.isValidObjectId(id) || !mongoose.isValidObjectId(userId)) {
    return next(new AppError(400,'Invalid program or user id'));
  }

  const program = await Program.findById(id).select('mentor');
  if (!program) return next(new AppError(404,'Program not found'));

  if (req.user.role === 'mentor' && (!program.mentor || !program.mentor.equals(req.user._id))) {
    return next(new AppError(403,'Insufficient permissions'));
  }

  const deleted = await ProgramEnrollment.findOneAndDelete({ program: id, user: userId });
  if (!deleted) return next(new AppError(404,'Enrollment not found'));

  await UserProgress.deleteMany({ program: id, user: userId });

  res.json({ success: true, message: 'Enrollment removed' });
});

exports.getProgramEnrollments = asyncHandler(async (req, res, next) => {
  const { id } = req.params;

  if (!mongoose.isValidObjectId(id)) return next(new AppError(400,'Invalid program id'));

  const program = await Program.findById(id).select('mentor');
  if (!program) return next(new AppError(404,'Program not found'));

  if (req.user.role === 'mentor' && (!program.mentor || !program.mentor.equals(req.user._id))) {
    return next(new AppError(403,'Insufficient permissions'));
  }

  const enrollments = await ProgramEnrollment.find({ program: id })
    .populate('user', 'name email role isActive')
    .sort({ createdAt: -1 });

  res.json({ success: true, data: enrollments });
});
