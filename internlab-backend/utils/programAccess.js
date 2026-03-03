const mongoose = require('mongoose');
const Program = require('../models/Program');
const ProgramEnrollment = require('../models/ProgramEnrollment');
const AppError = require('./AppError');

const INTERN_VISIBLE_STATUSES = ['active', 'completed'];

const getProgramAccessContext = async (user, programId) => {
  if (!mongoose.isValidObjectId(programId)) {
    throw new AppError('Invalid program id', 400);
  }

  const program = await Program.findById(programId).select('mentor status');
  if (!program) throw new AppError('Program not found', 404);

  if (user.role === 'admin') {
    return { program, enrollment: null };
  }

  if (user.role === 'mentor') {
    if (program.mentor && program.mentor.equals(user._id)) {
      return { program, enrollment: null };
    }
    throw new AppError('Insufficient permissions for this program', 403);
  }

  const enrollment = await ProgramEnrollment.findOne({
    program: program._id,
    user: user._id,
    status: { $in: INTERN_VISIBLE_STATUSES },
  });

  if (!enrollment) throw new AppError('Insufficient permissions for this program', 403);

  return { program, enrollment };
};

module.exports = {
  getProgramAccessContext,
};
