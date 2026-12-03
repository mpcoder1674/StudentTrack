const express = require('express');
const fs = require('fs');
const router = express.Router();
const Assignment = require('../models/Assignment');
const ClassConfig = require('../models/ClassConfig');
const Student = require('../models/Student');
const Submission = require('../models/Submission');
const Teacher = require('../models/Teacher');
const { requireAuth } = require('../utils/auth');
const { storeUpload, deleteStoredUpload, uploadPath } = require('../utils/uploads');

router.use(requireAuth(['admin', 'teacher', 'classTeacher', 'student']));

async function activeTeacher(req) {
  if (!['teacher', 'classTeacher'].includes(req.auth.role)) return null;
  return Teacher.findOne({ _id: req.auth.sub, active: true });
}

async function activeStudent(req) {
  if (req.auth.role !== 'student') return null;
  return Student.findOne({ _id: req.auth.sub, active: true });
}

async function ownsSubject(teacher, className, section, subject) {
  if (!teacher) return false;
  return Boolean(await ClassConfig.exists({
    className,
    subjectAssignments: { $elemMatch: { section: String(section).toUpperCase(), subject, teacher: teacher._id } }
  }));
}

function publicAssignment(assignment, submission = null) {
  return {
    _id: assignment._id,
    title: assignment.title,
    description: assignment.description,
    kind: assignment.kind,
    className: assignment.className,
    section: assignment.section,
    subject: assignment.subject,
    teacherName: assignment.teacher?.name || '',
    deadline: assignment.deadline,
    maxMarks: assignment.maxMarks,
    questionFile: assignment.questionFile ? {
      _id: assignment.questionFile._id,
      originalName: assignment.questionFile.originalName,
      size: assignment.questionFile.size
    } : null,
    milestones: assignment.milestones,
    submission
  };
}

router.get('/teacher/assignments', async (req, res) => {
  try {
    const teacher = await activeTeacher(req);
    if (!teacher) return res.status(403).json({ success: false, message: 'Subject teacher login is required' });
    const assignments = await Assignment.find({ teacher: teacher._id }).sort({ createdAt: -1 }).lean();
    const data = await Promise.all(assignments.map(async assignment => {
      const [students, submissions] = await Promise.all([
        Student.find({ class: assignment.className, section: assignment.section }).select('name studentId rollNumber').sort({ rollNumber: 1 }).lean(),
        Submission.find({ assignment: assignment._id }).populate('student', 'name studentId rollNumber').lean()
      ]);
      const byStudent = new Map(submissions.map(item => [String(item.student?._id), item]));
      const due = Date.now() > new Date(assignment.deadline).getTime();
      const roster = students.map(student => {
        const submission = byStudent.get(String(student._id));
        return {
          student,
          status: submission ? submission.status : due ? 'not-submitted' : 'pending',
          submittedAt: submission?.submittedAt || null,
          files: (submission?.files || []).map(file => ({ _id: file._id, originalName: file.originalName, size: file.size })),
          progress: submission?.progress ?? null,
          progressNote: submission?.progressNote || '',
          marks: submission?.marks ?? null,
          feedback: submission?.feedback || ''
        };
      });
      return publicAssignment(assignment, { roster });
    }));
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.post('/teacher/assignments', async (req, res) => {
  let storedFile = null;
  try {
    const teacher = await activeTeacher(req);
    if (!teacher || req.auth.role !== 'teacher') return res.status(403).json({ success: false, message: 'Subject teacher login is required' });
    const { title, description, kind, className, section, subject, deadline, maxMarks, questionFile, milestones } = req.body || {};
    if (!title || !className || !section || !subject || !deadline) {
      return res.status(400).json({ success: false, message: 'Title, class, section, subject and deadline are required' });
    }
    if (!['assignment', 'project'].includes(kind || 'assignment')) return res.status(400).json({ success: false, message: 'Choose assignment or project' });
    if (!(await ownsSubject(teacher, className, section, subject))) {
      return res.status(403).json({ success: false, message: 'You are not assigned to this class, section and subject' });
    }
    const dueDate = new Date(deadline);
    if (!Number.isFinite(dueDate.getTime())) return res.status(400).json({ success: false, message: 'Enter a valid deadline' });
    if (dueDate.getTime() <= Date.now()) return res.status(400).json({ success: false, message: 'Choose a future deadline' });
    const maximum = Number(maxMarks || 100);
    if (!Number.isFinite(maximum) || maximum < 1) return res.status(400).json({ success: false, message: 'Maximum marks must be at least 1' });
    const milestoneItems = (Array.isArray(milestones) ? milestones : [])
      .map(item => typeof item === 'string' ? { title: item.trim() } : { title: String(item.title || '').trim(), description: String(item.description || '').trim(), dueDate: item.dueDate || null })
      .filter(item => item.title)
      .slice(0, 20);
    if ((kind || 'assignment') === 'project' && milestoneItems.length === 0) {
      return res.status(400).json({ success: false, message: 'Add at least one project milestone' });
    }
    storedFile = await storeUpload(questionFile);
    const assignment = await Assignment.create({
      title: String(title).trim(),
      description: String(description || '').trim(),
      kind: kind || 'assignment',
      className,
      section: String(section).toUpperCase(),
      subject,
      teacher: teacher._id,
      deadline: dueDate,
      maxMarks: maximum,
      questionFile: storedFile,
      milestones: milestoneItems,
      published: true
    });
    res.status(201).json({ success: true, data: publicAssignment(assignment), message: 'Published to the selected class and section' });
  } catch (err) {
    if (storedFile) await deleteStoredUpload(storedFile.storageName);
    res.status(400).json({ success: false, message: err.message });
  }
});

router.get('/student/assignments', async (req, res) => {
  try {
    const student = await activeStudent(req);
    if (!student) return res.status(403).json({ success: false, message: 'Student login is required' });
    const assignments = await Assignment.find({ className: student.class, section: student.section, published: true })
      .populate('teacher', 'name')
      .sort({ deadline: 1 })
      .lean();
    const submissions = await Submission.find({ student: student._id, assignment: { $in: assignments.map(item => item._id) } }).lean();
    const byAssignment = new Map(submissions.map(item => [String(item.assignment), item]));
    const data = assignments.map(assignment => {
      const submission = byAssignment.get(String(assignment._id));
      const deadlinePassed = Date.now() > new Date(assignment.deadline).getTime();
      const status = submission?.status || (deadlinePassed ? 'not-submitted' : 'pending');
      return publicAssignment(assignment, submission ? {
        _id: submission._id,
        status,
        submittedAt: submission.submittedAt,
        progress: submission.progress,
        progressNote: submission.progressNote,
        marks: submission.marks,
        feedback: submission.feedback,
        files: submission.files.map(file => ({ _id: file._id, originalName: file.originalName, size: file.size }))
      } : { status, deadlinePassed, files: [] });
    });
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.put('/student/assignments/:id/submit', async (req, res) => {
  const newlyStored = [];
  try {
    const student = await activeStudent(req);
    if (!student) return res.status(403).json({ success: false, message: 'Student login is required' });
    const assignment = await Assignment.findOne({
      _id: req.params.id,
      className: student.class,
      section: student.section,
      published: true
    });
    if (!assignment) return res.status(404).json({ success: false, message: 'Assignment not found for your class and section' });
    if (Date.now() > new Date(assignment.deadline).getTime()) {
      return res.status(403).json({ success: false, message: 'The deadline has passed. Uploads are closed.' });
    }
    const existing = await Submission.findOne({ assignment: assignment._id, student: student._id });
    const files = Array.isArray(req.body.files) ? req.body.files : [];
    if (files.length > 4) return res.status(400).json({ success: false, message: 'Upload up to four files per submission' });
    for (const file of files) newlyStored.push(await storeUpload(file));
    const finalFiles = files.length ? newlyStored : (existing?.files || []);
    if (!finalFiles.length) return res.status(400).json({ success: false, message: 'Choose at least one file to submit' });
    const progress = Number(req.body.progress ?? existing?.progress ?? 0);
    if (!Number.isFinite(progress) || progress < 0 || progress > 100) return res.status(400).json({ success: false, message: 'Project progress must be between 0 and 100' });

    const submission = await Submission.findOneAndUpdate(
      { assignment: assignment._id, student: student._id },
      {
        $set: {
          files: finalFiles,
          submittedAt: new Date(),
          status: 'submitted',
          progress,
          progressNote: String(req.body.progressNote || '').trim(),
          marks: null,
          feedback: '',
          evaluatedAt: null
        },
        $setOnInsert: { assignment: assignment._id, student: student._id }
      },
      { upsert: true, new: true, runValidators: true }
    );
    if (files.length && existing) await Promise.all(existing.files.map(file => deleteStoredUpload(file.storageName)));
    res.json({ success: true, data: submission, message: 'Submission received by the subject teacher' });
  } catch (err) {
    await Promise.all(newlyStored.map(file => deleteStoredUpload(file.storageName)));
    res.status(400).json({ success: false, message: err.message });
  }
});

router.put('/teacher/assignments/:id/evaluate/:studentId', async (req, res) => {
  try {
    const teacher = await activeTeacher(req);
    if (!teacher || req.auth.role !== 'teacher') return res.status(403).json({ success: false, message: 'Subject teacher login is required' });
    const assignment = await Assignment.findOne({ _id: req.params.id, teacher: teacher._id });
    if (!assignment) return res.status(404).json({ success: false, message: 'Assignment not found' });
    const submission = await Submission.findOne({ assignment: assignment._id, student: req.params.studentId });
    if (!submission) return res.status(404).json({ success: false, message: 'Student has not submitted this work' });
    const marks = req.body.marks === '' || req.body.marks === null || req.body.marks === undefined ? null : Number(req.body.marks);
    if (marks === null) return res.status(400).json({ success: false, message: 'Enter a mark before evaluating this work' });
    if (marks !== null && (!Number.isFinite(marks) || marks < 0 || marks > assignment.maxMarks)) {
      return res.status(400).json({ success: false, message: `Marks must be between 0 and ${assignment.maxMarks}` });
    }
    submission.marks = marks;
    submission.feedback = String(req.body.feedback || '').trim();
    submission.status = 'evaluated';
    submission.evaluatedAt = new Date();
    await submission.save();
    res.json({ success: true, data: submission, message: 'Work evaluated' });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.get('/files/:fileId', async (req, res) => {
  try {
    let file = null;
    let allowed = req.auth.role === 'admin';
    const assignment = await Assignment.findOne({ 'questionFile._id': req.params.fileId }).populate('teacher', 'name');
    if (assignment) {
      file = assignment.questionFile;
      if (req.auth.role === 'teacher' && String(assignment.teacher._id) === req.auth.sub) allowed = true;
      if (req.auth.role === 'classTeacher') {
        const config = await ClassConfig.findOne({ className: assignment.className, sections: { $elemMatch: { name: assignment.section, classTeacher: req.auth.sub } } });
        allowed = Boolean(config);
      }
      if (req.auth.role === 'student') {
        const student = await activeStudent(req);
        allowed = Boolean(student && student.class === assignment.className && student.section === assignment.section);
      }
    } else {
      const submission = await Submission.findOne({ 'files._id': req.params.fileId }).populate('assignment');
      if (submission) {
        file = submission.files.find(item => String(item._id) === req.params.fileId);
        const workAssignment = submission.assignment;
        if (req.auth.role === 'teacher' && String(workAssignment.teacher) === req.auth.sub) allowed = true;
        if (req.auth.role === 'classTeacher') {
          const config = await ClassConfig.findOne({ className: workAssignment.className, sections: { $elemMatch: { name: workAssignment.section, classTeacher: req.auth.sub } } });
          allowed = Boolean(config);
        }
        if (req.auth.role === 'student' && String(submission.student) === req.auth.sub) allowed = true;
      }
    }
    if (!file) return res.status(404).json({ success: false, message: 'File not found' });
    if (!allowed) return res.status(403).json({ success: false, message: 'You cannot access this file' });
    const location = uploadPath(file.storageName);
    if (!location || !fs.existsSync(location)) return res.status(404).json({ success: false, message: 'Stored file is unavailable' });
    res.setHeader('Cache-Control', 'private, no-store');
    res.download(location, file.originalName);
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;
