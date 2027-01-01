const mongoose = require('mongoose');
const ref = (name) => ({ type: mongoose.Schema.Types.ObjectId, ref: name, required: true });
const event = new mongoose.Schema({
  kind: { type: String, required: true }, actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  text: { type: String, maxlength: 2000, required: true },
  attachment: { type: mongoose.Schema.Types.ObjectId, ref: 'DisputeAttachment' },
  createdAt: { type: Date, default: Date.now },
}, { _id: false });
const schema = new mongoose.Schema({
  booking: { ...ref('Booking'), unique: true }, customer: ref('User'), workerUser: ref('User'),
  reason: { type: String, required: true, maxlength: 2000 },
  status: { type: String, enum: ['reported', 'under_review', 'awaiting_evidence', 'decision_made', 'review_requested'], default: 'reported', index: true },
  reviewUsed: { type: Boolean, default: false }, decision: { type: String, enum: ['completed', 'cancelled'] },
  history: [event],
}, { timestamps: true });
module.exports = mongoose.model('Dispute', schema);
