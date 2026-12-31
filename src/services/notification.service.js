const { EmailNotification, User } = require('../models');
const { isEmailConfigured, sendNotificationEmail } = require('./email.service');

async function notifyUser(user, subject, message) {
  if (!user) return;
  await EmailNotification.create({ user, subject, message });
}

async function notifyActiveUsers(subject, message) {
  const cursor = User.find({ accountStatus: 'active', emailVerified: { $ne: false } }).select('_id').lean().cursor();
  let batch = [];
  for await (const user of cursor) {
    batch.push({ user: user._id, subject, message });
    if (batch.length === 500) {
      await EmailNotification.insertMany(batch);
      batch = [];
    }
  }
  if (batch.length) await EmailNotification.insertMany(batch);
}

async function deliverPendingNotifications() {
  if (!isEmailConfigured()) return;
  for (let count = 0; count < 100; count++) {
    const now = new Date();
    const notification = await EmailNotification.findOneAndUpdate({
      sentAt: null,
      nextAttemptAt: { $lte: now },
      $or: [{ leaseUntil: null }, { leaseUntil: { $lte: now } }],
    }, { $set: { leaseUntil: new Date(Date.now() + 5 * 60 * 1000) }, $inc: { attempts: 1 } }, { returnDocument: 'after', sort: { nextAttemptAt: 1 } });
    if (!notification) return;
    try {
      const user = await User.findById(notification.user).select('email').lean();
      if (user) await sendNotificationEmail(user.email, notification.subject, notification.message);
      await EmailNotification.updateOne({ _id: notification._id }, { $set: { sentAt: new Date(), leaseUntil: null } });
    } catch (error) {
      const delay = Math.min(60 * 60 * 1000, 30000 * 2 ** Math.min(notification.attempts - 1, 7));
      await EmailNotification.updateOne({ _id: notification._id }, {
        $set: { leaseUntil: null, nextAttemptAt: new Date(Date.now() + delay) },
      });
      console.error('Notification delivery failed; retry scheduled:', error.message);
    }
  }
}

function startNotificationDelivery() {
  let running;
  const tick = () => {
    if (!running) running = deliverPendingNotifications()
      .catch((error) => console.error('Notification processing failed:', error.message))
      .finally(() => { running = null; });
  };
  const timer = setInterval(tick, 30000);
  timer.unref();
  tick();
  return async () => {
    clearInterval(timer);
    if (running) await running;
  };
}

module.exports = { notifyUser, notifyActiveUsers, startNotificationDelivery };
