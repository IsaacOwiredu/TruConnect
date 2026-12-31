const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  subject: { type: String, required: true },
  message: { type: String, required: true },
  nextAttemptAt: { type: Date, default: Date.now, index: true },
  attempts: { type: Number, default: 0 },
  leaseUntil: { type: Date, default: null },
  sentAt: { type: Date, default: null },
  readAt: { type: Date, default: null },
}, { timestamps: true, strict: 'throw' });

module.exports = mongoose.model('EmailNotification', schema);
