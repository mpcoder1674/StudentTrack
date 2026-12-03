const express = require('express');
const router = express.Router();
const Student = require('../models/Student');
const Attendance = require('../models/Attendance');
const Result = require('../models/Result');
const Submission = require('../models/Submission');
const Notification = require('../models/Notification');
const ClassConfig = require('../models/ClassConfig');
const Teacher = require('../models/Teacher');
const { requireAuth } = require('../utils/auth');
const { hashPassword, temporaryPassword } = require('../utils/passwords');
const { deleteStoredUpload } = require('../utils/uploads');

router.use(requireAuth(['admin', 'classTeacher']));

async function classTeacherCanAccess(req, className, section) {
  if (req.auth.role === 'admin') return true;
  if (!className || !section) return false;
  return Boolean(await ClassConfig.exists({
    className,
    sections: { $elemMatch: { name: String(section).toUpperCase(), classTeacher: req.auth.sub } }
  }));
}

function studentResponse(student) {
  const data = student.toObject ? student.toObject() : { ...student };
  delete data.passwordHash;
  delete data.passwordSalt;
  return data;
}

function normalizeStudentPayload(body) {
  return {
    studentId: String(body.studentId || '').trim().toUpperCase(),
    rollNumber: Number.parseInt(body.rollNumber, 10),
    name: String(body.name || '').trim(),
    email: String(body.email || '').trim().toLowerCase(),
    phone: String(body.phone || '').trim(),
    class: String(body.class || '').trim(),
    section: String(body.section || '').trim().toUpperCase(),
    fatherName: String(body.fatherName || '').trim(),
    motherName: String(body.motherName || '').trim(),
    parent1Phone: String(body.parent1Phone || '').trim(),
    parent2Phone: String(body.parent2Phone || '').trim(),
    age: body.age === '' || body.age === null || body.age === undefined ? null : Number(body.age),
    bloodGroup: String(body.bloodGroup || '').trim(),
    photoUrl: String(body.photoUrl || '').trim(),
    skills: [...new Set((Array.isArray(body.skills) ? body.skills : []).map(value => String(value).trim()).filter(Boolean).slice(0, 40))],
    certifications: [...new Set((Array.isArray(body.certifications) ? body.certifications : []).map(value => String(value).trim()).filter(Boolean).slice(0, 40))],
    active: body.active === undefined ? true : Boolean(body.active)
  };
}

async function validateStudentPayload(payload, currentStudentId = null) {
  if (!payload.studentId || !payload.name || !payload.email || !payload.class || !payload.section || !payload.fatherName || !payload.motherName || !payload.parent1Phone) {
    return 'Enter student details, both parent names, and Parent 1 phone number';
  }
  if (!Number.isInteger(payload.rollNumber) || payload.rollNumber <= 0) {
    return 'Roll number must be a positive number';
  }
  if (payload.age !== null && (!Number.isInteger(payload.age) || payload.age < 1 || payload.age > 120)) {
    return 'Age must be a whole number between 1 and 120';
  }
  if (payload.photoUrl && !/^https?:\/\//i.test(payload.photoUrl)) {
    return 'Student photo must use an http or https URL';
  }
  const studentEmailFilter = { email: payload.email };
  if (currentStudentId) studentEmailFilter._id = { $ne: currentStudentId };
  if (await Student.exists(studentEmailFilter)) {
    return 'Student email already exists';
  }
  if (await Teacher.exists({ email: payload.email })) {
    return 'This email is already used by a teacher account';
  }
  if (!ClassConfig.CLASS_NAMES.includes(payload.class)) {
    return 'Please select a valid class';
  }
  const config = await ClassConfig.findOne({ className: payload.class });
  const section = config?.sections?.find(item => item.name === payload.section);
  if (!section) return 'Please select a valid section';

  const filter = { class: payload.class, section: payload.section };
  if (currentStudentId) filter._id = { $ne: currentStudentId };
  const existingCount = await Student.countDocuments(filter);
  if (existingCount >= section.studentLimit) {
    return `${payload.class} ${payload.section} section limit is full (${section.studentLimit} students)`;
  }
  return null;
}

// GET all students
router.get('/', async (req, res) => {
  try {
    const filter = {};
    if (req.query.className) filter.class = req.query.className;
    if (req.query.section) filter.section = String(req.query.section).toUpperCase();
    if (req.auth.role === 'classTeacher' && !(await classTeacherCanAccess(req, filter.class, filter.section))) {
      return res.status(403).json({ success: false, message: 'Select your assigned class and section' });
    }

    const students = await Student.find(filter).sort({ class: 1, section: 1, rollNumber: 1, name: 1 });
    res.json({ success: true, data: students });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// GET single student
router.get('/:id', async (req, res) => {
  try {
    const student = await Student.findById(req.params.id);
    if (!student) return res.status(404).json({ success: false, message: 'Student not found' });
    if (!(await classTeacherCanAccess(req, student.class, student.section))) return res.status(403).json({ success: false, message: 'This student is outside your assigned section' });
    res.json({ success: true, data: studentResponse(student) });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST create student
router.post('/', async (req, res) => {
  try {
    const payload = normalizeStudentPayload(req.body);
    const canCreate = req.auth.role === 'admin' || await classTeacherCanAccess(req, payload.class, payload.section);
    if (!canCreate) return res.status(403).json({ success: false, message: 'You can only add students to your assigned section' });
    const validationMessage = await validateStudentPayload(payload);
    if (validationMessage) {
      return res.status(400).json({ success: false, message: validationMessage });
    }

    const suppliedPassword = String(req.body.loginPassword || '').trim();
    if (suppliedPassword && suppliedPassword.length < 8) return res.status(400).json({ success: false, message: 'Student login password must be at least 8 characters' });
    const loginPassword = suppliedPassword || temporaryPassword();
    const hashed = await hashPassword(loginPassword);
    const student = new Student({ ...payload, ...hashed });
    await student.save();
    res.status(201).json({ success: true, data: studentResponse(student), loginPassword, message: 'Student added successfully' });
  } catch (err) {
    if (err.code === 11000) {
      const field = Object.keys(err.keyValue)[0];
      return res.status(400).json({ success: false, message: `${field} already exists` });
    }
    res.status(400).json({ success: false, message: err.message });
  }
});

// PUT update student
router.put('/:id', async (req, res) => {
  try {
    const current = await Student.findById(req.params.id).select('+passwordHash +passwordSalt');
    if (!current) return res.status(404).json({ success: false, message: 'Student not found' });
    if (!(await classTeacherCanAccess(req, current.class, current.section))) return res.status(403).json({ success: false, message: 'This student is outside your assigned section' });
    const payload = normalizeStudentPayload(req.body);
    if (req.body.active === undefined) payload.active = current.active;
    if (!(await classTeacherCanAccess(req, payload.class, payload.section))) return res.status(403).json({ success: false, message: 'You cannot move a student outside your assigned section' });
    const validationMessage = await validateStudentPayload(payload, req.params.id);
    if (validationMessage) {
      return res.status(400).json({ success: false, message: validationMessage });
    }

    Object.assign(current, payload);
    let loginPassword = null;
    if (req.body.loginPassword) {
      loginPassword = String(req.body.loginPassword).trim();
      if (loginPassword.length < 8) return res.status(400).json({ success: false, message: 'Student login password must be at least 8 characters' });
      Object.assign(current, await hashPassword(loginPassword));
    } else if (!current.passwordHash || !current.passwordSalt) {
      loginPassword = temporaryPassword();
      Object.assign(current, await hashPassword(loginPassword));
    }
    await current.save();
    res.json({ success: true, data: studentResponse(current), loginPassword, message: 'Student updated successfully' });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// DELETE student
router.delete('/:id', async (req, res) => {
  try {
    const existing = await Student.findById(req.params.id);
    if (!existing) return res.status(404).json({ success: false, message: 'Student not found' });
    if (!(await classTeacherCanAccess(req, existing.class, existing.section))) return res.status(403).json({ success: false, message: 'This student is outside your assigned section' });
    const student = await Student.findByIdAndDelete(req.params.id);
    if (!student) return res.status(404).json({ success: false, message: 'Student not found' });
    // Also delete their attendance records
    await Attendance.deleteMany({ student: req.params.id });
    await Result.updateMany({ 'scores.student': req.params.id }, { $pull: { scores: { student: req.params.id } } });
    const submissions = await Submission.find({ student: req.params.id }).select('files').lean();
    await Promise.all(submissions.flatMap(submission => (submission.files || []).map(file => deleteStoredUpload(file.storageName))));
    await Submission.deleteMany({ student: req.params.id });
    await Notification.deleteMany({ student: req.params.id });
    res.json({ success: true, message: 'Student, attendance, result, submission and notification records deleted' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// GET student attendance summary
router.get('/:id/summary', async (req, res) => {
  try {
    const student = await Student.findById(req.params.id).select('class section');
    if (!student || !(await classTeacherCanAccess(req, student.class, student.section))) return res.status(403).json({ success: false, message: 'This student is outside your assigned section' });
    const records = await Attendance.find({ student: req.params.id });
    const total = records.length;
    const present = records.filter(r => r.status === 'present').length;
    const absent = records.filter(r => r.status === 'absent').length;
    const late = records.filter(r => r.status === 'late').length;
    const percentage = total > 0 ? ((present + late) / total * 100).toFixed(1) : 0;
    res.json({ success: true, data: { total, present, absent, late, percentage } });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;
