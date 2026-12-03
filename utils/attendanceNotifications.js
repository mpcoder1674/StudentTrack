const Attendance = require('../models/Attendance');
const Notification = require('../models/Notification');

async function refreshAttendanceNotifications(studentIds, subject = null) {
  const ids = [...new Set((studentIds || []).map(String))];
  if (!ids.length) return;
  const filter = { student: { $in: ids } };
  if (subject) filter.subject = subject;
  const summaries = await Attendance.aggregate([
    { $match: filter },
    { $group: {
      _id: { student: '$student', subject: '$subject' },
      total: { $sum: 1 },
      present: { $sum: { $cond: [{ $eq: ['$status', 'present'] }, 1, 0] } },
      late: { $sum: { $cond: [{ $eq: ['$status', 'late'] }, 1, 0] } }
    } }
  ]);
  const active = await Notification.find({
    student: { $in: ids },
    type: 'low-attendance',
    resolvedAt: null,
    ...(subject ? { subject } : {})
  }).lean();
  const seen = new Set();
  for (const summary of summaries) {
    const studentId = String(summary._id.student);
    const subjectName = summary._id.subject;
    const key = `low-attendance:${subjectName}`;
    const percentage = Number(((summary.present + summary.late) / summary.total * 100).toFixed(1));
    seen.add(`${studentId}|${key}`);
    if (percentage < 75) {
      await Notification.findOneAndUpdate(
        { student: studentId, key },
        { $set: {
          type: 'low-attendance',
          subject: subjectName,
          percentage,
          message: `${subjectName} attendance is ${percentage}%, below the 75% threshold.`,
          readAt: null,
          resolvedAt: null
        } },
        { new: true, upsert: true, runValidators: true }
      );
    } else {
      await Notification.updateOne({ student: studentId, key, resolvedAt: null }, { $set: { resolvedAt: new Date() } });
    }
  }
  for (const notice of active) {
    if (!seen.has(`${String(notice.student)}|${notice.key}`)) {
      await Notification.updateOne({ _id: notice._id }, { $set: { resolvedAt: new Date() } });
    }
  }
}

module.exports = { refreshAttendanceNotifications };
