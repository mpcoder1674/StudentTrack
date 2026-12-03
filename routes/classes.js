const express = require('express');
const router = express.Router();
const ClassConfig = require('../models/ClassConfig');
const Student = require('../models/Student');
const Teacher = require('../models/Teacher');

function sortClasses(configs) {
  const order = new Map(ClassConfig.CLASS_NAMES.map((className, index) => [className, index]));
  return configs.sort((a, b) => order.get(a.className) - order.get(b.className));
}

function getDayKey(dateString) {
  const date = dateString ? new Date(`${dateString}T00:00:00`) : new Date();
  const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  return days[date.getDay()] || 'monday';
}

async function getClassConfig(className) {
  await ClassConfig.ensureDefaults();
  return ClassConfig.findOne({ className })
    .populate('sections.classTeacher', 'name email assignedClass primarySubject')
    .populate('subjectAssignments.teacher', 'name email assignedClass primarySubject');
}

async function ensureTeacherClassScope(teacherId, className) {
  if (!teacherId) return null;
  const teacher = await Teacher.findById(teacherId);
  if (!teacher) return 'Selected teacher account was not found';
  if (teacher.assignedClass && teacher.assignedClass !== className) {
    return `${teacher.name} is restricted to ${teacher.assignedClass}`;
  }
  if (!teacher.assignedClass) {
    teacher.assignedClass = className;
    await teacher.save();
  }
  return null;
}

async function validateTeacherClassScopes(teacherIds, className) {
  for (const teacherId of teacherIds.filter(Boolean)) {
    const message = await ensureTeacherClassScope(teacherId, className);
    if (message) return message;
  }
  return null;
}

async function validateSubjectTeacherAssignments(assignments, className) {
  for (const assignment of assignments) {
    const teacher = await Teacher.findById(assignment.teacher).select('name assignedClass primarySubject');
    if (!teacher) return 'Selected teacher account was not found';
    if (teacher.assignedClass !== className) {
      return `${teacher.name} is not registered to teach ${className}`;
    }
    if (teacher.primarySubject !== assignment.subject) {
      return `${teacher.name} is registered for ${teacher.primarySubject || 'no subject'}, not ${assignment.subject}`;
    }
  }
  return null;
}

router.get('/', async (req, res) => {
  try {
    await ClassConfig.ensureDefaults();
    const configs = await ClassConfig.find()
      .populate('sections.classTeacher', 'name email')
      .populate('subjectAssignments.teacher', 'name email');
    res.json({ success: true, data: sortClasses(configs) });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.get('/names/list', async (req, res) => {
  res.json({ success: true, data: ClassConfig.CLASS_NAMES });
});

router.get('/:className', async (req, res) => {
  try {
    const className = decodeURIComponent(req.params.className);
    const config = await getClassConfig(className);
    if (!config) return res.status(404).json({ success: false, message: 'Class not found' });
    res.json({ success: true, data: config });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.get('/:className/today', async (req, res) => {
  try {
    const className = decodeURIComponent(req.params.className);
    const config = await getClassConfig(className);
    if (!config) return res.status(404).json({ success: false, message: 'Class not found' });

    const dayKey = getDayKey(req.query.date);
    const slots = config.timetable?.[dayKey] || [];
    const subjects = [...new Set(slots.map(slot => slot.subject).filter(Boolean))];

    res.json({
      success: true,
      data: {
        className,
        date: req.query.date || null,
        dayKey,
        slots,
        subjects
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.put('/:className/subjects', async (req, res) => {
  try {
    const className = decodeURIComponent(req.params.className);
    const subjects = ClassConfig.normalizeSubjects(req.body.subjects);
    if (!subjects.length) {
      return res.status(400).json({ success: false, message: 'Add at least one subject' });
    }

    const config = await getClassConfig(className);
    if (!config) return res.status(404).json({ success: false, message: 'Class not found' });

    config.subjects = subjects;
    config.subjectCodes = ClassConfig.buildSubjectCodes(subjects);
    config.subjectAssignments = ClassConfig.normalizeAssignments(config.subjectAssignments, config.sections, subjects);
    config.timetable = ClassConfig.normalizeTimetable(config.timetable, subjects);
    await config.save();

    const saved = await getClassConfig(className);
    res.json({ success: true, data: saved, message: 'Subjects saved successfully' });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.put('/:className/sections', async (req, res) => {
  try {
    const className = decodeURIComponent(req.params.className);
    const sections = ClassConfig.normalizeSections(req.body.sections);
    if (!sections.length) {
      return res.status(400).json({ success: false, message: 'Add at least one section' });
    }

    const config = await ClassConfig.findOne({ className });
    if (!config) return res.status(404).json({ success: false, message: 'Class not found' });

    for (const section of sections) {
      const studentCount = await Student.countDocuments({ class: className, section: section.name });
      if (studentCount > section.studentLimit) {
        return res.status(400).json({
          success: false,
          message: `${section.name} already has ${studentCount} students. Limit cannot be below current count.`
        });
      }
    }

    const scopeMessage = await validateTeacherClassScopes(sections.map(section => section.classTeacher), className);
    if (scopeMessage) {
      return res.status(400).json({ success: false, message: scopeMessage });
    }

    config.sections = sections;
    config.subjectAssignments = ClassConfig.normalizeAssignments(config.subjectAssignments, sections, config.subjects);
    await config.save();

    const saved = await getClassConfig(className);
    res.json({ success: true, data: saved, message: 'Sections saved successfully' });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.put('/:className/assignments', async (req, res) => {
  try {
    const className = decodeURIComponent(req.params.className);
    const config = await ClassConfig.findOne({ className });
    if (!config) return res.status(404).json({ success: false, message: 'Class not found' });

    const assignments = ClassConfig.normalizeAssignments(req.body.assignments, config.sections, config.subjects);
    const assignmentMessage = await validateSubjectTeacherAssignments(assignments, className);
    if (assignmentMessage) {
      return res.status(400).json({ success: false, message: assignmentMessage });
    }

    config.subjectAssignments = assignments;
    await config.save();

    const saved = await getClassConfig(className);
    res.json({ success: true, data: saved, message: 'Teacher subject assignments saved' });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.put('/:className/timetable', async (req, res) => {
  try {
    const className = decodeURIComponent(req.params.className);
    const config = await getClassConfig(className);
    if (!config) return res.status(404).json({ success: false, message: 'Class not found' });

    config.timetable = ClassConfig.normalizeTimetable(req.body.timetable, config.subjects);
    await config.save();

    const saved = await getClassConfig(className);
    res.json({ success: true, data: saved, message: 'Timetable saved successfully' });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.post('/:className/timetable/default', async (req, res) => {
  try {
    const className = decodeURIComponent(req.params.className);
    const config = await getClassConfig(className);
    if (!config) return res.status(404).json({ success: false, message: 'Class not found' });

    config.timetable = ClassConfig.buildDefaultTimetable(config.subjects);
    await config.save();

    const saved = await getClassConfig(className);
    res.json({ success: true, data: saved, message: 'Default timetable applied' });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

module.exports = router;
