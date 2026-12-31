const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', required: true, index: true },
  sender: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  body: { type: String, required: true, trim: true, maxlength: 2000 },
  readAt: { type: Date, default: null },
  deliveredAt: { type: Date, default: null },
}, { timestamps: true, strict: 'throw' });
schema.index({ booking: 1, createdAt: -1 });
module.exports = mongoose.model('Message', schema);
