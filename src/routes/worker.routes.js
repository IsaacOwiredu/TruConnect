const express = require('express');
const { body, param, query } = require('express-validator');
const asyncHandler = require('../middleware/async-handler');
const { authorizeRoles, requireAuth } = require('../middleware/require-auth');
const { csrfProtection } = require('../middleware/csrf-protection');
const validateRequest = require('../middleware/validate-request');
const { getMyProfile, getWorker, getWorkerReviews, listWorkers, submitReview, updateMyProfile, updateMyProfileImage } = require('../controllers/worker.controller');
const { reportWorker } = require('../controllers/report.controller');
const { listNotifications, readNotifications, updateCustomerName } = require('../controllers/customer.controller');
const { validDate } = require('../services/calendar.service');
const { scoreValidation } = require('../services/review-rating.service');
const { replyToReview } = require('../controllers/review-reply.controller');
const { Worker } = require('../models');
const { submitMyVerification } = require('../controllers/verification.controller');
const { handleVerificationUploadError, verificationUpload } = require('../middleware/verification-upload');
const { handleProfileImageUploadError, profileImageUpload } = require('../middleware/profile-image-upload');

const router = express.Router();

router.get('/', [
  query('q').optional().trim().isLength({ max: 80 }),
  query('location').optional().trim().isLength({ max: 100 }),
  query('category').optional().matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  query('verified').optional().isIn(['true', 'false', '1', '0']),
  query('availability').optional().isIn(['available', 'unavailable']),
  query('minRating').optional().isFloat({ min: 0, max: 5 }).toFloat(),
  query('date').optional().custom((value) => validDate(value) && value >= new Date().toISOString().slice(0, 10)).withMessage('Choose today or a future date.'),
  query('sort').optional().isIn(['recommended', 'rating', 'experience', 'availability']),
  query('page').optional().isInt({ min: 1, max: 100000 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 50 }).toInt(),
], validateRequest, listWorkers);

router.get('/me', requireAuth, authorizeRoles('worker'), getMyProfile);
router.put('/me/reviews/:id/reply', requireAuth, authorizeRoles('worker'), csrfProtection, [
  param('id').isMongoId(), body('reply').isString().trim().isLength({ min: 3, max: 2000 }),
], validateRequest, asyncHandler(replyToReview));
router.get('/me/calendar', requireAuth, authorizeRoles('worker'), asyncHandler(async (req, res) => {
  const worker = await Worker.findOne({ user: req.user._id }).select('calendar').lean();
  if (!worker) return res.status(404).json({ error: { message: 'Worker profile not found.' } });
  res.json({ data: worker.calendar || { weekly: [], startHour: 9, endHour: 17, blockedDates: [] } });
}));
router.put('/me/calendar', requireAuth, authorizeRoles('worker'), csrfProtection, [
  body('weekly').isArray({ max: 7 }),
  body('weekly.*').isInt({ min: 0, max: 6 }).toInt(),
  body('startHour').isInt({ min: 0, max: 23 }).toInt(),
  body('endHour').isInt({ min: 1, max: 24 }).toInt(),
  body('blockedDates').isArray({ max: 366 }),
  body('blockedDates.*').custom(validDate),
  body('endHour').custom((value, { req }) => value > req.body.startHour).withMessage('End time must follow start time.'),
], validateRequest, asyncHandler(async (req, res) => {
  const { weekly, startHour, endHour, blockedDates } = req.body;
  const worker = await Worker.findOneAndUpdate({ user: req.user._id }, {
    $set: { calendar: { weekly: [...new Set(weekly)], startHour, endHour, blockedDates: [...new Set(blockedDates)] } },
  }, { returnDocument: 'after', runValidators: true }).select('calendar').lean();
  if (!worker) return res.status(404).json({ error: { message: 'Worker profile not found.' } });
  res.json({ data: worker.calendar });
}));
router.get('/me/notifications', requireAuth, authorizeRoles('worker'), listNotifications);
router.post('/me/notifications/read', requireAuth, authorizeRoles('worker'), csrfProtection, readNotifications);
router.patch('/me/account', requireAuth, authorizeRoles('worker'), csrfProtection, [
  body('fullName').isString().trim().isLength({ min: 2, max: 100 }),
], validateRequest, updateCustomerName);
router.put('/me', requireAuth, authorizeRoles('worker'), csrfProtection, [
  body('categories').isArray({ min: 1, max: 1 }).withMessage('Choose exactly one occupation.'),
  body('categories.*').optional().isMongoId().withMessage('A service category is invalid.'),
  body('skills').isArray({ min: 1, max: 20 }).withMessage('Add between 1 and 20 skills.'),
  body('skills.*').isString().trim().isLength({ min: 1, max: 80 }),
  body('experienceYears').isInt({ min: 0, max: 80 }).toInt(),
  body('description').isString().trim().isLength({ min: 1, max: 2000 }).withMessage('Describe your services.'),
  body('location').isObject(),
  body('location.city').isString().trim().isLength({ min: 1, max: 100 }).withMessage('Enter your city or town.'),
  body('location.region').isString().trim().isLength({ min: 1, max: 100 }).withMessage('Enter your region.'),
  body('phone').isString().trim().matches(/^(?=(?:\D*\d){7})[+0-9\s().-]{7,30}$/).withMessage('Enter a valid phone number.'),
  body('whatsapp').isString().trim().matches(/^(?=(?:\D*\d){7})[+0-9\s().-]{7,30}$/).withMessage('Enter a valid WhatsApp number.'),
  body('availability').isIn(['available', 'unavailable']),
], validateRequest, asyncHandler(updateMyProfile));
router.post('/me/profile-image', requireAuth, authorizeRoles('worker'), csrfProtection, profileImageUpload.single('profileImage'), handleProfileImageUploadError, asyncHandler(updateMyProfileImage));
router.post('/me/verification', requireAuth, authorizeRoles('worker'), csrfProtection, verificationUpload.array('documents', 1), handleVerificationUploadError, [
  body('evidenceSummary').optional().isString().trim().isLength({ max: 1500 }),
], validateRequest, submitMyVerification);

router.get('/:id/reviews', [
  param('id').isMongoId(),
  query('page').optional().isInt({ min: 1, max: 100000 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 50 }).toInt(),
], validateRequest, getWorkerReviews);

router.post('/:id/reviews', requireAuth, authorizeRoles('customer'), csrfProtection, [
  param('id').isMongoId(),
  ...scoreValidation(),
  body('body').isString().trim().isLength({ min: 5, max: 2000 }),
], validateRequest, submitReview);

router.post('/:id/reports', requireAuth, authorizeRoles('customer'), csrfProtection, [
  param('id').isMongoId(),
  body('reason').isIn(['misrepresentation', 'conduct', 'spam', 'safety', 'other']),
  body('details').isString().trim().isLength({ min: 10, max: 2000 }),
], validateRequest, asyncHandler(reportWorker));

router.get('/:id', [param('id').isMongoId()], validateRequest, getWorker);

module.exports = router;
