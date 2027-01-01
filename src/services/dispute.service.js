const { Booking, Dispute, DisputeAttachment, User, Worker } = require('../models');
const { notifyUser } = require('./notification.service');

async function ensureDispute(booking, actor) {
  const worker = await Worker.findById(booking.worker).select('user').lean();
  if (!worker) return null;
  try {
    return await Dispute.findOneAndUpdate({ booking: booking._id }, { $setOnInsert: {
      customer: booking.customer, workerUser: worker.user, reason: booking.issueReason,
      createdAt: booking.updatedAt || new Date(), updatedAt: booking.updatedAt || new Date(),
      history: [{ kind: 'reported', actor: actor || booking.customer, text: booking.issueReason, createdAt: booking.updatedAt || new Date() }],
    } }, { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true, timestamps: false });
  } catch (error) {
    if (error.code === 11000) return Dispute.findOne({ booking: booking._id });
    throw error;
  }
}

async function importOpenDisputes() {
  const cursor = Booking.aggregate([
    { $match: { status: 'disputed', issueReason: { $type: 'string' } } },
    { $lookup: { from: Dispute.collection.name, localField: '_id', foreignField: 'booking', as: 'existingDispute' } },
    { $match: { existingDispute: { $size: 0 } } },
    { $project: { existingDispute: 0 } },
  ]).cursor();
  for await (const booking of cursor) await ensureDispute(booking);
}

async function notifyParticipants(dispute, subject, message, except) {
  const ids = [...new Set([String(dispute.customer), String(dispute.workerUser)])];
  await Promise.all(ids.filter((id) => id !== String(except || '')).map((id) => notifyUser(id, subject, message)));
}

async function notifyAdministrators(subject, message) {
  const admins = await User.find({ role: 'admin', accountStatus: 'active' }).select('_id').lean();
  await Promise.all(admins.map((admin) => notifyUser(admin._id, subject, message)));
}

async function participantFilter(user) {
  return user.role === 'admin' ? {} : { $or: [{ customer: user._id }, { workerUser: user._id }] };
}

async function storeAttachment(disputeId, file) {
  if (!file) return undefined;
  const b = file.buffer;
  const signatures = {
    'application/pdf': () => b.subarray(0, 5).toString() === '%PDF-',
    'image/jpeg': () => b[0] === 255 && b[1] === 216 && b[2] === 255,
    'image/png': () => b.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])),
    'image/webp': () => b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP',
  };
  if (!signatures[file.mimetype]?.()) {
    const error = new Error('Choose a valid PDF, JPEG, PNG or WebP file.');
    error.statusCode = 415;
    throw error;
  }
  const name = require('node:path').basename(file.originalname.replaceAll('\\', '/')).slice(0, 180) || 'evidence';
  const attachment = await DisputeAttachment.create({ dispute: disputeId, name, contentType: file.mimetype, data: b });
  return attachment._id;
}

module.exports = { ensureDispute, importOpenDisputes, notifyAdministrators, notifyParticipants, participantFilter, storeAttachment };
