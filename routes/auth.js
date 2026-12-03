const express = require('express');
const router = express.Router();
const Teacher = require('../models/Teacher');
const Student = require('../models/Student');
const ClassConfig = require('../models/ClassConfig');
const { issueToken } = require('../utils/auth');
const { verifyPassword } = require('../utils/passwords');

router.post('/login', async (req, res) => {
  try {
    const { email, password, role } = req.body;
    const loginRole = role || 'teacher';
    if (loginRole === 'admin' && email === 'admin' && password === 'admin123') {
      const data = {
        role: 'admin',
        name: 'Administrator',
        email: 'admin',
        _id: 'admin'
      };
      data.token = issueToken(data);
      return res.json({
        success: true,
        data,
        message: 'Admin login successful'
      });
    }

    if (loginRole === 'admin') {
      return res.status(401).json({ success: false, message: 'Invalid admin login' });
    }

    if (loginRole === 'student') {
      const identifier = String(email || '').trim();
      const escapedStudentId = identifier.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const student = await Student.findOne({
        $or: [
          { studentId: { $regex: escapedStudentId, $options: 'i' } },
          { email: identifier.toLowerCase() }
        ],
        active: true
      }).select('+passwordHash +passwordSalt');
      if (!student || !(await verifyPassword(password || '', student.passwordSalt, student.passwordHash))) {
        return res.status(401).json({ success: false, message: 'Invalid student ID/email or password' });
      }
      const data = {
        role: 'student',
        _id: student._id,
        name: student.name,
        email: student.email,
        studentId: student.studentId,
        class: student.class,
        section: student.section
      };
      data.token = issueToken(data);
      return res.json({ success: true, data, message: 'Student login successful' });
    }

    const teacher = await Teacher.findOne({
      email: String(email || '').trim().toLowerCase(),
      loginPassword: String(password || '').trim(),
      active: true
    });
    if (!teacher) {
      return res.status(401).json({ success: false, message: 'Invalid teacher login' });
    }

    const assignments = await ClassConfig.find({ 'subjectAssignments.teacher': teacher._id })
      .select('className sections subjectAssignments subjectCodes subjects')
      .lean();

    const classTeacherSections = await ClassConfig.find({ 'sections.classTeacher': teacher._id })
      .select('className sections')
      .lean();

    if (loginRole === 'teacher' && !assignments.some(config => config.subjectAssignments.some(item => item.teacher.toString() === teacher._id.toString()))) {
      return res.status(403).json({ success: false, message: 'No subject assignment found for this teacher' });
    }

    if (loginRole === 'classTeacher' && !classTeacherSections.some(config => config.sections.some(section => section.classTeacher?.toString() === teacher._id.toString()))) {
      return res.status(403).json({ success: false, message: 'No class teacher section assigned to this account' });
    }

    const data = {
      role: loginRole,
      _id: teacher._id,
      name: teacher.name,
      email: teacher.email,
      assignedClass: teacher.assignedClass || '',
      primarySubject: teacher.primarySubject || '',
      attendancePassword: teacher.attendancePassword,
      assignments,
      classTeacherSections
    };
    data.token = issueToken(data);
    res.json({
      success: true,
      data,
      message: 'Teacher login successful'
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;
