const fs = require('node:fs/promises');
const path = require('node:path');
const { Booking, ChatTyping, Dispute, DisputeAttachment, EmailNotification, Favorite, Message, Report, Review, User, VerificationRequest, Worker } = require('../models');
const { getPrivateDirectory } = require('./verification.service');

async function removeStoredFile(directory, name) {
  if (!name || path.basename(name) !== name || name === '.' || name === '..') return;
  await fs.unlink(path.join(directory, name)).catch((error) => {
    if (error.code !== 'ENOENT') console.error('Account file cleanup failed:', error.message);
  });
}

async function deleteAccount(userId) {
  const worker = await Worker.findOne({ user: userId }).select('_id profileImagePath').lean();
  const workerId = worker?._id;
  const requests = await VerificationRequest.find({ submittedBy: userId })
    .select('documents').lean();

  // Remove dependent records before the account so a failed operation can be retried.
  await Favorite.deleteMany({ $or: [{ customer: userId }, ...(workerId ? [{ worker: workerId }] : [])] });
  await EmailNotification.deleteMany({ user: userId });
  const bookingFilter = { $or: [{ customer: userId }, ...(workerId ? [{ worker: workerId }] : [])] };
  const bookingIds = await Booking.find(bookingFilter).distinct('_id');
  const disputeIds = await Dispute.find({ booking: { $in: bookingIds } }).distinct('_id');
  await DisputeAttachment.deleteMany({ dispute: { $in: disputeIds } });
  await Dispute.deleteMany({ _id: { $in: disputeIds } });
  await Dispute.updateMany({ 'history.actor': userId }, { $set: { 'history.$[entry].actor': null } }, { arrayFilters: [{ 'entry.actor': userId }] });
  await Message.deleteMany({ booking: { $in: bookingIds } });
  await ChatTyping.deleteMany({ booking: { $in: bookingIds } });
  await Booking.deleteMany(bookingFilter);
  await Review.deleteMany({ $or: [{ customer: userId }, ...(workerId ? [{ worker: workerId }] : [])] });
  await Report.deleteMany({ $or: [{ reporter: userId }, { targetUser: userId }] });
  await Review.updateMany({ moderatedBy: userId }, { $set: { moderatedBy: null } });
  await Report.updateMany({ reviewedBy: userId }, { $set: { reviewedBy: null } });
  await VerificationRequest.updateMany({ reviewedBy: userId }, { $set: { reviewedBy: null } });

  for (const request of requests) {
    for (const document of request.documents || []) {
      await removeStoredFile(getPrivateDirectory(), document.storageKey);
    }
  }
  await VerificationRequest.deleteMany({ submittedBy: userId });
  if (workerId) {
    const prefix = '/uploads/profiles/';
    if (worker.profileImagePath?.startsWith(prefix)) {
      await removeStoredFile(path.resolve(__dirname, '../../public/uploads/profiles'), worker.profileImagePath.slice(prefix.length));
    }
    await Worker.deleteOne({ _id: workerId });
  }
  await User.deleteOne({ _id: userId });
}

module.exports = { deleteAccount };
