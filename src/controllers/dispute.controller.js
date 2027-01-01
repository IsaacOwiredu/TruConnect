const { Booking, Dispute, DisputeAttachment, Worker } = require('../models');
const { ensureDispute, importOpenDisputes, notifyAdministrators, notifyParticipants, participantFilter, storeAttachment } = require('../services/dispute.service');

const fail = (res, code, message, status = 409) => res.status(status).json({ error: { code, message } });
async function list(req, res) {
  await importOpenDisputes();
  const items = await Dispute.find(await participantFilter(req.user))
    .populate('customer', 'fullName').populate('workerUser', 'fullName')
    .populate('booking', 'details preferredDate')
    .populate('history.actor', 'fullName').populate('history.attachment', 'name contentType')
    .sort({ updatedAt: -1 }).limit(100).lean();
  res.json({ data: items.map((item) => ({
    id: item._id, booking: item.booking, customer: item.customer?.fullName || 'Customer',
    worker: item.workerUser?.fullName || 'Professional', reason: item.reason, status: item.status,
    reviewUsed: item.reviewUsed, decision: item.decision, updatedAt: item.updatedAt,
    history: item.history.map((entry) => ({ kind: entry.kind, text: entry.text, createdAt: entry.createdAt,
      actor: entry.actor?.fullName || 'TruConnect', attachment: entry.attachment ? { id: entry.attachment._id, name: entry.attachment.name } : null })),
  })) });
}

async function report(req, res) {
  const worker = req.user.role === 'worker' ? await Worker.findOne({ user: req.user._id }).select('_id').lean() : null;
  if (req.user.role === 'worker' && !worker) return fail(res, 'NOT_FOUND', 'Booking not found.', 404);
  const owner = worker ? { worker: worker._id } : { customer: req.user._id };
  const booking = await Booking.findOneAndUpdate({ _id: req.params.id, ...owner, status: { $in: ['in_progress', 'awaiting_confirmation'] } },
    { $set: { status: 'disputed', issueReason: req.body.reason }, $unset: { activeSlot: 1 } }, { returnDocument: 'after' });
  if (!booking) return fail(res, 'BOOKING_STATE_CHANGED', 'An issue cannot be raised for this booking.');
  const dispute = await ensureDispute(booking, req.user._id);
  if (dispute) await notifyParticipants(dispute, 'Booking dispute opened', 'A dispute was opened. Visit Disputes in your dashboard to follow updates and submit evidence.', req.user._id);
  if (dispute) await notifyAdministrators('New booking dispute', 'A booking dispute needs review. Open Disputes in the admin dashboard.');
  res.status(201).json({ data: { id: dispute?._id, bookingId: booking._id, status: 'reported' } });
}

async function contribute(req, res) {
  const dispute = await Dispute.findOne({ _id: req.params.id, ...await participantFilter(req.user) });
  if (!dispute) return fail(res, 'NOT_FOUND', 'Dispute not found.', 404);
  const kind = req.body.kind;
  const admin = req.user.role === 'admin';
  const allowed = admin ? ['under_review', 'awaiting_evidence', 'decision_made'] : ['evidence', 'review_request'];
  if (!allowed.includes(kind)) return fail(res, 'INVALID_ACTION', 'Choose an available action.', 400);
  if (['decision_made'].includes(dispute.status) && kind !== 'review_request') return fail(res, 'DISPUTE_CLOSED', 'This dispute has a decision.');
  if (kind === 'review_request' && (dispute.status !== 'decision_made' || dispute.reviewUsed)) return fail(res, 'REVIEW_UNAVAILABLE', 'A review is not available.');
  if (kind === 'evidence' && !['reported', 'under_review', 'awaiting_evidence', 'review_requested'].includes(dispute.status)) return fail(res, 'DISPUTE_CLOSED', 'Evidence is no longer accepted.');
  if (req.file && kind !== 'evidence') return fail(res, 'INVALID_FILE', 'Files can only be attached to evidence.', 400);
  if (kind === 'decision_made' && !['completed', 'cancelled'].includes(req.body.decision)) return fail(res, 'INVALID_DECISION', 'Choose a booking outcome.', 400);
  const attachment = await storeAttachment(dispute._id, req.file);
  const changes = {};
  if (admin) changes.status = kind;
  if (kind === 'review_request') { changes.status = 'review_requested'; changes.reviewUsed = true; }
  if (kind === 'decision_made') changes.decision = req.body.decision;
  const updated = await Dispute.findOneAndUpdate({ _id: dispute._id, updatedAt: dispute.updatedAt }, {
    $set: changes, $push: { history: { kind, actor: req.user._id, text: req.body.text, ...(attachment ? { attachment } : {}) } },
  }, { returnDocument: 'after' });
  if (!updated) {
    if (attachment) await DisputeAttachment.deleteOne({ _id: attachment });
    return fail(res, 'DISPUTE_CHANGED', 'This dispute changed. Refresh and try again.');
  }
  if (kind === 'decision_made') {
    await Booking.updateOne({ _id: dispute.booking }, { $set: { status: req.body.decision, resolution: req.body.text.slice(0, 1000), resolvedAt: new Date(),
      ...(req.body.decision === 'cancelled' ? { cancellationReason: req.body.text.slice(0, 1000) } : {}) },
      $unset: { activeSlot: 1, ...(req.body.decision === 'completed' ? { cancellationReason: 1 } : {}) } });
  }
  const labels = { evidence: 'Evidence added', under_review: 'Dispute under review', awaiting_evidence: 'More information requested', decision_made: 'Dispute decision', review_request: 'Decision review requested' };
  await notifyParticipants(dispute, labels[kind], req.body.text, req.user._id);
  if (!admin) await notifyAdministrators(labels[kind], 'A participant updated a booking dispute. Open Disputes in the admin dashboard.');
  res.json({ data: { id: updated._id, status: updated.status } });
}

async function download(req, res) {
  const dispute = await Dispute.findOne({ _id: req.params.id, ...await participantFilter(req.user) }).lean();
  if (!dispute || !dispute.history.some((entry) => String(entry.attachment) === req.params.attachmentId)) return fail(res, 'NOT_FOUND', 'Attachment not found.', 404);
  const attachment = await DisputeAttachment.findOne({ _id: req.params.attachmentId, dispute: dispute._id }).select('+data');
  if (!attachment) return fail(res, 'NOT_FOUND', 'Attachment not found.', 404);
  res.attachment(attachment.name);
  res.type(attachment.contentType);
  res.send(Buffer.from(attachment.data));
}
module.exports = { list, report, contribute, download };
