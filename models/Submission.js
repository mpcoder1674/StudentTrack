const mongoose = require('mongoose');

const fileSchema = new mongoose.Schema({
  storageName: { type: String, required: true },
  originalName: { type: String, required: true },
  mimeType: { type: String, required: true },
  size: { type: Number, required: true }
}, { timestamps: true });

const submissionSchema = new mongoose.Schema({
  assignment: { type: mongoose.Schema.Types.ObjectId, ref: 'Assignment', required: true },
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true },
  files: { type: [fileSchema], default: [] },
  submittedAt: { type: Date, default: Date.now },
  status: { type: String, enum: ['submitted', 'late', 'evaluated'], default: 'submitted' },
  progress: { type: Number, min: 0, max: 100, default: 0 },
  progressNote: { type: String, default: '', maxlength: 2000 },
  marks: { type: Number, min: 0, default: null },
  feedback: { type: String, default: '', maxlength: 2000 },
  evaluatedAt: { type: Date, default: null }
}, { timestamps: true });

submissionSchema.index({ assignment: 1, student: 1 }, { unique: true });

module.exports = mongoose.model('Submission', submissionSchema);
