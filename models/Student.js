const mongoose = require('mongoose');

const studentSchema = new mongoose.Schema({
  studentId: {
    type: String,
    required: true,
    unique: true,
    trim: true
  },
  name: {
    type: String,
    required: true,
    trim: true
  },
  email: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    trim: true
  },
  phone: { type: String, default: '', trim: true },
  class: {
    type: String,
    required: true,
    trim: true
  },
  section: {
    type: String,
    required: true,
    trim: true,
    uppercase: true,
    default: 'A'
  },
  rollNumber: {
    type: Number,
    required: true
  },
  fatherName: {
    type: String,
    default: '',
    trim: true
  },
  motherName: {
    type: String,
    default: '',
    trim: true
  },
  parent1Phone: {
    type: String,
    required: true,
    trim: true
  },
  parent2Phone: {
    type: String,
    default: '',
    trim: true
  },
  age: {
    type: Number,
    min: 1,
    max: 120,
    default: null
  },
  bloodGroup: {
    type: String,
    default: '',
    trim: true
  },
  photoUrl: {
    type: String,
    default: '',
    trim: true
  },
  skills: { type: [String], default: [] },
  certifications: { type: [String], default: [] },
  passwordHash: { type: String, select: false },
  passwordSalt: { type: String, select: false },
  active: { type: Boolean, default: true }
}, { timestamps: true });

module.exports = mongoose.model('Student', studentSchema);
