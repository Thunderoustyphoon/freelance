const express = require('express');
const router = express.Router();
const { updateProgress, getMyProgress } = require('../controllers/progressController');
const { authenticate } = require('../middleware/authenticate');
const validate = require('../middleware/validate');
const { progressUpdateSchema, programIdParamSchema } = require('../validation/schemas');

router.use(authenticate);

router.get('/program/:programId', validate({ params: programIdParamSchema }), getMyProgress);
router.post('/', validate({ body: progressUpdateSchema }), updateProgress);

module.exports = router;
