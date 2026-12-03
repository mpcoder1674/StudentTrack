const mongoose = require('mongoose');

const CLASS_NAMES = [
  '1st Standard',
  '2nd Standard',
  '3rd Standard',
  '4th Standard',
  '5th Standard',
  '6th Standard',
  '7th Standard',
  '8th Standard',
  '9th Standard',
  '10th Standard',
  '1st PUC',
  '2nd PUC'
];

const DAY_KEYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

function defaultSubjectsFor(className) {
  if (className.includes('PUC')) {
    return [
      'English',
      'Kannada',
      'Physics',
      'Chemistry',
      'Mathematics',
      'Biology',
      'Computer Science',
      'Economics',
      'Business Studies',
      'Accountancy'
    ];
  }

  const classNumber = Number.parseInt(className, 10);
  if (classNumber <= 5) {
    return [
      'English',
      'Kannada',
      'Hindi',
      'Mathematics',
      'Environmental Studies',
      'Computer Basics',
      'General Knowledge',
      'Art'
    ];
  }

  return [
    'English',
    'Kannada',
    'Hindi',
    'Mathematics',
    'Science',
    'Social Science',
    'Computer Science',
    'Physical Education'
  ];
}

function buildDefaultTimetable(subjects) {
  const periodTimes = [
    ['09:00', '09:45'],
    ['09:45', '10:30'],
    ['10:45', '11:30'],
    ['11:30', '12:15'],
    ['13:00', '13:45'],
    ['13:45', '14:30']
  ];
  const timetable = {};
  DAY_KEYS.forEach((day, dayIndex) => {
    const periods = day === 'sunday' ? 0 : day === 'saturday' ? 4 : 6;
    timetable[day] = Array.from({ length: periods }, (_, index) => ({
      period: index + 1,
      startTime: periodTimes[index][0],
      endTime: periodTimes[index][1],
      subject: subjects[(dayIndex + index) % subjects.length]
    }));
  });
  return timetable;
}

function normalizeSubjectCode(subject) {
  return String(subject || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4)
    .padEnd(4, 'X');
}

function buildSubjectCodes(subjects) {
  const used = new Set();
  const codes = {};
  subjects.forEach(subject => {
    let base = normalizeSubjectCode(subject);
    let candidate = base;
    let counter = 1;
    while (used.has(candidate)) {
      candidate = `${base.slice(0, 3)}${counter}`;
      counter += 1;
    }
    used.add(candidate);
    codes[subject] = candidate;
  });
  return codes;
}

function buildDefaultSections() {
  return ['A', 'B', 'C'].map(name => ({
    name,
    studentLimit: 40,
    classTeacher: null
  }));
}

const timetableSlotSchema = new mongoose.Schema({
  period: {
    type: Number,
    required: true,
    min: 1
  },
  startTime: {
    type: String,
    required: true,
    trim: true
  },
  endTime: {
    type: String,
    required: true,
    trim: true
  },
  subject: {
    type: String,
    required: true,
    trim: true
  }
}, { _id: false });

const sectionSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true,
    uppercase: true
  },
  studentLimit: {
    type: Number,
    required: true,
    min: 1,
    default: 40
  },
  classTeacher: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Teacher',
    default: null
  }
}, { _id: false });

const subjectAssignmentSchema = new mongoose.Schema({
  section: {
    type: String,
    required: true,
    trim: true,
    uppercase: true
  },
  subject: {
    type: String,
    required: true,
    trim: true
  },
  teacher: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Teacher',
    required: true
  }
}, { _id: false });

const timetableSchema = {};
DAY_KEYS.forEach(day => {
  timetableSchema[day] = {
    type: [timetableSlotSchema],
    default: []
  };
});

const classConfigSchema = new mongoose.Schema({
  className: {
    type: String,
    required: true,
    unique: true,
    enum: CLASS_NAMES
  },
  subjects: {
    type: [String],
    default: []
  },
  subjectCodes: {
    type: Map,
    of: String,
    default: {}
  },
  sections: {
    type: [sectionSchema],
    default: buildDefaultSections
  },
  subjectAssignments: {
    type: [subjectAssignmentSchema],
    default: []
  },
  timetable: {
    type: timetableSchema,
    default: {}
  }
}, { timestamps: true });

classConfigSchema.statics.normalizeSubjects = function normalizeSubjects(subjects) {
  return [...new Set((subjects || [])
    .map(subject => String(subject || '').trim())
    .filter(Boolean))];
};

classConfigSchema.statics.ensureDefaults = async function ensureDefaults() {
  for (const className of CLASS_NAMES) {
    const existing = await this.findOne({ className });
    if (existing) {
      let changed = false;
      if (!existing.sections?.length) {
        existing.sections = buildDefaultSections();
        changed = true;
      }
      if (!existing.subjectCodes || existing.subjectCodes.size === 0) {
        existing.subjectCodes = buildSubjectCodes(existing.subjects);
        changed = true;
      }
      if (changed) await existing.save();
      continue;
    }

    const subjects = defaultSubjectsFor(className);
    await this.create({
      className,
      subjects,
      subjectCodes: buildSubjectCodes(subjects),
      sections: buildDefaultSections(),
      timetable: buildDefaultTimetable(subjects)
    });
  }
};

classConfigSchema.statics.normalizeSections = function normalizeSections(sections) {
  return [...new Map((sections || [])
    .map(section => ({
      name: String(section.name || '').trim().toUpperCase(),
      studentLimit: Number.parseInt(section.studentLimit, 10),
      classTeacher: section.classTeacher || null
    }))
    .filter(section => section.name && Number.isInteger(section.studentLimit) && section.studentLimit > 0)
    .map(section => [section.name, section])).values()];
};

classConfigSchema.statics.normalizeAssignments = function normalizeAssignments(assignments, sections, subjects) {
  const allowedSections = new Set(sections.map(section => section.name));
  const allowedSubjects = new Set(subjects);
  return (assignments || [])
    .map(item => ({
      section: String(item.section || '').trim().toUpperCase(),
      subject: String(item.subject || '').trim(),
      teacher: item.teacher
    }))
    .filter(item => item.teacher && allowedSections.has(item.section) && allowedSubjects.has(item.subject));
};

classConfigSchema.statics.normalizeTimetable = function normalizeTimetable(timetable, subjects) {
  const allowedSubjects = new Set(subjects);
  const fallbackSubject = subjects[0] || 'General';
  const normalized = {};

  DAY_KEYS.forEach(day => {
    normalized[day] = (timetable?.[day] || [])
      .map((slot, index) => ({
        period: Number.parseInt(slot.period, 10) || index + 1,
        startTime: String(slot.startTime || '').trim() || '09:00',
        endTime: String(slot.endTime || '').trim() || '09:45',
        subject: allowedSubjects.has(String(slot.subject || '').trim())
          ? String(slot.subject || '').trim()
          : fallbackSubject
      }))
      .filter(slot => slot.subject)
      .sort((a, b) => a.period - b.period);
  });

  return normalized;
};

const ClassConfig = mongoose.model('ClassConfig', classConfigSchema);
ClassConfig.CLASS_NAMES = CLASS_NAMES;
ClassConfig.DAY_KEYS = DAY_KEYS;
ClassConfig.defaultSubjectsFor = defaultSubjectsFor;
ClassConfig.buildDefaultTimetable = buildDefaultTimetable;
ClassConfig.buildSubjectCodes = buildSubjectCodes;
ClassConfig.buildDefaultSections = buildDefaultSections;

module.exports = ClassConfig;
