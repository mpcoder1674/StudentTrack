const express = require('express');
const router = express.Router();
const ClassConfig = require('../models/ClassConfig');
const Teacher = require('../models/Teacher');
const Student = require('../models/Student');
const { hashPassword } = require('../utils/passwords');

function slug(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

const studentNames = [
  'Rahul Patil',
  'Vinod Kumar',
  'Mokshita Rao',
  'Ayesha Khan',
  'Nikhil Shetty',
  'Sanjana Gowda',
  'Arjun Desai',
  'Pooja Kulkarni',
  'Kiran Naik',
  'Meera Joshi',
  'Rohan Reddy',
  'Sneha Nair',
  'Aditya Prasad',
  'Ananya Hegde',
  'Farhan Ali',
  'Kavya Murthy',
  'Pranav Rao',
  'Divya Suresh',
  'Harsha Jain',
  'Nandini Pai',
  'Vikram Bhat',
  'Zoya Shaikh',
  'Manoj Hebbar',
  'Riya Thomas',
  'Sahil Ahmed',
  'Lakshmi Iyer',
  'Varun Kamath',
  'Priyanka Naidu',
  'Tejas Kumar',
  'Madhuri Rao'
];

const teacherNames = [
  'Devaraj Kulkarni',
  'Vishwanath Rao',
  'Joseph Dsouza',
  'Hamza Ali Mazari',
  'Rathi Menon',
  'Madhavi Hegde',
  'Suresh Patil',
  'Anitha Gowda',
  'Farida Khan',
  'Prakash Shetty',
  'Mary Thomas',
  'Naveen Kumar',
  'Rekha Joshi',
  'Imran Pasha',
  'Savitha Naik',
  'Sunil Reddy',
  'Asha Iyer',
  'Karthik Bhat'
];

function classPrefix(className) {
  if (String(className).toLowerCase().includes('puc')) return 'pu';
  return String(className).match(/\d+/)?.[0] || 'cl';
}

function subjectPrefix(subject) {
  return String(subject || 'subj')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 4)
    .padEnd(4, 'x');
}

function demoDigits(classIndex, sectionIndex, subjectIndex) {
  return String(1000 + classIndex * 100 + sectionIndex * 10 + subjectIndex + 1).slice(-4);
}

function teacherPayload({ className, section, subject, classIndex, sectionIndex, subjectIndex }) {
  const base = `${slug(className)}-${section.toLowerCase()}-${slug(subject)}`;
  const digits = demoDigits(classIndex, sectionIndex, subjectIndex);
  const subjectPart = subjectPrefix(subject);
  const teacherName = teacherNames[(classIndex * 6 + sectionIndex * 2 + subjectIndex) % teacherNames.length];
  return {
    name: teacherName,
    email: `${base}@school.demo`,
    phone: '',
    assignedClass: className,
    primarySubject: subject,
    loginPassword: `${classPrefix(className)}${subjectPart}${digits}`,
    attendancePassword: `${subjectPart}${digits}`,
    active: true
  };
}

async function upsertTeacher(payload) {
  return Teacher.findOneAndUpdate(
    { email: payload.email },
    { $set: payload },
    { new: true, upsert: true, runValidators: true }
  );
}

router.post('/demo', async (req, res) => {
  try {
    await ClassConfig.ensureDefaults();
    const order = new Map(ClassConfig.CLASS_NAMES.map((className, index) => [className, index]));
    const configs = (await ClassConfig.find()).sort((a, b) => order.get(a.className) - order.get(b.className));
    const results = { teachers: 0, students: 0, assignments: 0, sections: 0 };
    const demoStudentPassword = await hashPassword('Student@123', 'studenttrack-demo-v1');

    for (const [classIndex, config] of configs.entries()) {
      if (!config.sections?.length) {
        config.sections = ClassConfig.buildDefaultSections();
      }

      const assignments = [];
      for (const [sectionIndex, section] of config.sections.entries()) {
        section.studentLimit = Math.max(section.studentLimit || 40, 20);
        results.sections += 1;

        const subjects = config.subjects.slice(0, 2);
        for (let i = 0; i < subjects.length; i += 1) {
          const teacher = await upsertTeacher(teacherPayload({
            className: config.className,
            section: section.name,
            subject: subjects[i],
            classIndex,
            sectionIndex,
            subjectIndex: i
          }));
          if (i === 0) section.classTeacher = teacher._id;
          assignments.push({ section: section.name, subject: subjects[i], teacher: teacher._id });
          results.teachers += 1;
          results.assignments += 1;
        }

        for (let roll = 1; roll <= 20; roll += 1) {
          const studentId = `${slug(config.className).toUpperCase()}-${section.name}-${String(roll).padStart(2, '0')}`;
          const nameIndex = (classIndex * 60 + sectionIndex * 20 + roll - 1) % studentNames.length;
          await Student.findOneAndUpdate(
            { studentId },
            {
              $set: {
                studentId,
                rollNumber: roll,
                name: studentNames[nameIndex],
                email: `${studentId.toLowerCase()}@student.demo`,
                class: config.className,
                section: section.name,
                fatherName: `${studentNames[nameIndex]}'s Father`,
                motherName: `${studentNames[nameIndex]}'s Mother`,
                parent1Phone: String(9000000000 + classIndex * 100000 + sectionIndex * 1000 + roll),
                parent2Phone: '',
                age: Math.min(7 + classIndex, 18),
                bloodGroup: '',
                photoUrl: '',
                ...demoStudentPassword,
                active: true
              }
            },
            { new: true, upsert: true, runValidators: true }
          );
          results.students += 1;
        }
      }

      const existingOtherAssignments = config.subjectAssignments.filter(existing =>
        !assignments.some(next => next.section === existing.section && next.subject === existing.subject)
      );
      config.subjectAssignments = [...existingOtherAssignments, ...assignments];
      await config.save();
    }

    res.json({ success: true, data: results, message: 'Demo teachers, assignments, class teachers and students seeded' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;
