const { EmailNotification, Favorite, Review, User, Worker } = require('../models');
const asyncHandler = require('../middleware/async-handler');

const listMyReviews = asyncHandler(async (req, res) => {
  const items = await Review.find({ customer: req.user._id })
    .populate({ path: 'worker', select: 'user', populate: { path: 'user', select: 'fullName' } })
    .select('worker rating scores booking workerReply body moderationStatus createdAt')
    .sort({ createdAt: -1 })
    .limit(100)
    .lean()
    .exec();
  res.json({ data: items.map((review) => ({
    id: String(review._id),
    workerName: review.worker?.user?.fullName || 'Professional profile',
    workerId: review.worker?._id ? String(review.worker._id) : null,
    rating: review.rating,
    scores: review.scores, verifiedBooking: Boolean(review.booking), workerReply: review.workerReply,
    body: review.body,
    status: review.moderationStatus,
    createdAt: review.createdAt,
  })) });
});

const listMyFavorites = asyncHandler(async (req, res) => {
  const favorites = await Favorite.find({ customer: req.user._id })
    .sort({ createdAt: -1 })
    .populate({
      path: 'worker',
      select: 'user categories skills experienceYears description location profileImagePath availability verificationStatus',
      populate: [
        { path: 'user', select: 'fullName role accountStatus' },
        { path: 'categories', select: 'name slug' },
      ],
    })
    .lean()
    .exec();
  const data = favorites.map(({ worker }) => worker)
    .filter((worker) => worker && worker.user?.role === 'worker' && worker.user.accountStatus === 'active')
    .map((worker) => ({
      _id: String(worker._id),
      fullName: worker.user.fullName,
      categories: worker.categories || [],
      skills: worker.skills || [],
      experienceYears: worker.experienceYears,
      description: worker.description,
      location: worker.location,
      profileImagePath: worker.profileImagePath,
      availability: worker.availability,
      verificationStatus: worker.verificationStatus,
    }));
  res.json({ data });
});

const addMyFavorite = asyncHandler(async (req, res) => {
  const worker = await Worker.findById(req.params.workerId).select('user').lean().exec();
  if (!worker) return res.status(404).json({ error: { code: 'WORKER_NOT_FOUND', message: 'Professional profile not found.' } });
  const activeWorker = await User.exists({ _id: worker.user, role: 'worker', accountStatus: 'active' });
  if (!activeWorker) return res.status(404).json({ error: { code: 'WORKER_NOT_FOUND', message: 'Professional profile not found.' } });
  await Favorite.findOneAndUpdate(
    { customer: req.user._id, worker: worker._id },
    { $setOnInsert: { customer: req.user._id, worker: worker._id } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  ).exec();
  res.status(201).json({ data: { workerId: String(worker._id), saved: true } });
});

const removeMyFavorite = asyncHandler(async (req, res) => {
  await Favorite.findOneAndDelete({ customer: req.user._id, worker: req.params.workerId }).exec();
  res.json({ data: { workerId: req.params.workerId, saved: false } });
});

const listNotifications = asyncHandler(async (req, res) => {
  const items = await EmailNotification.find({ user: req.user._id })
    .select('subject message readAt createdAt').sort({ createdAt: -1 }).limit(100).lean();
  res.json({ data: items });
});

const readNotifications = asyncHandler(async (req, res) => {
  await EmailNotification.updateMany({ user: req.user._id, readAt: null }, { $set: { readAt: new Date() } });
  res.json({ data: { read: true } });
});

const updateCustomerName = asyncHandler(async (req, res) => {
  const user = await User.findByIdAndUpdate(req.user._id, { $set: { fullName: req.body.fullName } },
    { returnDocument: 'after', runValidators: true }).select('fullName email').lean();
  res.json({ data: user });
});

module.exports = { addMyFavorite, listMyFavorites, listMyReviews, removeMyFavorite, listNotifications, readNotifications, updateCustomerName };
