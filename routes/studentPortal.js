const express = require('express');
const router = express.Router();
const Attendance = require('../models/Attendance');
const Notification = require('../models/Notification');
const Result = require('../models/Result');
const Student = require('../models/Student');
const Submission = require('../models/Submission');
const { requireAuth } = require('../utils/auth');

router.use(requireAuth('student'));

async function currentStudent(req) {
  return Student.findOne({ _id: req.auth.sub, active: true });
}

router.get('/', async (req, res) => {
  try {
    const student = await currentStudent(req);
    if (!student) return res.status(401).json({ success: false, message: 'Student account is unavailable' });

    const [attendance, results, evaluatedAssignments] = await Promise.all([
      Attendance.find({ student: student._id }).sort({ date: -1 }).lean(),
      Result.find({ 'scores.student': student._id, status: 'finalized' })
        .select('className section subject assessment maxMarks scores finalizedAt')
        .sort({ finalizedAt: -1 })
        .lean(),
      Submission.find({ student: student._id, status: 'evaluated' })
        .populate('assignment', 'title subject className section kind maxMarks')
        .lean()
    ]);

    const bySubject = new Map();
    const byMonthSubject = new Map();
    attendance.forEach(record => {
      const subjectSummary = bySubject.get(record.subject) || { subject: record.subject, total: 0, present: 0, absent: 0, late: 0 };
      subjectSummary.total += 1;
      subjectSummary[record.status] += 1;
      bySubject.set(record.subject, subjectSummary);
      const month = String(record.date || '').slice(0, 7);
      const key = `${month}|${record.subject}`;
      const monthSummary = byMonthSubject.get(key) || { month, subject: record.subject, total: 0, present: 0, absent: 0, late: 0 };
      monthSummary.total += 1;
      monthSummary[record.status] += 1;
      byMonthSubject.set(key, monthSummary);
    });

    const lowAttendance = [];
    for (const summary of bySubject.values()) {
      summary.percentage = summary.total ? Number(((summary.present + summary.late) / summary.total * 100).toFixed(1)) : 0;
      const key = `low-attendance:${summary.subject}`;
      if (summary.percentage < 75) {
        const message = `${summary.subject} attendance is ${summary.percentage}%, below the 75% threshold.`;
        const notice = await Notification.findOneAndUpdate(
          { student: student._id, key },
          { $set: { type: 'low-attendance', subject: summary.subject, percentage: summary.percentage, message, resolvedAt: null } },
          { new: true, upsert: true, runValidators: true }
        );
        lowAttendance.push(notice);
      } else {
        await Notification.updateOne({ student: student._id, key, resolvedAt: null }, { $set: { resolvedAt: new Date() } });
      }
    }
    const monthly = [...byMonthSubject.values()].map(summary => ({
      ...summary,
      percentage: summary.total ? Number(((summary.present + summary.late) / summary.total * 100).toFixed(1)) : 0
    })).sort((a, b) => b.month.localeCompare(a.month) || a.subject.localeCompare(b.subject));

    const resultHistory = results.map(result => {
      const score = result.scores.find(item => String(item.student) === String(student._id));
      return score ? {
        className: result.className,
        section: result.section,
        subject: result.subject,
        assessment: result.assessment,
        marks: score.marks,
        maxMarks: result.maxMarks,
        finalizedAt: result.finalizedAt
      } : null;
    }).filter(Boolean);
    const performance = new Map();
    resultHistory
      .filter(item => item.className === student.class && item.section === student.section)
      .forEach(item => {
        const total = performance.get(item.subject) || { subject: item.subject, marks: 0, maxMarks: 0, assessments: [] };
        total.marks += Number(item.marks) || 0;
        total.maxMarks += Number(item.maxMarks) || 0;
        total.assessments.push(item.assessment);
        performance.set(item.subject, total);
      });
    const assignmentMarks = evaluatedAssignments
      .filter(item => item.assignment)
      .map(item => ({
        subject: item.assignment.subject,
        title: item.assignment.title,
        marks: item.marks,
        maxMarks: item.assignment.maxMarks,
        feedback: item.feedback,
        type: item.assignment.kind === 'project' ? 'Project' : 'Assignment',
        className: item.assignment.className,
        section: item.assignment.section
      }));
    assignmentMarks.forEach(item => {
      if (item.className !== student.class || item.section !== student.section) return;
      const total = performance.get(item.subject) || { subject: item.subject, marks: 0, maxMarks: 0, assessments: [] };
      total.marks += Number(item.marks) || 0;
      total.maxMarks += Number(item.maxMarks) || 0;
      total.assessments.push(item.type);
      performance.set(item.subject, total);
    });
    const subjectPerformance = [...performance.values()].map(item => ({
      ...item,
      percentage: item.maxMarks ? Number((item.marks / item.maxMarks * 100).toFixed(1)) : 0,
      status: item.maxMarks ? (item.marks / item.maxMarks >= 0.8 ? 'Excellent' : item.marks / item.maxMarks >= 0.6 ? 'Good' : item.marks / item.maxMarks >= 0.4 ? 'Average' : 'Needs Improvement') : 'Not graded'
    })).sort((a, b) => a.percentage - b.percentage);

    const notifications = await Notification.find({ student: student._id, resolvedAt: null }).sort({ createdAt: -1 }).limit(25).lean();
    const profile = student.toObject();
    delete profile.passwordHash;
    delete profile.passwordSalt;
    res.json({
      success: true,
      data: {
        student: profile,
        attendance: {
          total: attendance.length,
          present: attendance.filter(item => item.status === 'present').length,
          absent: attendance.filter(item => item.status === 'absent').length,
          late: attendance.filter(item => item.status === 'late').length,
          bySubject: [...bySubject.values()],
          monthly,
          records: attendance
        },
        lowAttendance,
        performance: subjectPerformance,
        assignmentMarks,
        resultHistory,
        notifications
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.put('/profile', async (req, res) => {
  try {
    const student = await currentStudent(req);
    if (!student) return res.status(401).json({ success: false, message: 'Student account is unavailable' });
    const body = req.body || {};
    const fields = ['phone', 'photoUrl', 'fatherName', 'motherName', 'parent1Phone', 'parent2Phone'];
    fields.forEach(field => {
      if (body[field] !== undefined) student[field] = String(body[field] || '').trim();
    });
    if (body.skills !== undefined) student.skills = [...new Set((Array.isArray(body.skills) ? body.skills : []).map(value => String(value).trim()).filter(Boolean).slice(0, 40))];
    if (body.certifications !== undefined) student.certifications = [...new Set((Array.isArray(body.certifications) ? body.certifications : []).map(value => String(value).trim()).filter(Boolean).slice(0, 40))];
    if (student.photoUrl && !/^https?:\/\//i.test(student.photoUrl)) {
      return res.status(400).json({ success: false, message: 'Photo must use an http or https URL' });
    }
    if (!student.parent1Phone) return res.status(400).json({ success: false, message: 'Parent 1 phone number is required' });
    await student.save();
    const profile = student.toObject();
    res.json({ success: true, data: profile, message: 'Profile updated' });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.put('/notifications/:id/read', async (req, res) => {
  try {
    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.id, student: req.auth.sub, resolvedAt: null },
      { $set: { readAt: new Date() } },
      { new: true }
    );
    if (!notification) return res.status(404).json({ success: false, message: 'Notification not found' });
    res.json({ success: true, data: notification });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

module.exports = router;
