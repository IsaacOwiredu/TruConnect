const mongoose = require('mongoose');

const favoriteSchema = new mongoose.Schema({
  customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  worker: { type: mongoose.Schema.Types.ObjectId, ref: 'Worker', required: true },
}, { timestamps: true, strict: 'throw' });

favoriteSchema.index({ customer: 1, worker: 1 }, { unique: true });
favoriteSchema.index({ customer: 1, createdAt: -1 });

module.exports = mongoose.model('Favorite', favoriteSchema);
