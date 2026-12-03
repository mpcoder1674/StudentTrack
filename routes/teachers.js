const express = require('express');
const router = express.Router();
const Teacher = require('../models/Teacher');
const ClassConfig = require('../models/ClassConfig');
const Student = require('../models/Student');
const MAX_TEACHERS_PER_CLASS_SUBJECT = 3;

function publicTeacher(teacher) {
  return {
    _id: teacher._id,
    name: teacher.name,
    email: teacher.email,
    phone: teacher.phone,
    assignedClass: teacher.assignedClass || '',
    primarySubject: teacher.primarySubject || '',
    loginPassword: teacher.loginPassword,
    attendancePassword: teacher.attendancePassword,
    active: teacher.active,
    createdAt: teacher.createdAt,
    updatedAt: teacher.updatedAt
  };
}

function normalizeTeacher(body) {
  const generated = Teacher.passwordParts(body.assignedClass, body.primarySubject);
  return {
    name: String(body.name || '').trim(),
    email: String(body.email || '').trim().toLowerCase(),
    phone: String(body.phone || '').trim(),
    assignedClass: String(body.assignedClass || '').trim(),
    primarySubject: String(body.primarySubject || '').trim(),
    loginPassword: String(body.loginPassword || generated.loginPassword).trim(),
    attendancePassword: String(body.attendancePassword || generated.attendancePassword).trim(),
    active: body.active !== false
  };
}

async function teacherUsedOutsideClass(teacherId, className) {
  const configs = await ClassConfig.find({
    $or: [
      { 'subjectAssignments.teacher': teacherId },
      { 'sections.classTeacher': teacherId }
    ]
  }).select('className sections subjectAssignments');

  return configs.some(config => config.className !== className);
}

async function validateTeacherPayload(payload, currentTeacherId = null) {
  if (!payload.name || !payload.email) {
    return 'Teacher name and email are required';
  }

  if (!payload.assignedClass || !ClassConfig.CLASS_NAMES.includes(payload.assignedClass)) {
    return 'Please select the class this teacher is allowed to teach';
  }

  const classConfig = await ClassConfig.findOne({ className: payload.assignedClass }).select('subjects');
  if (!payload.primarySubject || !Array.isArray(classConfig?.subjects) || !classConfig.subjects.includes(payload.primarySubject)) {
    return 'Please select a subject configured for this class';
  }

  const currentTeacher = currentTeacherId
    ? await Teacher.findById(currentTeacherId).select('assignedClass primarySubject')
    : null;
  if (currentTeacherId && !currentTeacher) return 'Teacher not found';

  const keepsCurrentClassSubject = currentTeacher
    && currentTeacher.assignedClass === payload.assignedClass
    && currentTeacher.primarySubject === payload.primarySubject;
  if (!keepsCurrentClassSubject) {
    const existingCount = await Teacher.countDocuments({
      assignedClass: payload.assignedClass,
      primarySubject: payload.primarySubject
    });
    if (existingCount >= MAX_TEACHERS_PER_CLASS_SUBJECT) {
      return `A maximum of ${MAX_TEACHERS_PER_CLASS_SUBJECT} teachers can be registered for ${payload.primarySubject} in ${payload.assignedClass}`;
    }
  }

  // Email check
  const emailOwner = await Teacher.findOne({
    email: payload.email
  }).select('_id');

  if (
    emailOwner &&
    (!currentTeacherId || emailOwner._id.toString() !== currentTeacherId.toString())
  ) {
    return 'Teacher email already exists';
  }

  // Attendance password check
  const passwordOwner = await Teacher.findOne({
    attendancePassword: payload.attendancePassword
  }).select('_id');

  if (
    passwordOwner &&
    (!currentTeacherId || passwordOwner._id.toString() !== currentTeacherId.toString())
  ) {
    return 'Teacher attendance password already exists. Please use a different password.';
  }

  if (await Student.exists({ email: payload.email })) {
    return 'This email is already used by a student account';
  }

  if (
    currentTeacherId &&
    await teacherUsedOutsideClass(currentTeacherId, payload.assignedClass)
  ) {
    return 'This teacher already has assignments in another class. Remove those assignments before changing class.';
  }

  return null;
}
router.get('/', async (req, res) => {
  try {
    const teachers = await Teacher.find().sort({ name: 1 });
    res.json({ success: true, data: teachers.map(publicTeacher) });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.post('/', async (req, res) => {
  try {
    const payload = normalizeTeacher(req.body);
    const validationMessage = await validateTeacherPayload(payload);
    if (validationMessage) return res.status(400).json({ success: false, message: validationMessage });

    const teacher = await Teacher.create(payload);
    res.status(201).json({ success: true, data: publicTeacher(teacher), message: 'Teacher account created' });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(400).json({ success: false, message: 'Teacher email or password already exists' });
    }
    res.status(400).json({ success: false, message: err.message });
  }
});

router.put('/:id', async (req, res) => {
  try {
    const payload = normalizeTeacher(req.body);
    const validationMessage = await validateTeacherPayload(payload, req.params.id);
    if (validationMessage) return res.status(400).json({ success: false, message: validationMessage });

    const teacher = await Teacher.findByIdAndUpdate(req.params.id, payload, { new: true, runValidators: true });
    if (!teacher) return res.status(404).json({ success: false, message: 'Teacher not found' });
    res.json({ success: true, data: publicTeacher(teacher), message: 'Teacher account updated' });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(400).json({ success: false, message: 'Teacher email or password already exists' });
    }
    res.status(400).json({ success: false, message: err.message });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const teacher = await Teacher.findByIdAndDelete(req.params.id);
    if (!teacher) return res.status(404).json({ success: false, message: 'Teacher not found' });

    await ClassConfig.updateMany(
      {},
      {
        $pull: { subjectAssignments: { teacher: req.params.id } },
        $set: { 'sections.$[section].classTeacher': null }
      },
      { arrayFilters: [{ 'section.classTeacher': teacher._id }] }
    ).catch(async () => {
      const configs = await ClassConfig.find();
      for (const config of configs) {
        config.subjectAssignments = config.subjectAssignments.filter(item => item.teacher.toString() !== teacher._id.toString());
        config.sections = config.sections.map(section => {
          if (section.classTeacher?.toString() === teacher._id.toString()) section.classTeacher = null;
          return section;
        });
        await config.save();
      }
    });

    res.json({ success: true, message: 'Teacher account deleted' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;
