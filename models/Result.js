const mongoose = require('mongoose');

const scoreSchema = new mongoose.Schema({
  student: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Student',
    required: true
  },
  marks: {
    type: Number,
    min: 0,
    default: null
  }
}, { _id: false });

const resultSchema = new mongoose.Schema({
  className: { type: String, required: true, trim: true },
  section: { type: String, required: true, trim: true, uppercase: true },
  subject: { type: String, required: true, trim: true },
  assessment: {
    type: String,
    required: true,
    enum: ['IA-1', 'IA-2', 'IA-3', 'IA-4', 'Preparatory', 'Mid-Semester Exam', 'Final Exam', 'Laboratory']
  },
  maxMarks: { type: Number, required: true, min: 1 },
  scores: { type: [scoreSchema], default: [] },
  teacher: { type: mongoose.Schema.Types.ObjectId, ref: 'Teacher', required: true },
  status: { type: String, enum: ['draft', 'finalized'], default: 'draft' },
  finalizedAt: { type: Date, default: null }
}, { timestamps: true });

resultSchema.index({ className: 1, section: 1, subject: 1, assessment: 1, teacher: 1 }, { unique: true });

module.exports = mongoose.model('Result', resultSchema);
