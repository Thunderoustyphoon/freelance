const express = require('express');
const router = express.Router();
const {
  createProgram, getPrograms, getProgramById,
  updateProgram, deleteProgram, getProgramDashboard,
} = require('../controllers/programController');
const { authenticate, authorize } = require('../middleware/authenticate');
const validate = require('../middleware/validate');
const { programSchema } = require('../validation/schemas');

router.use(authenticate);

router.get('/', getPrograms);
router.get('/:id', getProgramById);
router.get('/:id/dashboard', authorize('admin', 'mentor'), getProgramDashboard);
router.post('/', authorize('admin', 'mentor'), validate(programSchema), createProgram);
router.put('/:id', authorize('admin', 'mentor'), updateProgram);
router.delete('/:id', authorize('admin'), deleteProgram);

module.exports = router;
