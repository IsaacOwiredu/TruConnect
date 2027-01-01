const { Booking } = require('../models');
const { notifyUser } = require('./notification.service');
const DEFAULT_WEEKLY = [1, 2, 3, 4, 5, 6];

function effectiveCalendar(worker) {
  const calendar = worker.calendar || {};
  const weekly = calendar.weekly || [];
  return { weekly: weekly.length || calendar.configured ? weekly : [...DEFAULT_WEEKLY],
    startHour: calendar.startHour ?? 9, endHour: calendar.endHour ?? 17,
    blockedDates: calendar.blockedDates || [] };
}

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
  const calendar = effectiveCalendar(worker);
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

async function slotAvailability(worker, date) {
  const calendar = effectiveCalendar(worker);
  if (!validDate(date) || date < today()) return { hours: [], reason: 'past_date' };
  if (worker.availability !== 'available') return { hours: [], reason: 'unavailable' };
  if (calendar.blockedDates.includes(date)) return { hours: [], reason: 'blocked' };
  if (!calendar.weekly.includes(new Date(date + 'T00:00:00Z').getUTCDay())) return { hours: [], reason: 'non_working_day' };
  const hours = await availableSlots(worker, date);
  return { hours, reason: hours.length ? null : 'no_remaining_slots' };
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

module.exports = { allowedHour, availableSlots, slotAvailability, effectiveCalendar, DEFAULT_WEEKLY, slotKey, today, validDate, startCalendarReminders };
