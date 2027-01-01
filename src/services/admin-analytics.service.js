const { Booking, Dispute, Review, ServiceCategory, User, Worker } = require('../models');
const DAY = 86400000;
const dateKey = (date) => date.toISOString().slice(0, 10);
function parseDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(value + 'T00:00:00.000Z');
  return Number.isFinite(+date) && dateKey(date) === value ? date : null;
}
function reportingPeriod(query, now = new Date()) {
  const today = parseDay(dateKey(now));
  const endDay = query.end ? parseDay(query.end) : today;
  const start = query.start ? parseDay(query.start) : new Date(+today - 29 * DAY);
  if (!start || !endDay || +endDay < +start || (+endDay - +start) / DAY >= 366 || +endDay > +today) return null;
  const end = new Date(+endDay + DAY);
  const days = Math.round((end - start) / DAY);
  return { start, end, previous: new Date(+start - days * DAY), days };
}
function bucketKey(day, unit) {
  const date = new Date(day + 'T00:00:00.000Z');
  if (unit === 'month') date.setUTCDate(1);
  if (unit === 'week') date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
  return dateKey(date);
}
const ratio = (a, b) => b ? Math.round(a / b * 1000) / 10 : null;
const changes = (current, previous) => previous ? Math.round((current - previous) / previous * 1000) / 10 : null;
const statusMap = (rows) => Object.fromEntries(rows.map((row) => [row._id, row.count]));
const countBy = (Model, match, field) => Model.aggregate([{ $match: match }, { $group: { _id: '$' + field, count: { $sum: 1 } } }]);
const daily = (Model, match, field) => Model.aggregate([
  { $match: match }, { $group: { _id: { day: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'UTC' } }, kind: '$' + field }, count: { $sum: 1 } } },
]);
async function getAnalytics(period, unit) {
  const { start, end, previous } = period;
  const range = { $gte: start, $lt: end };
  const [users, priorUsers, bookings, priorBookings, disputes, currentOpen, growth, bookingGrowth,
    popular, leaders, response, disputeTimes, disputeDecisions, active] = await Promise.all([
    countBy(User, { createdAt: range, role: { $in: ['customer', 'worker'] } }, 'role'),
    countBy(User, { createdAt: { $gte: previous, $lt: start }, role: { $in: ['customer', 'worker'] } }, 'role'),
    countBy(Booking, { createdAt: range }, 'status'),
    countBy(Booking, { createdAt: { $gte: previous, $lt: start } }, 'status'),
    countBy(Dispute, { createdAt: range }, 'status'),
    Dispute.countDocuments({ status: { $ne: 'decision_made' } }),
    daily(User, { createdAt: range, role: { $in: ['customer', 'worker'] } }, 'role'),
    daily(Booking, { createdAt: range }, 'status'),
    Booking.aggregate([{ $match: { createdAt: range } },
      { $lookup: { from: Worker.collection.name, localField: 'worker', foreignField: '_id', as: 'profile' } },
      { $unwind: '$profile' }, { $unwind: '$profile.categories' },
      { $group: { _id: '$profile.categories', count: { $sum: 1 } } }, { $sort: { count: -1 } }, { $limit: 10 },
      { $lookup: { from: ServiceCategory.collection.name, localField: '_id', foreignField: '_id', as: 'category' } },
      { $unwind: '$category' }, { $project: { _id: 0, name: '$category.name', count: 1 } }]),
    Booking.aggregate([{ $match: { createdAt: range } }, { $group: { _id: '$worker', total: { $sum: 1 },
      completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
      cancelled: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 1, 0] } },
      disputed: { $sum: { $cond: [{ $gt: [{ $strLenCP: { $ifNull: ['$issueReason', ''] } }, 0] }, 1, 0] } } } },
      { $sort: { completed: -1, total: -1 } }, { $limit: 10 }]),
    Booking.aggregate([{ $match: { createdAt: range, respondedAt: { $type: 'date' } } },
      { $group: { _id: null, count: { $sum: 1 }, ms: { $avg: { $subtract: ['$respondedAt', { $ifNull: ['$requestedAt', '$createdAt'] }] } } } }]),
    Dispute.aggregate([{ $match: { createdAt: range } },
      { $project: { createdAt: 1, decision: { $arrayElemAt: [{ $filter: { input: '$history', as: 'event', cond: { $eq: ['$$event.kind', 'decision_made'] } } }, 0] } } },
      { $match: { 'decision.createdAt': { $type: 'date' } } },
      { $group: { _id: null, count: { $sum: 1 }, ms: { $avg: { $subtract: ['$decision.createdAt', '$createdAt'] } } } }]),
    countBy(Dispute, { createdAt: range, status: 'decision_made' }, 'decision'),
    User.countDocuments({ role: { $in: ['customer', 'worker'] }, accountStatus: 'active' }),
  ]);
  const workerIds = leaders.map((row) => row._id);
  const [profiles, ratings, workerResponses] = await Promise.all([
    Worker.find({ _id: { $in: workerIds } }).select('user').populate('user', 'fullName').lean(),
    Review.aggregate([{ $match: { worker: { $in: workerIds }, createdAt: range, moderationStatus: 'approved' } }, { $group: { _id: '$worker', rating: { $avg: '$rating' }, count: { $sum: 1 } } }]),
    Booking.aggregate([{ $match: { worker: { $in: workerIds }, createdAt: range, respondedAt: { $type: 'date' } } },
      { $group: { _id: '$worker', ms: { $avg: { $subtract: ['$respondedAt', { $ifNull: ['$requestedAt', '$createdAt'] }] } }, count: { $sum: 1 } } }]),
  ]);
  const names = new Map(profiles.map((p) => [String(p._id), p.user?.fullName || 'Professional']));
  const scores = new Map(ratings.map((r) => [String(r._id), r]));
  const responseTimes = new Map(workerResponses.map((r) => [String(r._id), r]));
  const workers = leaders.map((row) => ({ ...row, name: names.get(String(row._id)) || 'Professional',
    completionRate: ratio(row.completed, row.total), rating: scores.get(String(row._id))?.rating ?? null,
    ratingCount: scores.get(String(row._id))?.count || 0,
    responseHours: responseTimes.has(String(row._id)) ? Math.round(responseTimes.get(String(row._id)).ms / 360000) / 10 : null }));
  const u = statusMap(users), pu = statusMap(priorUsers), b = statusMap(bookings), pb = statusMap(priorBookings), d = statusMap(disputes);
  const sum = (obj) => Object.values(obj).reduce((a, n) => a + n, 0);
  const series = new Map();
  for (let day = +start; day < +end; day += DAY) {
    const key = bucketKey(dateKey(new Date(day)), unit);
    if (!series.has(key)) series.set(key, { period: key, customers: 0, workers: 0, bookings: 0 });
  }
  for (const row of growth) { const item = series.get(bucketKey(row._id.day, unit)); if (item && ['customer', 'worker'].includes(row._id.kind)) item[row._id.kind + 's'] += row.count; }
  for (const row of bookingGrowth) { const item = series.get(bucketKey(row._id.day, unit)); if (item) item.bookings += row.count; }
  return { period: { start: dateKey(start), end: dateKey(new Date(+end - DAY)), unit, timezone: 'UTC' },
    summary: { customers: u.customer || 0, workers: u.worker || 0, bookings: sum(b), completed: b.completed || 0,
      completionRate: ratio(b.completed || 0, sum(b)), activeAccounts: active, openDisputes: currentOpen,
      disputesOpened: sum(d), registrationChange: changes(sum(u), sum(pu)), bookingChange: changes(sum(b), sum(pb)),
      responseHours: response[0] ? Math.round(response[0].ms / 360000) / 10 : null, responseCount: response[0]?.count || 0,
      resolutionHours: disputeTimes[0] ? Math.round(disputeTimes[0].ms / 360000) / 10 : null, resolvedCount: disputeTimes[0]?.count || 0 },
    bookingStatuses: b, disputeStatuses: d, disputeDecisions: statusMap(disputeDecisions), series: [...series.values()], services: popular, workers };
}
module.exports = { reportingPeriod, getAnalytics };
