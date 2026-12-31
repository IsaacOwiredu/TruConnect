const { Review, Worker } = require('../models');
const { notifyUser } = require('../services/notification.service');

async function replyToReview(req, res) {
  const worker = await Worker.findOne({ user: req.user._id }).select('_id').lean();
  if (!worker) return res.status(404).json({ error: { message: 'Worker profile not found.' } });
  const previous = await Review.findOne({ _id: req.params.id, worker: worker._id, moderationStatus: 'approved' }).select('customer workerReply').lean();
  if (!previous) return res.status(404).json({ error: { message: 'Approved review not found.' } });
  const review = await Review.findOneAndUpdate({ _id: previous._id, worker: worker._id, moderationStatus: 'approved' },
    { $set: { workerReply: req.body.reply, repliedAt: new Date() } }, { returnDocument: 'after' }).lean();
  if (!review) return res.status(409).json({ error: { message: 'This review is no longer available.' } });
  if (!previous.workerReply) await notifyUser(review.customer, 'Response to your review', 'The professional responded to your review. View their profile to read the response.');
  res.json({ data: { reply: review.workerReply, repliedAt: review.repliedAt } });
}

module.exports = { replyToReview };
