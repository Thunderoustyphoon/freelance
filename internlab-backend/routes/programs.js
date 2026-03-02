const express = require('express');
const router = express.Router();
const {
  createProgram,
  getPrograms,
  getProgramById,
  updateProgram,
  deleteProgram,
  getProgramDashboard,
  enrollUserInProgram,
  removeEnrollment,
  getProgramEnrollments,
} = require('../controllers/programController');
const { authenticate, authorize } = require('../middleware/authenticate');
const validate = require('../middleware/validate');
const {
  programSchema,
  programUpdateSchema,
  objectIdParamSchema,
  programUserParamSchema,
  enrollSchema,
  programListQuerySchema,
} = require('../validation/schemas');

router.use(authenticate);

router.get('/', validate({ query: programListQuerySchema }), getPrograms);
router.get('/:id', validate({ params: objectIdParamSchema }), getProgramById);
router.get('/:id/dashboard', authorize('admin', 'mentor'), validate({ params: objectIdParamSchema }), getProgramDashboard);

router.post('/', authorize('admin', 'mentor'), validate({ body: programSchema }), createProgram);
router.put('/:id', authorize('admin', 'mentor'), validate({ params: objectIdParamSchema, body: programUpdateSchema }), updateProgram);
router.delete('/:id', authorize('admin', 'mentor'), validate({ params: objectIdParamSchema }), deleteProgram);

router.get('/:id/enrollments', authorize('admin', 'mentor'), validate({ params: objectIdParamSchema }), getProgramEnrollments);
router.post('/:id/enroll', authorize('admin', 'mentor'), validate({ params: objectIdParamSchema, body: enrollSchema }), enrollUserInProgram);
router.delete('/:id/enroll/:userId', authorize('admin', 'mentor'), validate({ params: programUserParamSchema }), removeEnrollment);

module.exports = router;
