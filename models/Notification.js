const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema({
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true },
  key: { type: String, required: true },
  type: { type: String, enum: ['low-attendance', 'assignment', 'result'], required: true },
  subject: { type: String, default: '' },
  percentage: { type: Number, min: 0, max: 100, default: null },
  message: { type: String, required: true },
  readAt: { type: Date, default: null },
  resolvedAt: { type: Date, default: null }
}, { timestamps: true });

notificationSchema.index({ student: 1, key: 1 }, { unique: true });

module.exports = mongoose.model('Notification', notificationSchema);
