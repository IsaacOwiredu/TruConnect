const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  dispute: { type: mongoose.Schema.Types.ObjectId, ref: 'Dispute', required: true, index: true },
  name: { type: String, required: true, maxlength: 180 },
  contentType: { type: String, required: true },
  data: { type: Buffer, required: true, select: false },
}, { timestamps: true });
module.exports = mongoose.model('DisputeAttachment', schema);
