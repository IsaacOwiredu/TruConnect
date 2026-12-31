const express = require('express');
const { body, param } = require('express-validator');
const { authorizeRoles, requireAuth } = require('../middleware/require-auth');
const { csrfProtection } = require('../middleware/csrf-protection');
const validateRequest = require('../middleware/validate-request');
const { addMyFavorite, listMyFavorites, listMyReviews, removeMyFavorite, listNotifications, readNotifications, updateCustomerName } = require('../controllers/customer.controller');

const router = express.Router();
router.use(requireAuth, authorizeRoles('customer'));
router.get('/notifications', listNotifications);
router.post('/notifications/read', csrfProtection, readNotifications);
router.patch('/profile', csrfProtection, [
  body('fullName').isString().trim().isLength({ min: 2, max: 100 }),
], validateRequest, updateCustomerName);
router.get('/reviews', listMyReviews);
router.get('/favorites', listMyFavorites);
router.post('/favorites/:workerId', csrfProtection, [
  param('workerId').isMongoId().withMessage('A professional profile ID is invalid.'),
], validateRequest, addMyFavorite);
router.delete('/favorites/:workerId', csrfProtection, [
  param('workerId').isMongoId().withMessage('A professional profile ID is invalid.'),
], validateRequest, removeMyFavorite);

module.exports = router;
