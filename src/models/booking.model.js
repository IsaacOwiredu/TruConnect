const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  worker: { type: mongoose.Schema.Types.ObjectId, ref: 'Worker', required: true, index: true },
  details: { type: String, required: true, trim: true, minlength: 10, maxlength: 2000 },
  location: { type: String, required: true, trim: true, maxlength: 250 },
  preferredDate: { type: String, required: true },
  slotHour: { type: Number, min: 0, max: 23 },
  activeSlot: { type: String },
  reminderSent: { type: Boolean, default: false },
  status: { type: String, enum: ['pending', 'accepted', 'declined', 'completed', 'cancelled'], default: 'pending', index: true },
}, { timestamps: true, strict: 'throw' });

schema.index({ activeSlot: 1 }, { unique: true, sparse: true });

module.exports = mongoose.model('Booking', schema);
