const express = require('express');
const { body, param } = require('express-validator');
const { authorizeRoles, requireAuth } = require('../middleware/require-auth');
const { csrfProtection } = require('../middleware/csrf-protection');
const validateRequest = require('../middleware/validate-request');
const asyncHandler = require('../middleware/async-handler');
const { scoreValidation } = require('../services/review-rating.service');
const { cancelBooking, createBooking, getSlots, listBookings, rescheduleBooking, reviewBooking, updateBooking } = require('../controllers/booking.controller');

const router = express.Router();
router.use(requireAuth, authorizeRoles('customer', 'worker'));
router.get('/mine', asyncHandler(listBookings));
router.get('/slots/:id', [param('id').isMongoId(), require('express-validator').query('date').isString()], validateRequest, asyncHandler(getSlots));
const slotFields = [
  body('preferredDate').isString().matches(/^\d{4}-\d{2}-\d{2}$/).bail().isISO8601({ strict: true }),
  body('slotHour').isInt({ min: 0, max: 23 }).toInt(),
];
router.post('/:id/reschedule', authorizeRoles('customer'), csrfProtection, [
  param('id').isMongoId(), ...slotFields,
], validateRequest, asyncHandler(rescheduleBooking));
router.post('/:id/cancel', authorizeRoles('customer'), csrfProtection, [
  param('id').isMongoId(),
  body('reason').isString().trim().isLength({ min: 3, max: 1000 }).withMessage('Enter a cancellation reason.'),
], validateRequest, asyncHandler(cancelBooking));
router.post('/', authorizeRoles('customer'), csrfProtection, [
  body('workerId').isMongoId(),
  body('details').isString().trim().isLength({ min: 10, max: 2000 }).withMessage('Describe the job in 10 to 2000 characters.'),
  body('location').isString().trim().isLength({ min: 3, max: 250 }).withMessage('Enter the job location.'),
  ...slotFields,
], validateRequest, asyncHandler(createBooking));
router.patch('/:id', authorizeRoles('worker'), csrfProtection, [
  param('id').isMongoId(),
  body('status').isIn(['accepted', 'declined', 'in_progress', 'awaiting_confirmation']),
  body('reason').if(body('status').equals('declined')).isString().trim().isLength({ min: 3, max: 1000 }),
], validateRequest, asyncHandler(updateBooking));
router.post('/:id/confirm', authorizeRoles('customer'), csrfProtection, [param('id').isMongoId()], validateRequest, asyncHandler(require('../controllers/booking.controller').confirmBooking));
router.post('/:id/issue', authorizeRoles('customer'), csrfProtection, [
  param('id').isMongoId(), body('reason').isString().trim().isLength({ min: 10, max: 2000 }),
], validateRequest, asyncHandler(require('../controllers/booking.controller').raiseIssue));
router.post('/:id/review', authorizeRoles('customer'), csrfProtection, [
  param('id').isMongoId(),
  ...scoreValidation(),
  body('body').isString().trim().isLength({ min: 5, max: 2000 }),
], validateRequest, asyncHandler(reviewBooking));

module.exports = router;
