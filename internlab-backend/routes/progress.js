const express = require('express');
const router = express.Router();
const { updateProgress, getMyProgress } = require('../controllers/progressController');
const { authenticate } = require('../middleware/authenticate');
const validate = require('../middleware/validate');
const { progressUpdateSchema } = require('../validation/schemas');

router.use(authenticate);

router.get('/program/:programId', getMyProgress);
router.post('/', validate(progressUpdateSchema), updateProgress);

module.exports = router;
