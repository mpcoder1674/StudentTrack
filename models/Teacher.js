const mongoose = require('mongoose');

function code(prefix = 'T') {
  return `${prefix}${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
}

function subjectPrefix(subject = 'subj') {
  return String(subject || 'subj')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 4)
    .padEnd(4, 'x');
}

function classPrefix(className = '') {
  if (String(className).toLowerCase().includes('puc')) return 'pu';
  const classNumber = String(className).match(/\d+/)?.[0];
  return classNumber || 'cl';
}

function randomDigits() {
  return String(Math.floor(1000 + Math.random() * 9000));
}

const teacherSchema = new mongoose.Schema({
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
  phone: {
    type: String,
    default: '',
    trim: true
  },
  assignedClass: {
    type: String,
    default: '',
    trim: true
  },
  primarySubject: {
    type: String,
    default: '',
    trim: true
  },
  loginPassword: {
    type: String,
    required: true,
    trim: true
  },
  attendancePassword: {
    type: String,
    required: true,
    unique: true,
    trim: true
  },
  active: {
    type: Boolean,
    default: true
  }
}, { timestamps: true });

teacherSchema.statics.generateLoginPassword = function generateLoginPassword(className, subject, digits = randomDigits()) {
  if (className && subject) return `${classPrefix(className)}${subjectPrefix(subject)}${digits}`;
  return code('LOGIN');
};

teacherSchema.statics.generateAttendancePassword = function generateAttendancePassword(subject, digits = randomDigits()) {
  if (subject) return `${subjectPrefix(subject)}${digits}`;
  return code('ATT');
};

teacherSchema.statics.passwordParts = function passwordParts(className, subject) {
  const digits = randomDigits();
  return {
    loginPassword: this.generateLoginPassword(className, subject, digits),
    attendancePassword: this.generateAttendancePassword(subject, digits)
  };
};

teacherSchema.statics.classPrefix = classPrefix;
teacherSchema.statics.subjectPrefix = subjectPrefix;

module.exports = mongoose.model('Teacher', teacherSchema);
