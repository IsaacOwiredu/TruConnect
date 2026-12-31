const mongoose = require('mongoose');

const reviewSchema = new mongoose.Schema({
  booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', default: null },
  customer: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  worker: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Worker',
    required: true,
  },
  rating: { type: Number, required: true, min: 1, max: 5 },
  scores: {
    type: new mongoose.Schema({
      quality: { type: Number, required: true, min: 1, max: 5 },
      punctuality: { type: Number, required: true, min: 1, max: 5 },
      communication: { type: Number, required: true, min: 1, max: 5 },
      professionalism: { type: Number, required: true, min: 1, max: 5 },
    }, { _id: false, strict: 'throw' }),
    default: undefined,
  },
  workerReply: { type: String, trim: true, maxlength: 2000, default: '' },
  repliedAt: { type: Date, default: null },
  body: { type: String, required: true, trim: true, minlength: 5, maxlength: 2000 },
  moderationStatus: {
    type: String,
    enum: ['pending', 'approved', 'rejected', 'hidden'],
    default: 'pending',
    required: true,
  },
  moderatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  moderatedAt: { type: Date, default: null },
}, { timestamps: true, strict: 'throw' });

reviewSchema.index({ worker: 1, moderationStatus: 1, createdAt: -1 });
reviewSchema.index({ customer: 1, createdAt: -1 });
reviewSchema.index({ customer: 1, worker: 1 }, { unique: true });

module.exports = mongoose.model('Review', reviewSchema);
