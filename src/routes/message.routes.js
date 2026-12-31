const express = require('express');
const { body, param, query } = require('express-validator');
const { requireAuth, authorizeRoles } = require('../middleware/require-auth');
const { csrfProtection } = require('../middleware/csrf-protection');
const validateRequest = require('../middleware/validate-request');
const asyncHandler = require('../middleware/async-handler');
const { conversations, history, markRead, sendMessage, stream, typing } = require('../controllers/message.controller');

const router = express.Router();
router.use(requireAuth, authorizeRoles('customer', 'worker'));
router.get('/', asyncHandler(conversations));
router.get('/:id/stream', [param('id').isMongoId()], validateRequest, asyncHandler(stream));
router.post('/:id/typing', csrfProtection, [
  param('id').isMongoId(), body('active').isBoolean().toBoolean(),
], validateRequest, asyncHandler(typing));
router.get('/:id', [
  param('id').isMongoId(),
  query('before').optional().isISO8601(),
  query('q').optional().isString().trim().isLength({ min: 1, max: 100 }),
], validateRequest, asyncHandler(history));
router.post('/:id', csrfProtection, [
  param('id').isMongoId(),
  body('body').isString().trim().isLength({ min: 1, max: 2000 }),
], validateRequest, asyncHandler(sendMessage));
router.post('/:id/read', csrfProtection, [param('id').isMongoId()], validateRequest, asyncHandler(markRead));
module.exports = router;
