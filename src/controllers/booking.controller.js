const { Booking, Review, User, Worker } = require('../models');
const { notifyUser } = require('../services/notification.service');
const { allowedHour, slotAvailability, slotKey, validDate } = require('../services/calendar.service');
const { averageScore, scoreValues } = require('../services/review-rating.service');

function missing(res) {
  return res.status(404).json({ error: { code: 'BOOKING_NOT_FOUND', message: 'Booking not found.' } });
}

async function listBookings(req, res) {
  let filter = { customer: req.user._id };
  if (req.user.role === 'worker') {
    const worker = await Worker.findOne({ user: req.user._id }).select('_id').lean();
    if (!worker) return res.json({ data: [] });
    filter = { worker: worker._id };
  }
  const bookings = await Booking.find(filter)
    .populate('customer', 'fullName')
    .populate({ path: 'worker', select: 'user', populate: { path: 'user', select: 'fullName' } })
    .sort({ createdAt: -1 }).limit(100).lean();
  const reviewed = req.user.role === 'customer'
    ? await Review.find({ customer: req.user._id, worker: { $in: bookings.map((item) => item.worker?._id).filter(Boolean) } }).select('worker').lean()
    : [];
  const reviewedWorkers = new Set(reviewed.map((item) => String(item.worker)));
  res.json({ data: bookings.map((item) => ({
    id: item._id,
    customerName: item.customer?.fullName || 'Customer',
    workerName: item.worker?.user?.fullName || 'Professional',
    workerId: item.worker?._id,
    details: item.details, location: item.location, preferredDate: item.preferredDate, slotHour: item.slotHour,
    status: item.status, createdAt: item.createdAt, cancellationReason: item.cancellationReason,
    issueReason: item.issueReason, resolution: item.resolution,
    reviewed: reviewedWorkers.has(String(item.worker?._id)),
  })) });
}

async function createBooking(req, res) {
  const worker = await Worker.findOne({ _id: req.body.workerId, availability: 'available' }).lean();
  const active = worker && await User.exists({ _id: worker.user, role: 'worker', accountStatus: 'active' });
  if (!active) return res.status(404).json({ error: { code: 'WORKER_UNAVAILABLE', message: 'This professional is currently unavailable.' } });
  if (!allowedHour(worker, req.body.preferredDate, req.body.slotHour)) return slotUnavailable(res);
  let booking;
  try {
    booking = await Booking.create({
      customer: req.user._id, worker: worker._id, details: req.body.details,
      location: req.body.location, preferredDate: req.body.preferredDate, slotHour: req.body.slotHour,
      activeSlot: slotKey(worker._id, req.body.preferredDate, req.body.slotHour),
    });
  } catch (error) {
    if (error.code === 11000) return slotUnavailable(res);
    throw error;
  }
  await notifyUser(worker.user, 'New booking request', 'A customer has requested a service for ' + booking.preferredDate + '. Open your worker dashboard to respond.');
  res.status(201).json({ data: { id: booking._id, status: booking.status } });
}

function slotUnavailable(res) {
  return res.status(409).json({ error: { code: 'SLOT_UNAVAILABLE', message: 'That time is unavailable. Choose another slot.' } });
}

async function getSlots(req, res) {
  const worker = await Worker.findById(req.params.id).lean();
  if (!worker || !await User.exists({ _id: worker.user, role: 'worker', accountStatus: 'active' })) return missing(res);
  if (!validDate(req.query.date)) return res.status(400).json({ error: { code: 'INVALID_DATE', message: 'Choose a valid date.' } });
  res.json({ data: { date: req.query.date, ...await slotAvailability(worker, req.query.date), timeZone: 'UTC' } });
}

async function rescheduleBooking(req, res) {
  const booking = await Booking.findOne({ _id: req.params.id, customer: req.user._id, status: { $in: ['pending', 'accepted'] } }).lean();
  if (!booking) return missing(res);
  const worker = await Worker.findById(booking.worker).lean();
  if (!worker || !allowedHour(worker, req.body.preferredDate, req.body.slotHour)
    || !await User.exists({ _id: worker.user, role: 'worker', accountStatus: 'active' })) return slotUnavailable(res);
  const key = slotKey(worker._id, req.body.preferredDate, req.body.slotHour);
  try {
    const updated = await Booking.findOneAndUpdate(
      { _id: booking._id, customer: req.user._id, status: { $in: ['pending', 'accepted'] }, updatedAt: booking.updatedAt },
      { $set: { preferredDate: req.body.preferredDate, slotHour: req.body.slotHour, activeSlot: key, status: 'pending', reminderSent: false, requestedAt: new Date() }, $unset: { respondedAt: 1 } },
      { returnDocument: 'after' },
    );
    if (!updated) return slotUnavailable(res);
  } catch (error) {
    if (error.code === 11000) return slotUnavailable(res);
    throw error;
  }
  await notifyUser(worker.user, 'Booking rescheduled', 'The customer requested a new time on ' + req.body.preferredDate + '. Please respond in your dashboard.');
  res.json({ data: { id: booking._id, status: 'pending' } });
}

async function updateBooking(req, res) {
  const worker = await Worker.findOne({ user: req.user._id }).select('_id').lean();
  if (!worker) return missing(res);
  const from = { accepted: 'pending', declined: 'pending', in_progress: 'accepted', awaiting_confirmation: 'in_progress' }[req.body.status];
  const booking = await Booking.findOneAndUpdate(
    { _id: req.params.id, worker: worker._id, status: from },
    { $set: { status: req.body.status, ...(['accepted', 'declined'].includes(req.body.status) ? { respondedAt: new Date() } : {}), ...(req.body.status === 'declined' ? { cancellationReason: req.body.reason } : {}) }, ...(req.body.status === 'declined' ? { $unset: { activeSlot: 1 } } : {}) }, { returnDocument: 'after' },
  ).lean();
  if (!booking) return res.status(409).json({ error: { code: 'BOOKING_STATE_CHANGED', message: 'This booking cannot be updated in its current state.' } });
  await notifyUser(booking.customer, 'Booking updated',
    'Your booking for ' + booking.preferredDate + ' is now ' + booking.status.replaceAll('_', ' ') + '.' +
    (booking.cancellationReason ? '\nReason: ' + booking.cancellationReason : ''));
  res.json({ data: { id: booking._id, status: booking.status } });
}

async function reviewBooking(req, res) {
  const booking = await Booking.findOne({ _id: req.params.id, customer: req.user._id, status: 'completed' }).lean();
  if (!booking) return missing(res);
  if (await Review.exists({ customer: req.user._id, worker: booking.worker })) {
    return res.status(409).json({ error: { code: 'REVIEW_ALREADY_SUBMITTED', message: 'You have already reviewed this professional.' } });
  }
  try {
    const review = await Review.create({
      booking: booking._id, customer: req.user._id, worker: booking.worker,
      rating: averageScore(req.body.scores), scores: scoreValues(req.body.scores), body: req.body.body,
    });
    return res.status(201).json({ data: { id: review._id, status: review.moderationStatus } });
  } catch (error) {
    if (error.code !== 11000) throw error;
    return res.status(409).json({ error: { code: 'REVIEW_ALREADY_SUBMITTED', message: 'You have already reviewed this professional.' } });
  }
}

async function cancelBooking(req, res) {
  const booking = await Booking.findOneAndUpdate({
    _id: req.params.id, customer: req.user._id, status: { $in: ['pending', 'accepted'] },
  }, { $set: { status: 'cancelled', cancellationReason: req.body.reason }, $unset: { activeSlot: 1 } }, { returnDocument: 'after' }).lean();
  if (!booking) return res.status(409).json({ error: { code: 'BOOKING_STATE_CHANGED', message: 'This booking cannot be cancelled.' } });
  const worker = await Worker.findById(booking.worker).select('user').lean();
  if (worker) await notifyUser(worker.user, 'Booking cancelled', 'The customer cancelled the booking for ' + booking.preferredDate + '. Reason: ' + booking.cancellationReason);
  res.json({ data: { id: booking._id, status: booking.status } });
}

async function notifyBookingWorker(booking, subject, message) {
  const worker = await Worker.findById(booking.worker).select('user').lean();
  if (worker) await notifyUser(worker.user, subject, message);
}

async function confirmBooking(req, res) {
  const booking = await Booking.findOneAndUpdate({
    _id: req.params.id, customer: req.user._id, status: 'awaiting_confirmation',
  }, { $set: { status: 'completed' }, $unset: { activeSlot: 1 } }, { returnDocument: 'after' }).lean();
  if (!booking) return res.status(409).json({ error: { code: 'BOOKING_STATE_CHANGED', message: 'This booking cannot be confirmed.' } });
  await notifyBookingWorker(booking, 'Booking completed', 'The customer confirmed completion of the booking for ' + booking.preferredDate + '.');
  res.json({ data: { id: booking._id, status: booking.status } });
}

async function raiseIssue(req, res) {
  const booking = await Booking.findOneAndUpdate({
    _id: req.params.id, customer: req.user._id, status: { $in: ['in_progress', 'awaiting_confirmation'] },
  }, { $set: { status: 'disputed', issueReason: req.body.reason }, $unset: { activeSlot: 1 } }, { returnDocument: 'after' }).lean();
  if (!booking) return res.status(409).json({ error: { code: 'BOOKING_STATE_CHANGED', message: 'An issue cannot be raised for this booking.' } });
  await notifyBookingWorker(booking, 'Booking issue raised', 'The customer raised an issue with the booking for ' + booking.preferredDate + '. An admin will review it.');
  res.json({ data: { id: booking._id, status: booking.status } });
}

module.exports = { cancelBooking, confirmBooking, createBooking, getSlots, listBookings, notifyBookingWorker, raiseIssue, rescheduleBooking, reviewBooking, updateBooking };
