const express = require('express');
const router = express.Router();
const Attendance = require('../models/Attendance');
const Student = require('../models/Student');
const ClassConfig = require('../models/ClassConfig');
const Teacher = require('../models/Teacher');
const { requireAuth } = require('../utils/auth');
const { refreshAttendanceNotifications } = require('../utils/attendanceNotifications');

router.use(requireAuth(['admin', 'teacher', 'classTeacher']));

function localDateString(date = new Date()) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function isToday(date) {
  return String(date || '') === localDateString();
}

async function studentIdsForClass(className, section) {
  if (!className) return null;
  const filter = { class: className };
  if (section) filter.section = String(section).toUpperCase();
  return Student.find(filter).distinct('_id');
}

async function getClassConfig(className) {
  if (!ClassConfig.CLASS_NAMES.includes(className)) return 'Please select a valid class';
  const config = await ClassConfig.findOne({ className });
  return config || 'Class settings not found';
}

async function validateClassSubjectSection(className, section, subject) {
  const config = await getClassConfig(className);
  if (typeof config === 'string') return config;
  const normalizedSection = String(section || '').toUpperCase();
  if (!config.sections.some(item => item.name === normalizedSection)) return 'Please select a valid section';
  if (!config.subjects.includes(subject)) return 'Selected subject is not configured for this class';
  return null;
}

async function verifyTeacherAccess({ className, section, subject, subjectCode, password }) {
  const config = await getClassConfig(className);
  if (typeof config === 'string') return { error: config };

  const expectedCode = config.subjectCodes?.get(subject);
  if (!expectedCode || expectedCode.toUpperCase() !== String(subjectCode || '').trim().toUpperCase()) {
    return { error: 'Invalid subject code' };
  }

  const teacher = await Teacher.findOne({
    attendancePassword: String(password || '').trim(),
    active: true
  });
  if (!teacher) return { error: 'Invalid teacher password' };

  if (teacher.assignedClass && teacher.assignedClass !== className) {
    return { error: `This teacher is restricted to ${teacher.assignedClass}` };
  }

  const assigned = config.subjectAssignments.some(item =>
    item.section === String(section || '').toUpperCase()
    && item.subject === subject
    && item.teacher.toString() === teacher._id.toString()
  );

  if (!assigned) {
    return { error: 'This teacher is not assigned to this section and subject' };
  }

  return { teacher, config };
}

// GET all attendance records (with filters)
router.get('/', async (req, res) => {
  try {
    const filter = {};
    if (req.query.date) filter.date = req.query.date;
    if (req.query.subject) filter.subject = req.query.subject;
    if (req.query.status) filter.status = req.query.status;
    if (req.query.section) filter.section = String(req.query.section).toUpperCase();
    if (req.query.className) {
      filter.student = { $in: await studentIdsForClass(req.query.className, req.query.section) };
    }

    const records = await Attendance.find(filter)
      .populate('student', 'name studentId class section rollNumber')
      .populate('teacher', 'name email')
      .sort({ date: -1, createdAt: -1 });

    res.json({ success: true, data: records });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// GET attendance by date and subject (for marking)
router.get('/session', async (req, res) => {
  try {
    const { date, subject, className, section, subjectCode, password } = req.query;
    if (!date || !subject || !className || !section) {
      return res.status(400).json({ success: false, message: 'Date, class, section and subject are required' });
    }

    const validationMessage = await validateClassSubjectSection(className, section, subject);
    if (validationMessage) {
      return res.status(400).json({ success: false, message: validationMessage });
    }

    const verified = await verifyTeacherAccess({ className, section, subject, subjectCode, password });
    if (verified.error) {
      return res.status(403).json({ success: false, message: verified.error });
    }

    const students = await Student.find({ class: className, section: String(section).toUpperCase() }).sort({ rollNumber: 1, name: 1 });
    const studentIds = students.map(student => student._id);
    const records = await Attendance.find({ date, subject, student: { $in: studentIds } });

    const sessionData = students.map(s => {
      const record = records.find(r => r.student.toString() === s._id.toString());
      return {
        student: s,
        status: record ? record.status : null,
        attendanceId: record ? record._id : null,
        notes: record ? record.notes : ''
      };
    });

    res.json({
      success: true,
      data: sessionData,
      readOnly: !isToday(date),
      teacher: { _id: verified.teacher._id, name: verified.teacher.name, email: verified.teacher.email }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// GET attendance for a specific student
router.get('/student/:studentId', async (req, res) => {
  try {
    const records = await Attendance.find({ student: req.params.studentId })
      .sort({ date: -1 });
    res.json({ success: true, data: records });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST mark attendance (single)
router.post('/', async (req, res) => {
  try {
    return res.status(403).json({
      success: false,
      message: 'Use verified bulk attendance with subject code and teacher password'
    });
    const attendance = new Attendance(req.body);
    await attendance.save();
    const populated = await attendance.populate('student', 'name studentId class');
    res.status(201).json({ success: true, data: populated, message: 'Attendance marked' });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(400).json({ success: false, message: 'Attendance already marked for this student/date/subject' });
    }
    res.status(400).json({ success: false, message: err.message });
  }
});

// POST bulk mark attendance
router.post('/bulk', async (req, res) => {
  try {
    const { records, className, section, subject, subjectCode, password } = req.body; // array of { student, date, subject, status, notes }
    if (!Array.isArray(records) || records.length === 0) {
      return res.status(400).json({ success: false, message: 'No attendance records provided' });
    }

    if (records.some(record => !isToday(record.date))) {
      return res.status(403).json({ success: false, message: 'Only current date attendance can be changed' });
    }

    if (className && section && subject) {
      const validationMessage = await validateClassSubjectSection(className, section, subject);
      if (validationMessage) {
        return res.status(400).json({ success: false, message: validationMessage });
      }
    }

    const verified = await verifyTeacherAccess({ className, section, subject, subjectCode, password });
    if (verified.error) {
      return res.status(403).json({ success: false, message: verified.error });
    }

    const allowedStudentIds = className
      ? new Set((await studentIdsForClass(className, section)).map(id => id.toString()))
      : null;
    const results = { saved: 0, errors: [] };

    for (const record of records) {
      try {
        if (allowedStudentIds && !allowedStudentIds.has(String(record.student))) {
          results.errors.push({ student: record.student, error: 'Student does not belong to selected class' });
          continue;
        }

        await Attendance.findOneAndUpdate(
          { student: record.student, date: record.date, subject: record.subject },
          {
            ...record,
            className,
            section: String(section).toUpperCase(),
            subject,
            teacher: verified.teacher._id,
            markedBy: verified.teacher.name
          },
          { upsert: true, new: true, runValidators: true }
        );
        results.saved++;
      } catch (e) {
        results.errors.push({ student: record.student, error: e.message });
      }
    }

    if (results.saved) await refreshAttendanceNotifications(records.map(record => record.student), subject);

    res.json({ success: true, data: results, message: `Attendance saved: ${results.saved} records` });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.get('/class-teacher-view', async (req, res) => {
  try {
    const { className, section, password, date, subject } = req.query;
    if (!className || !section || !password) {
      return res.status(400).json({ success: false, message: 'Class, section and teacher password are required' });
    }

    const config = await ClassConfig.findOne({ className });
    if (!config) return res.status(404).json({ success: false, message: 'Class not found' });
    const sectionConfig = config.sections.find(item => item.name === String(section).toUpperCase());
    if (!sectionConfig?.classTeacher) {
      return res.status(403).json({ success: false, message: 'No class teacher assigned for this section' });
    }

    const teacher = await Teacher.findOne({
      _id: sectionConfig.classTeacher,
      attendancePassword: String(password).trim(),
      active: true
    });
    if (!teacher) {
      return res.status(403).json({ success: false, message: 'Invalid class teacher password' });
    }

    const filter = { className, section: String(section).toUpperCase() };
    if (date) filter.date = date;
    if (subject) filter.subject = subject;

    const records = await Attendance.find(filter)
      .populate('student', 'name studentId class section rollNumber')
      .populate('teacher', 'name email')
      .sort({ date: -1, subject: 1, 'student.rollNumber': 1 });

    res.json({
      success: true,
      data: records,
      teacher: { _id: teacher._id, name: teacher.name, email: teacher.email },
      message: 'Class teacher view loaded'
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// PUT update attendance record
router.put('/:id', async (req, res) => {
  try {
    const existing = await Attendance.findById(req.params.id);
    if (!existing) return res.status(404).json({ success: false, message: 'Record not found' });
    if (!isToday(existing.date)) {
      return res.status(403).json({ success: false, message: 'Only current date attendance can be changed' });
    }
    if (req.body.date && !isToday(req.body.date)) {
      return res.status(403).json({ success: false, message: 'Only current date attendance can be changed' });
    }

    const record = await Attendance.findByIdAndUpdate(req.params.id, req.body, { new: true, runValidators: true })
      .populate('student', 'name studentId');
    res.json({ success: true, data: record, message: 'Attendance updated' });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// DELETE attendance record
router.delete('/:id', async (req, res) => {
  try {
    const record = await Attendance.findById(req.params.id);
    if (!record) return res.status(404).json({ success: false, message: 'Record not found' });
    if (!isToday(record.date)) {
      return res.status(403).json({ success: false, message: 'Only current date attendance can be changed' });
    }
    await Attendance.findByIdAndDelete(req.params.id);
    res.json({ success: true, message: 'Record deleted' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// GET overall stats
router.get('/stats/overview', async (req, res) => {
  try {
    const className = req.query.className;
    const studentFilter = className ? { class: className } : {};
    if (req.query.section) studentFilter.section = String(req.query.section).toUpperCase();
    const studentIds = className ? await studentIdsForClass(className, req.query.section) : null;
    const attendanceFilter = studentIds ? { student: { $in: studentIds } } : {};

    const total = await Attendance.countDocuments(attendanceFilter);
    const present = await Attendance.countDocuments({ ...attendanceFilter, status: 'present' });
    const absent = await Attendance.countDocuments({ ...attendanceFilter, status: 'absent' });
    const late = await Attendance.countDocuments({ ...attendanceFilter, status: 'late' });
    const studentCount = await Student.countDocuments(studentFilter);

    // Recent 7 days trend
    const trend = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const dateStr = localDateString(d);
      const dayPresent = await Attendance.countDocuments({ ...attendanceFilter, date: dateStr, status: { $in: ['present', 'late'] } });
      const dayTotal = await Attendance.countDocuments({ ...attendanceFilter, date: dateStr });
      trend.push({ date: dateStr, present: dayPresent, total: dayTotal });
    }

    res.json({ success: true, data: { total, present, absent, late, studentCount, trend } });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;
