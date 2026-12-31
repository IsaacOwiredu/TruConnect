const { Booking } = require('../models');
const { notifyUser } = require('./notification.service');

function today() {
  return new Date().toISOString().slice(0, 10);
}

function validDate(date) {
  return typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)
    && !Number.isNaN(Date.parse(date + 'T00:00:00Z'))
    && new Date(date + 'T00:00:00Z').toISOString().slice(0, 10) === date;
}

function allowedHour(worker, date, hour) {
  if (!validDate(date) || date < today() || !Number.isInteger(hour) || hour < 0 || hour > 23) return false;
  if (Date.parse(date + 'T00:00:00Z') + hour * 3600000 <= Date.now()) return false;
  const calendar = worker.calendar;
  const day = new Date(date + 'T00:00:00Z').getUTCDay();
  return Boolean(worker.availability === 'available' && calendar?.weekly?.includes(day)
    && !calendar.blockedDates?.includes(date) && hour >= calendar.startHour && hour < calendar.endHour);
}

function slotKey(workerId, date, hour) {
  return String(workerId) + ':' + date + ':' + hour;
}

async function availableSlots(worker, date) {
  if (!validDate(date) || date < today()) return [];
  const reserved = new Set((await Booking.find({ worker: worker._id, preferredDate: date, status: { $in: ['pending', 'accepted', 'in_progress', 'awaiting_confirmation'] } })
    .select('slotHour').lean()).map((item) => item.slotHour));
  return Array.from({ length: 24 }, (_, hour) => hour)
    .filter((hour) => allowedHour(worker, date, hour) && !reserved.has(hour));
}

async function sendReminders() {
  const now = Date.now();
  const bookings = await Booking.find({
    status: 'accepted', reminderSent: { $ne: true }, slotHour: { $exists: true },
    preferredDate: { $gte: today(), $lte: new Date(now + 86400000).toISOString().slice(0, 10) },
  }).select('customer worker preferredDate slotHour').lean();
  const { Worker } = require('../models');
  for (const booking of bookings) {
    const starts = Date.parse(booking.preferredDate + 'T00:00:00Z') + booking.slotHour * 3600000;
    if (starts <= now || starts > now + 86400000) continue;
    const claimed = await Booking.findOneAndUpdate({ _id: booking._id, status: 'accepted', reminderSent: { $ne: true }, preferredDate: booking.preferredDate, slotHour: booking.slotHour },
      { $set: { reminderSent: true } }, { returnDocument: 'after' });
    if (!claimed) continue;
    try {
      const worker = await Worker.findById(booking.worker).select('user').lean();
      const time = String(booking.slotHour).padStart(2, '0') + ':00 UTC on ' + booking.preferredDate;
      await notifyUser(booking.customer, 'Upcoming booking', 'Your booking starts at ' + time + '.');
      if (worker) await notifyUser(worker.user, 'Upcoming booking', 'Your booking starts at ' + time + '.');
    } catch (error) {
      await Booking.updateOne({ _id: booking._id }, { $set: { reminderSent: false } });
      console.error('Booking reminder failed:', error.message);
    }
  }
}

function startCalendarReminders() {
  let running;
  const tick = () => {
    if (!running) running = sendReminders().catch((error) => console.error('Calendar reminders failed:', error.message))
      .finally(() => { running = null; });
  };
  const timer = setInterval(tick, 60000);
  timer.unref();
  tick();
  return async () => { clearInterval(timer); if (running) await running; };
}

module.exports = { allowedHour, availableSlots, slotKey, today, validDate, startCalendarReminders };
