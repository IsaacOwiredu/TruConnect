const { Booking, ChatTyping, Message, Worker } = require('../models');
const { notifyUser } = require('../services/notification.service');

async function bookingForUser(id, user) {
  const booking = await Booking.findById(id).lean();
  if (!booking) return null;
  const worker = await Worker.findById(booking.worker).select('user').lean();
  if (!worker) return null;
  if (String(booking.customer) !== String(user._id) && String(worker.user) !== String(user._id)) return null;
  return { ...booking, workerUser: worker.user };
}

function notFound(res) {
  return res.status(404).json({ error: { code: 'CONVERSATION_NOT_FOUND', message: 'Conversation not found.' } });
}

async function conversations(req, res) {
  let filter = { customer: req.user._id };
  if (req.user.role === 'worker') {
    const worker = await Worker.findOne({ user: req.user._id }).select('_id').lean();
    if (!worker) return res.json({ data: [] });
    filter = { worker: worker._id };
  }
  const bookings = await Booking.find(filter).sort({ updatedAt: -1 }).limit(100)
    .populate('customer', 'fullName')
    .populate({ path: 'worker', select: 'user', populate: { path: 'user', select: 'fullName' } }).lean();
  const data = await Promise.all(bookings.map(async (booking) => {
    const [last, unread] = await Promise.all([
      Message.findOne({ booking: booking._id }).sort({ createdAt: -1, _id: -1 }).lean(),
      Message.countDocuments({ booking: booking._id, sender: { $ne: req.user._id }, readAt: null }),
    ]);
    return {
      bookingId: booking._id, status: booking.status, preferredDate: booking.preferredDate,
      slotHour: booking.slotHour, location: booking.location, details: booking.details,
      participant: req.user.role === 'worker' ? booking.customer?.fullName || 'Customer' : booking.worker?.user?.fullName || 'Professional',
      lastMessage: last?.body || '', lastAt: last?.createdAt || booking.createdAt, unread,
    };
  }));
  data.sort((a, b) => new Date(b.lastAt) - new Date(a.lastAt));
  res.json({ data });
}

async function history(req, res) {
  if (!await bookingForUser(req.params.id, req.user)) return notFound(res);
  const filter = { booking: req.params.id };
  if (req.query.before) filter.createdAt = { $lt: new Date(req.query.before) };
  if (req.query.q) {
    const special = '^$.*+?()[]{}|' + String.fromCharCode(92);
    const literal = [...req.query.q].map((char) => special.includes(char) ? String.fromCharCode(92) + char : char).join('');
    filter.body = new RegExp(literal, 'i');
  }
  const messages = await Message.find(filter).sort({ createdAt: -1, _id: -1 }).limit(100).lean();
  res.json({ data: messages.reverse().map((item) => ({
    id: item._id, body: item.body, own: String(item.sender) === String(req.user._id), createdAt: item.createdAt,
    deliveredAt: item.deliveredAt, readAt: item.readAt,
  })) });
}

async function sendMessage(req, res) {
  const booking = await bookingForUser(req.params.id, req.user);
  if (!booking) return notFound(res);
  const recipient = String(booking.customer) === String(req.user._id) ? booking.workerUser : booking.customer;
  const alreadyUnread = await Message.exists({ booking: booking._id, sender: req.user._id, readAt: null });
  const message = await Message.create({ booking: booking._id, sender: req.user._id, body: req.body.body });
  if (!alreadyUnread) {
    await notifyUser(recipient, 'New booking message', 'You have a new message in a booking conversation. Open your TruConnect messages to read it.');
  }
  await ChatTyping.deleteOne({ booking: booking._id, user: req.user._id });
  res.status(201).json({ data: { id: message._id, body: message.body, own: true, createdAt: message.createdAt, deliveredAt: null, readAt: null } });
}

async function typing(req, res) {
  if (!await bookingForUser(req.params.id, req.user)) return notFound(res);
  const filter = { booking: req.params.id, user: req.user._id };
  if (req.body.active) {
    await ChatTyping.updateOne(filter, { $set: { expiresAt: new Date(Date.now() + 5000) } }, { upsert: true });
  } else await ChatTyping.deleteOne(filter);
  res.json({ data: { active: req.body.active } });
}

async function stream(req, res) {
  if (!await bookingForUser(req.params.id, req.user)) return notFound(res);
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.flushHeaders();
  let closed = false;
  let running = false;
  let previous = '';
  async function tick() {
    if (closed || running) return;
    running = true;
    try {
      await Message.updateMany({ booking: req.params.id, sender: { $ne: req.user._id }, deliveredAt: null }, { $set: { deliveredAt: new Date() } });
      const [messages, typingUser] = await Promise.all([
        Message.find({ booking: req.params.id }).sort({ createdAt: -1, _id: -1 }).limit(100).lean(),
        ChatTyping.exists({ booking: req.params.id, user: { $ne: req.user._id }, expiresAt: { $gt: new Date() } }),
      ]);
      const payload = JSON.stringify({
        messages: messages.reverse().map((item) => ({
          id: item._id, body: item.body, own: String(item.sender) === String(req.user._id),
          createdAt: item.createdAt, deliveredAt: item.deliveredAt, readAt: item.readAt,
        })),
        typing: Boolean(typingUser),
      });
      if (!closed && payload !== previous) {
        res.write('event: chat\ndata: ' + payload + '\n\n');
        previous = payload;
      } else if (!closed) res.write(': keepalive\n\n');
    } catch (error) {
      if (!closed) res.end();
    } finally { running = false; }
  }
  const timer = setInterval(tick, 1000);
  res.on('close', () => { closed = true; clearInterval(timer); });
  tick();
}

async function markRead(req, res) {
  if (!await bookingForUser(req.params.id, req.user)) return notFound(res);
  await Message.updateMany({ booking: req.params.id, sender: { $ne: req.user._id }, readAt: null }, { $set: { readAt: new Date() } });
  res.json({ data: { read: true } });
}

module.exports = { conversations, history, markRead, sendMessage, stream, typing };
