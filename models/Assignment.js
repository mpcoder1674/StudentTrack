const mongoose = require('mongoose');

const fileSchema = new mongoose.Schema({
  storageName: { type: String, required: true },
  originalName: { type: String, required: true },
  mimeType: { type: String, required: true },
  size: { type: Number, required: true }
}, { timestamps: true });

const milestoneSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true },
  description: { type: String, default: '', trim: true },
  dueDate: { type: Date, default: null }
});

const assignmentSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 140 },
  description: { type: String, default: '', trim: true, maxlength: 4000 },
  kind: { type: String, enum: ['assignment', 'project'], default: 'assignment' },
  className: { type: String, required: true, trim: true },
  section: { type: String, required: true, trim: true, uppercase: true },
  subject: { type: String, required: true, trim: true },
  teacher: { type: mongoose.Schema.Types.ObjectId, ref: 'Teacher', required: true },
  deadline: { type: Date, required: true },
  maxMarks: { type: Number, min: 1, default: 100 },
  questionFile: { type: fileSchema, required: true },
  milestones: { type: [milestoneSchema], default: [] },
  published: { type: Boolean, default: true }
}, { timestamps: true });

assignmentSchema.index({ className: 1, section: 1, subject: 1, deadline: 1 });

module.exports = mongoose.model('Assignment', assignmentSchema);
