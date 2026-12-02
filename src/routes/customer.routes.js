const express = require('express');
const { param } = require('express-validator');
const { authorizeRoles, requireAuth } = require('../middleware/require-auth');
const { csrfProtection } = require('../middleware/csrf-protection');
const validateRequest = require('../middleware/validate-request');
const { addMyFavorite, listMyFavorites, listMyReviews, removeMyFavorite } = require('../controllers/customer.controller');

const router = express.Router();
router.use(requireAuth, authorizeRoles('customer'));
router.get('/reviews', listMyReviews);
router.get('/favorites', listMyFavorites);
router.post('/favorites/:workerId', csrfProtection, [
  param('workerId').isMongoId().withMessage('A professional profile ID is invalid.'),
], validateRequest, addMyFavorite);
router.delete('/favorites/:workerId', csrfProtection, [
  param('workerId').isMongoId().withMessage('A professional profile ID is invalid.'),
], validateRequest, removeMyFavorite);

module.exports = router;
