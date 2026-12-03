const express = require('express');
const router = express.Router();
const Attendance = require('../models/Attendance');
const ClassConfig = require('../models/ClassConfig');
const Result = require('../models/Result');
const Student = require('../models/Student');
const Teacher = require('../models/Teacher');
const { requireAuth } = require('../utils/auth');

const ASSESSMENTS = ['IA-1', 'IA-2', 'IA-3', 'IA-4', 'Preparatory', 'Mid-Semester Exam', 'Final Exam', 'Laboratory'];

async function verifySubjectTeacher({ teacherId, password, className, section, subject }) {
  if (!teacherId || !password || !className || !section || !subject) {
    return { error: 'Teacher, class, section, subject and password are required', status: 400 };
  }
  const teacher = await Teacher.findOne({
    _id: teacherId,
    attendancePassword: String(password).trim(),
    active: true
  });
  if (!teacher) return { error: 'Invalid subject teacher credentials', status: 403 };
  const config = await ClassConfig.findOne({
    className,
    subjectAssignments: {
      $elemMatch: {
        section: String(section).toUpperCase(),
        subject,
        teacher: teacher._id
      }
    }
  });
  if (!config) return { error: 'This subject is not assigned to the logged-in teacher', status: 403 };
  return { teacher, section: String(section).toUpperCase() };
}

async function verifyClassTeacher({ className, section, password }) {
  if (!className || !section || !password) {
    return { error: 'Class, section and class teacher password are required', status: 400 };
  }
  const config = await ClassConfig.findOne({ className });
  const sectionConfig = config?.sections.find(item => item.name === String(section).toUpperCase());
  if (!sectionConfig?.classTeacher) return { error: 'No class teacher assigned for this section', status: 403 };
  const teacher = await Teacher.findOne({
    _id: sectionConfig.classTeacher,
    attendancePassword: String(password).trim(),
    active: true
  });
  if (!teacher) return { error: 'Invalid class teacher password', status: 403 };
  return { teacher, section: String(section).toUpperCase() };
}

function sendAuthError(res, result) {
  return res.status(result.status).json({ success: false, message: result.error });
}

router.get('/subject', requireAuth('teacher'), async (req, res) => {
  try {
    const { className, section, subject, assessment, teacherId, password } = req.query;
    if (!ASSESSMENTS.includes(assessment)) {
      return res.status(400).json({ success: false, message: 'Select a valid assessment' });
    }
    const auth = await verifySubjectTeacher({ teacherId, password, className, section, subject });
    if (auth.error) return sendAuthError(res, auth);
    if (String(auth.teacher._id) !== req.auth.sub) return res.status(403).json({ success: false, message: 'You can only view your own subject marks' });

    const [students, result] = await Promise.all([
      Student.find({ class: className, section: auth.section }).sort({ rollNumber: 1, name: 1 }),
      Result.findOne({ className, section: auth.section, subject, assessment, teacher: auth.teacher._id })
    ]);
    const scoreMap = new Map((result?.scores || []).map(score => [String(score.student), score.marks]));
    res.json({
      success: true,
      data: {
        students: students.map(student => ({
          _id: student._id,
          studentId: student.studentId,
          name: student.name,
          rollNumber: student.rollNumber,
          marks: scoreMap.has(String(student._id)) ? scoreMap.get(String(student._id)) : null
        })),
        maxMarks: result?.maxMarks || 100,
        status: result?.status || 'new',
        finalizedAt: result?.finalizedAt || null
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.put('/subject', requireAuth('teacher'), async (req, res) => {
  try {
    const { className, section, subject, assessment, teacherId, password, maxMarks, scores, status } = req.body;
    if (!ASSESSMENTS.includes(assessment)) {
      return res.status(400).json({ success: false, message: 'Select a valid assessment' });
    }
    if (!['draft', 'finalized'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Choose Save or Finalise' });
    }
    const auth = await verifySubjectTeacher({ teacherId, password, className, section, subject });
    if (auth.error) return sendAuthError(res, auth);
    if (String(auth.teacher._id) !== req.auth.sub) return res.status(403).json({ success: false, message: 'You can only update your own subject marks' });

    const max = Number(maxMarks);
    if (!Number.isFinite(max) || max <= 0) {
      return res.status(400).json({ success: false, message: 'Maximum marks must be greater than zero' });
    }
    if (!Array.isArray(scores)) return res.status(400).json({ success: false, message: 'Student marks are required' });

    const students = await Student.find({ class: className, section: auth.section }).select('_id');
    if (!students.length) return res.status(400).json({ success: false, message: 'No students are enrolled in this class section' });
    const validIds = new Set(students.map(student => String(student._id)));
    const seenIds = new Set();
    const normalizedScores = [];
    for (const score of scores) {
      const studentId = String(score.student || '');
      if (!validIds.has(studentId) || seenIds.has(studentId)) {
        return res.status(400).json({ success: false, message: 'Marks include an invalid or duplicate student' });
      }
      seenIds.add(studentId);
      const marks = score.marks === '' || score.marks === null || score.marks === undefined
        ? null
        : Number(score.marks);
      if (marks !== null && (!Number.isFinite(marks) || marks < 0 || marks > max)) {
        return res.status(400).json({ success: false, message: `Marks must be between 0 and ${max}` });
      }
      normalizedScores.push({ student: studentId, marks });
    }
    if (seenIds.size !== students.length) {
      return res.status(400).json({ success: false, message: 'Include every student in the selected class section' });
    }
    if (status === 'finalized' && normalizedScores.some(score => score.marks === null)) {
      return res.status(400).json({ success: false, message: 'Enter marks for every student before finalising' });
    }

    const filter = { className, section: auth.section, subject, assessment, teacher: auth.teacher._id };
    const existing = await Result.findOne(filter);
    if (existing?.status === 'finalized') {
      return res.status(409).json({ success: false, message: 'This assessment is already finalised and cannot be changed' });
    }
    const result = await Result.findOneAndUpdate(filter, {
      $set: {
        maxMarks: max,
        scores: normalizedScores,
        status,
        finalizedAt: status === 'finalized' ? new Date() : null
      },
      $setOnInsert: { ...filter }
    }, { new: true, upsert: true, runValidators: true });
    res.json({
      success: true,
      data: result,
      message: status === 'finalized' ? 'Marks finalised and shared with the class teacher' : 'Draft marks saved for this subject teacher'
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.get('/class-teacher', requireAuth('classTeacher'), async (req, res) => {
  try {
    const { className, section, password } = req.query;
    const auth = await verifyClassTeacher({ className, section, password });
    if (auth.error) return sendAuthError(res, auth);
    if (String(auth.teacher._id) !== req.auth.sub) return res.status(403).json({ success: false, message: 'This class is outside your assignment' });

    const [students, attendance, results] = await Promise.all([
      Student.find({ class: className, section: auth.section }).sort({ rollNumber: 1, name: 1 }),
      Attendance.find({ className, section: auth.section }).select('student status'),
      Result.find({ className, section: auth.section, status: 'finalized' })
        .populate('scores.student', '_id')
        .sort({ finalizedAt: -1 })
    ]);

    const attendanceByStudent = new Map();
    attendance.forEach(record => {
      const key = String(record.student);
      const summary = attendanceByStudent.get(key) || { total: 0, present: 0, absent: 0, late: 0 };
      summary.total += 1;
      summary[record.status] += 1;
      attendanceByStudent.set(key, summary);
    });
    const resultByStudent = new Map(students.map(student => [String(student._id), {}]));
    results.forEach(result => {
      result.scores.forEach(score => {
        const studentKey = String(score.student?._id || score.student);
        const resultGroup = resultByStudent.get(studentKey);
        if (!resultGroup) return;
        const entries = resultGroup[result.assessment] || [];
        if (!entries.some(item => item.subject === result.subject)) {
          entries.push({ subject: result.subject, marks: score.marks, maxMarks: result.maxMarks, finalizedAt: result.finalizedAt });
          resultGroup[result.assessment] = entries;
        }
      });
    });

    const data = students.map(student => {
      const summary = attendanceByStudent.get(String(student._id)) || { total: 0, present: 0, absent: 0, late: 0 };
      summary.percentage = summary.total ? Number(((summary.present + summary.late) / summary.total * 100).toFixed(1)) : 0;
      return {
        ...student.toObject(),
        attendanceSummary: summary,
        results: resultByStudent.get(String(student._id)) || {}
      };
    });
    res.json({
      success: true,
      data,
      teacher: { _id: auth.teacher._id, name: auth.teacher.name },
      assessments: ASSESSMENTS
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;
