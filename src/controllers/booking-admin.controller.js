const { Booking, Worker } = require('../models');
const { notifyUser } = require('../services/notification.service');

async function listIssues(req, res) {
  const items = await Booking.find({ status: 'disputed' })
    .populate('customer', 'fullName')
    .populate({ path: 'worker', select: 'user', populate: { path: 'user', select: 'fullName' } })
    .sort({ updatedAt: 1 }).limit(100).lean();
  res.json({ data: items.map((item) => ({
    id: item._id, customerName: item.customer?.fullName || 'Customer',
    workerName: item.worker?.user?.fullName || 'Professional',
    reason: item.issueReason, date: item.preferredDate, details: item.details,
  })) });
}

async function resolveIssue(req, res) {
  const booking = await Booking.findOneAndUpdate(
    { _id: req.params.id, status: 'disputed' },
    { $set: { status: req.body.status, resolution: req.body.resolution, resolvedAt: new Date(),
      ...(req.body.status === 'cancelled' ? { cancellationReason: req.body.resolution } : {}) }, $unset: { activeSlot: 1 } },
    { returnDocument: 'after' },
  ).lean();
  if (!booking) return res.status(409).json({ error: { code: 'ISSUE_CLOSED', message: 'This issue is no longer open.' } });
  const worker = await Worker.findById(booking.worker).select('user').lean();
  const message = 'The booking issue was resolved as ' + booking.status + '.\nResolution: ' + booking.resolution;
  await notifyUser(booking.customer, 'Booking issue resolved', message);
  if (worker) await notifyUser(worker.user, 'Booking issue resolved', message);
  res.json({ data: { id: booking._id, status: booking.status } });
}

module.exports = { listIssues, resolveIssue };
