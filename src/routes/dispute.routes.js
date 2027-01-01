const express = require('express');
const multer = require('multer');
const { body, param } = require('express-validator');
const { requireAuth, authorizeRoles } = require('../middleware/require-auth');
const { csrfProtection } = require('../middleware/csrf-protection');
const validate = require('../middleware/validate-request');
const asyncHandler = require('../middleware/async-handler');
const controller = require('../controllers/dispute.controller');
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 3, fieldSize: 8000 } });
const router = express.Router();
router.use(requireAuth, authorizeRoles('customer', 'worker', 'admin'));
router.get('/', asyncHandler(controller.list));
router.post('/bookings/:id', authorizeRoles('customer', 'worker'), csrfProtection, [
  param('id').isMongoId(), body('reason').isString().trim().isLength({ min: 10, max: 2000 }),
], validate, asyncHandler(controller.report));
router.get('/:id/attachments/:attachmentId', [param('id').isMongoId(), param('attachmentId').isMongoId()], validate, asyncHandler(controller.download));
router.post('/:id/activity', csrfProtection, upload.single('file'), [
  param('id').isMongoId(), body('kind').isIn(['evidence', 'under_review', 'awaiting_evidence', 'decision_made', 'review_request']),
  body('text').isString().trim().isLength({ min: 3, max: 2000 }),
  body('decision').if(body('kind').equals('decision_made')).isIn(['completed', 'cancelled']),
], validate, asyncHandler(controller.contribute));
router.use((error, req, res, next) => {
  if (error instanceof multer.MulterError) return res.status(400).json({ error: { code: error.code, message: 'Upload one evidence file up to 5 MB.' } });
  return next(error);
});
module.exports = router;
