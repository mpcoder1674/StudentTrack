const API = '';
const DAY_KEYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const DAY_LABELS = {
  monday: 'Monday',
  tuesday: 'Tuesday',
  wednesday: 'Wednesday',
  thursday: 'Thursday',
  friday: 'Friday',
  saturday: 'Saturday',
  sunday: 'Sunday'
};

let classConfigs = [];
let classMap = new Map();
let teachers = [];
let currentUser = null;
let allStudents = [];
let editingStudentId = null;
let markRows = [];
let markData = {};
let markSessionReadOnly = false;
let classTeacherViewRecords = [];
let activeResultAssessment = null;
let resultRoster = [];
let classTeacherStudents = [];
let studentPortalData = null;
let teacherAssignments = [];
let studentAssignments = [];
let setupSubjects = [];
let setupTimetable = {};
let setupSections = [];
let setupAssignments = [];
let dashboardSubjectDrafts = new Map();
let allowedViews = [];

function el(id) {
  return document.getElementById(id);
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function todayLocalISO() {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function generatedCode(prefix) {
  return `${prefix}-${Math.random().toString(36).slice(2, 8).toUpperCase()}-${Date.now().toString(36).slice(-4).toUpperCase()}`;
}

function classShortPrefix(className) {
  if (String(className).toLowerCase().includes('puc')) return 'pu';
  return String(className).match(/\d+/)?.[0] || 'cl';
}

function subjectShortPrefix(subject) {
  return String(subject || 'subj')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 4)
    .padEnd(4, 'x');
}

function randomFourDigits() {
  return String(Math.floor(1000 + Math.random() * 9000));
}

function teacherPasswordPair(className, subject) {
  const digits = randomFourDigits();
  const subjectPart = subjectShortPrefix(subject);
  return {
    loginPassword: `${classShortPrefix(className)}${subjectPart}${digits}`,
    attendancePassword: `${subjectPart}${digits}`
  };
}

async function request(path, options = {}) {
  const headers = new Headers(options.headers || {});
  if (currentUser?.token && path.startsWith('/api/')) headers.set('Authorization', `Bearer ${currentUser.token}`);
  const res = await fetch(`${API}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({ success: false, message: 'Invalid server response' }));
  if (!res.ok || data.success === false) {
    throw new Error(data.message || 'Request failed');
  }
  return data;
}

function toast(message, type = 'info') {
  const node = document.createElement('div');
  node.className = `toast ${type}`;
  node.textContent = message;
  el('toastContainer').appendChild(node);
  setTimeout(() => node.remove(), 3500);
}

function classConfig(className) {
  return classMap.get(className);
}

function configuredSubjects(className) {
  return classConfig(className)?.subjects || [];
}

function configuredSections(className) {
  return classConfig(className)?.sections || [];
}

function subjectCode(className, subject) {
  const codes = classConfig(className)?.subjectCodes || {};
  return codes[subject] || codes?.get?.(subject) || '';
}

function allConfiguredSubjects() {
  return [...new Set(classConfigs.flatMap(config => config.subjects || []))].sort();
}

function setSelectOptions(select, options, selectedValue = '') {
  const existing = select.value;
  select.innerHTML = '';
  options.forEach(option => {
    const opt = document.createElement('option');
    opt.value = option.value;
    opt.textContent = option.label;
    select.appendChild(opt);
  });

  const values = options.map(option => option.value);
  if (selectedValue && values.includes(selectedValue)) {
    select.value = selectedValue;
  } else if (values.includes(existing)) {
    select.value = existing;
  } else if (options.length) {
    select.value = options[0].value;
  }
}

function fillClassSelect(select, { includeAll = false, selected = '' } = {}) {
  const options = includeAll ? [{ value: '', label: 'All Classes' }] : [];
  classConfigs.forEach(config => options.push({ value: config.className, label: config.className }));
  setSelectOptions(select, options, selected);
}

function fillSubjectSelect(select, className, { includeAll = false, selected = '' } = {}) {
  const subjects = className ? configuredSubjects(className) : allConfiguredSubjects();
  const options = includeAll ? [{ value: '', label: 'All Subjects' }] : [];
  subjects.forEach(subject => options.push({ value: subject, label: subject }));
  if (!includeAll && !subjects.length) options.push({ value: '', label: 'No subjects configured' });
  setSelectOptions(select, options, selected);
}

function fillTeacherPrimarySubjectSelect(select, className, selected = '') {
  const subjects = className ? configuredSubjects(className) : allConfiguredSubjects();
  const options = subjects.map(subject => ({ value: subject, label: subject }));
  if (!subjects.length) options.push({ value: '', label: 'No subjects configured' });
  setSelectOptions(select, options, selected);
}

function fillSectionSelect(select, className, { includeAll = false, selected = '' } = {}) {
  const sections = className ? configuredSections(className) : [];
  const options = includeAll ? [{ value: '', label: 'All Sections' }] : [];
  sections.forEach(section => options.push({ value: section.name, label: `${section.name} (${section.studentLimit})` }));
  if (!includeAll && !sections.length) options.push({ value: '', label: 'No sections configured' });
  setSelectOptions(select, options, selected);
}

function teacherId(value) {
  return typeof value === 'object' && value ? value._id : value;
}

function teacherName(value) {
  const id = teacherId(value);
  return teachers.find(teacher => teacher._id === id)?.name || value?.name || 'Not assigned';
}

function isEligibleSubjectTeacher(id, className, subject) {
  const teacher = teachers.find(item => item._id === id);
  return Boolean(teacher && teacher.assignedClass === className && teacher.primarySubject === subject);
}

function teacherCombinationLimitMessage(payload, currentTeacherId = '') {
  const currentTeacher = teachers.find(item => item._id === currentTeacherId);
  const keepsCurrentClassSubject = currentTeacher
    && currentTeacher.assignedClass === payload.assignedClass
    && currentTeacher.primarySubject === payload.primarySubject;
  if (keepsCurrentClassSubject) return '';

  const count = teachers.filter(teacher =>
    teacher.assignedClass === payload.assignedClass
    && teacher.primarySubject === payload.primarySubject
  ).length;
  return count >= 3
    ? `A maximum of 3 teachers can be registered for ${payload.primarySubject} in ${payload.assignedClass}`
    : '';
}

function subjectTeacherAssignments() {
  if (!currentUser || currentUser.role !== 'teacher') return [];
  return currentUser.assignments.flatMap(config =>
    config.subjectAssignments
      .filter(item => teacherId(item.teacher) === currentUser._id)
      .map(item => ({
        className: config.className,
        section: item.section,
        subject: item.subject,
        subjectCode: config.subjectCodes?.[item.subject] || ''
      }))
  );
}

function assignedTeacherSubjects(className, section = '') {
  return subjectTeacherAssignments().filter(item =>
    (!className || item.className === className)
    && (!section || item.section === section)
  );
}

function classTeacherSections() {
  if (!currentUser || currentUser.role !== 'classTeacher') return [];
  return currentUser.classTeacherSections.flatMap(config =>
    config.sections
      .filter(section => teacherId(section.classTeacher) === currentUser._id)
      .map(section => ({
        className: config.className,
        section: section.name
      }))
  );
}

function uniqueOptions(items, mapper) {
  const seen = new Set();
  return items.map(mapper).filter(option => {
    if (!option.value || seen.has(option.value)) return false;
    seen.add(option.value);
    return true;
  });
}

function setNavVisibility(nextAllowedViews) {
  allowedViews = nextAllowedViews;
  document.querySelectorAll('.nav-item').forEach(button => {
    button.hidden = !allowedViews.includes(button.dataset.view);
  });
}

async function loadClassConfigs() {
  const response = await request('/api/classes');
  classConfigs = response.data || [];
  classMap = new Map(classConfigs.map(config => [config.className, config]));
}

async function loadTeachers() {
  const response = await request('/api/teachers');
  teachers = response.data || [];
}

function hydrateSelects() {
  fillClassSelect(el('dashboardClass'), { includeAll: true });
  fillSectionSelect(el('dashboardSection'), el('dashboardClass').value, { includeAll: true });
  fillClassSelect(el('dashboardClassTeacherClass'));
  fillSectionSelect(el('dashboardClassTeacherSection'), el('dashboardClassTeacherClass').value);
  fillClassSelect(el('dashboardSubjectAssignClass'));
  fillSectionSelect(el('dashboardSubjectAssignSection'), el('dashboardSubjectAssignClass').value);
  fillClassSelect(el('dashboardTeacherAssignedClass'));
  fillTeacherPrimarySubjectSelect(el('dashboardTeacherPrimarySubject'), el('dashboardTeacherAssignedClass').value);
  fillClassSelect(el('markClass'));
  fillClassSelect(el('resultClass'));
  fillClassSelect(el('filterClass'), { includeAll: true });
  fillClassSelect(el('studentClassFilter'), { includeAll: true });
  fillClassSelect(el('reportClass'), { includeAll: true });
  fillSectionSelect(el('reportSection'), el('reportClass').value, { includeAll: true });
  fillClassSelect(el('classTeacherClass'));
  fillClassSelect(el('profileClass'));
  fillClassSelect(el('setupClass'));
  fillSectionSelect(el('setupTeacherSectionFilter'), el('setupClass').value, { includeAll: true });
  fillClassSelect(el('teacherAssignedClass'));
  fillTeacherPrimarySubjectSelect(el('teacherPrimarySubject'), el('teacherAssignedClass').value);
  fillClassSelect(el('inputClass'));
  fillClassSelect(el('workClass'));

  fillSectionSelect(el('markSection'), el('markClass').value);
  fillSectionSelect(el('filterSection'), el('filterClass').value, { includeAll: true });
  fillSectionSelect(el('studentSectionFilter'), el('studentClassFilter').value, { includeAll: true });
  fillSectionSelect(el('classTeacherSection'), el('classTeacherClass').value);
  fillSectionSelect(el('resultSection'), el('resultClass').value);
  fillSectionSelect(el('profileSection'), el('profileClass').value);
  fillSectionSelect(el('workSection'), el('workClass').value);
  fillSectionSelect(el('inputSection'), el('inputClass').value);
  fillSubjectSelect(el('markSubject'), el('markClass').value);
  fillSubjectSelect(el('resultSubject'), el('resultClass').value);
  fillSubjectSelect(el('workSubject'), el('workClass').value);
  fillSubjectSelect(el('filterSubject'), el('filterClass').value, { includeAll: true });
}

function bindEvents() {
  document.querySelectorAll('.nav-item').forEach(button => {
    button.addEventListener('click', () => showView(button.dataset.view));
  });

  document.querySelectorAll('[data-open-view]').forEach(button => {
    button.addEventListener('click', () => showView(button.dataset.openView));
  });

  el('dashboardClass').addEventListener('change', () => {
    if (currentUser?.role === 'classTeacher') fillClassTeacherSectionControls();
    else if (currentUser?.role === 'teacher') fillSubjectTeacherSectionSelect(el('dashboardSection'), el('dashboardClass').value);
    else fillSectionSelect(el('dashboardSection'), el('dashboardClass').value, { includeAll: true });
    loadDashboard();
  });
  el('dashboardSubjectManagerClass').addEventListener('change', loadDashboardSubjectDraft);
  el('dashboardNewSubjectInput').addEventListener('keydown', event => {
    if (event.key === 'Enter') addDashboardSubject();
  });
  el('addDashboardSubjectBtn').addEventListener('click', addDashboardSubject);
  el('saveDashboardSubjectsBtn').addEventListener('click', saveDashboardSubjects);
  el('dashboardSubjectChips').addEventListener('click', event => {
    const button = event.target.closest('[data-dashboard-remove-subject]');
    if (!button || currentUser?.role !== 'admin') return;

    const className = el('dashboardSubjectManagerClass').value;
    const subjects = dashboardSubjectDrafts.get(className) || [];
    if (subjects.length <= 1) {
      toast('Each class must have at least one subject', 'error');
      return;
    }
    dashboardSubjectDrafts.set(className, subjects.filter(subject => subject !== button.dataset.dashboardRemoveSubject));
    renderDashboardSubjectChips();
  });
  el('dashboardSection').addEventListener('change', loadDashboard);
  el('dashboardClassTeacherClass').addEventListener('change', () => {
    fillSectionSelect(el('dashboardClassTeacherSection'), el('dashboardClassTeacherClass').value);
    renderDashboardClassTeacherAssignment();
  });
  el('dashboardClassTeacherSection').addEventListener('change', renderDashboardClassTeacherAssignment);
  el('dashboardSubjectAssignClass').addEventListener('change', () => {
    fillSectionSelect(el('dashboardSubjectAssignSection'), el('dashboardSubjectAssignClass').value);
    renderDashboardSubjectAssignments();
  });
  el('dashboardSubjectAssignSection').addEventListener('change', renderDashboardSubjectAssignments);
  el('dashboardTeachersClassFilter').addEventListener('change', renderDashboardTeachersList);
  el('dashboardTeacherAssignedClass').addEventListener('change', () => {
    fillTeacherPrimarySubjectSelect(el('dashboardTeacherPrimarySubject'), el('dashboardTeacherAssignedClass').value);
    fillDashboardGeneratedPasswords();
  });
  el('dashboardTeacherPrimarySubject').addEventListener('change', fillDashboardGeneratedPasswords);
  el('markClass').addEventListener('change', () => {
    if (currentUser?.role === 'teacher') {
      fillTeacherSectionAndSubject();
    } else {
      fillSectionSelect(el('markSection'), el('markClass').value);
      fillSubjectSelect(el('markSubject'), el('markClass').value);
    }
    updateMarkSchedule();
    resetMarkingPanel();
  });
  el('markSection').addEventListener('change', () => {
    if (currentUser?.role === 'teacher') fillTeacherSectionAndSubject();
    resetMarkingPanel();
  });
  el('markSubject').addEventListener('change', () => {
    el('markSubjectCode').value = subjectCode(el('markClass').value, el('markSubject').value);
    resetMarkingPanel();
  });
  el('resultClass').addEventListener('change', () => {
    fillResultsControls();
    resetResultEditor();
  });
  el('resultSection').addEventListener('change', () => {
    fillSubjectTeacherSubjectSelect(el('resultSubject'), el('resultClass').value, el('resultSection').value);
    resetResultEditor();
  });
  el('resultSubject').addEventListener('change', resetResultEditor);
  el('profileClass').addEventListener('change', () => {
    fillProfileSectionControl();
    loadClassTeacherData();
  });
  el('profileSection').addEventListener('change', loadClassTeacherData);
  el('markDate').addEventListener('change', () => {
    updateMarkSchedule();
    resetMarkingPanel();
  });
  el('filterClass').addEventListener('change', () => {
    if (currentUser?.role === 'teacher') {
      fillSubjectTeacherSectionSelect(el('filterSection'), el('filterClass').value);
      fillSubjectTeacherSubjectSelect(el('filterSubject'), el('filterClass').value, el('filterSection').value);
    } else {
      fillSectionSelect(el('filterSection'), el('filterClass').value, { includeAll: true });
      fillSubjectSelect(el('filterSubject'), el('filterClass').value, { includeAll: true });
    }
    loadRecords();
  });
  el('filterSection').addEventListener('change', () => {
    if (currentUser?.role === 'teacher') {
      fillSubjectTeacherSubjectSelect(el('filterSubject'), el('filterClass').value, el('filterSection').value);
    }
    loadRecords();
  });
  el('studentClassFilter').addEventListener('change', () => {
    if (currentUser?.role === 'classTeacher') fillClassTeacherSectionControls();
    else if (currentUser?.role === 'admin') fillSectionSelect(el('studentSectionFilter'), el('studentClassFilter').value);
    else fillSectionSelect(el('studentSectionFilter'), el('studentClassFilter').value, { includeAll: true });
    loadStudents();
  });
  el('studentSectionFilter').addEventListener('change', loadStudents);
  el('studentSearch').addEventListener('input', () => renderStudents(allStudents));
  el('reportClass').addEventListener('change', () => {
    if (currentUser?.role === 'classTeacher') fillClassTeacherSectionControls();
    else fillSectionSelect(el('reportSection'), el('reportClass').value, { includeAll: true });
    loadReports();
  });
  el('reportSection').addEventListener('change', loadReports);
  el('classTeacherClass').addEventListener('change', () => {
    if (currentUser?.role === 'classTeacher') fillClassTeacherSectionControls();
    else fillSectionSelect(el('classTeacherSection'), el('classTeacherClass').value);
  });
  el('setupClass').addEventListener('change', () => {
    fillSectionSelect(el('setupTeacherSectionFilter'), el('setupClass').value, { includeAll: true });
    loadSetup();
  });
  el('setupTeacherSectionFilter').addEventListener('change', renderTeachersList);
  el('teacherAssignedClass').addEventListener('change', () => {
    fillTeacherPrimarySubjectSelect(el('teacherPrimarySubject'), el('teacherAssignedClass').value);
  });
  el('inputClass').addEventListener('change', () => fillSectionSelect(el('inputSection'), el('inputClass').value));

  el('loadSessionBtn').addEventListener('click', loadMarkSession);
  el('saveAttendanceBtn').addEventListener('click', saveAttendance);
  el('saveResultDraftBtn').addEventListener('click', () => saveResultAssessment('draft'));
  el('finalizeResultsBtn').addEventListener('click', () => saveResultAssessment('finalized'));
  el('resultMaxMarks').addEventListener('input', updateResultScoreLimits);
  el('loadStudentDataBtn').addEventListener('click', loadClassTeacherData);
  el('closeStudentDetailBtn').addEventListener('click', closeStudentProfile);
  el('loadRecordsBtn').addEventListener('click', loadRecords);
  el('addStudentBtn').addEventListener('click', () => openStudentModal());
  el('closeStudentModalBtn').addEventListener('click', closeStudentModal);
  el('cancelStudentBtn').addEventListener('click', closeStudentModal);
  el('saveStudentBtn').addEventListener('click', saveStudent);
  el('addSubjectBtn').addEventListener('click', addSubject);
  el('newSubjectInput').addEventListener('keydown', event => {
    if (event.key === 'Enter') addSubject();
  });
  el('saveSubjectsBtn').addEventListener('click', saveSubjects);
  el('saveTimetableBtn').addEventListener('click', saveTimetable);
  el('defaultTimetableBtn').addEventListener('click', applyDefaultTimetable);
  el('saveSectionsBtn').addEventListener('click', saveSections);
  el('addSectionBtn').addEventListener('click', addSection);
  el('saveTeacherBtn').addEventListener('click', saveTeacher);
  el('saveAssignmentsBtn').addEventListener('click', saveAssignments);
  el('saveDashboardClassTeacherBtn').addEventListener('click', saveDashboardClassTeacher);
  el('saveDashboardSubjectAssignmentsBtn').addEventListener('click', saveDashboardSubjectAssignments);
  el('registerDashboardTeacherBtn').addEventListener('click', registerDashboardTeacher);
  el('generateDashboardLoginBtn').addEventListener('click', fillDashboardGeneratedPasswords);
  el('generateDashboardSubjectPasswordBtn').addEventListener('click', fillDashboardGeneratedPasswords);
  el('clearDashboardTeacherBtn').addEventListener('click', clearDashboardTeacherForm);
  el('loadClassTeacherViewBtn').addEventListener('click', loadClassTeacherView);
  el('downloadClassTeacherStudentBtn').addEventListener('click', downloadClassTeacherStudentRecord);
  el('loginBtn').addEventListener('click', loginAccount);
  el('logoutBtn').addEventListener('click', logoutAccount);
  el('loginRole').addEventListener('change', updateLoginPlaceholder);
  el('workClass').addEventListener('change', fillTeacherWorkControls);
  el('workSection').addEventListener('change', () => fillSubjectTeacherSubjectSelect(el('workSubject'), el('workClass').value, el('workSection').value));
  el('workKind').addEventListener('change', () => el('workMilestonesLabel').classList.toggle('hidden', el('workKind').value !== 'project'));
  el('publishWorkBtn').addEventListener('click', publishTeacherWork);
  el('refreshTeacherWorkBtn').addEventListener('click', loadTeacherAssignments);
  el('saveStudentProfileBtn').addEventListener('click', saveStudentProfile);
  el('studentAssignmentsList').addEventListener('click', handleStudentWorkClick);
  el('studentProjectsList').addEventListener('click', handleStudentWorkClick);
  el('teacherAssignmentsList').addEventListener('click', handleTeacherWorkClick);
  el('studentHomeNotifications').addEventListener('click', handleNotificationClick);
  el('studentLowAttendance').addEventListener('click', handleNotificationClick);

  el('todayScheduleBox').addEventListener('click', event => {
    const subject = event.target.dataset.subject;
    if (subject) {
      el('markSubject').value = subject;
      el('markSubjectCode').value = subjectCode(el('markClass').value, subject);
      resetMarkingPanel();
    }
  });

  el('markList').addEventListener('click', event => {
    const button = event.target.closest('[data-status]');
    if (!button) return;
    setStatus(button.dataset.student, button.dataset.status);
  });

  document.querySelectorAll('[data-mark-all]').forEach(button => {
    button.addEventListener('click', () => markAll(button.dataset.markAll));
  });

  el('recordsTable').addEventListener('click', event => {
    const button = event.target.closest('[data-delete-record]');
    if (button) deleteRecord(button.dataset.deleteRecord);
  });

  el('studentsTable').addEventListener('click', event => {
    const editButton = event.target.closest('[data-edit-student]');
    const deleteButton = event.target.closest('[data-delete-student]');
    if (editButton) editStudent(editButton.dataset.editStudent);
    if (deleteButton) deleteStudent(deleteButton.dataset.deleteStudent);
  });
  el('studentCards').addEventListener('click', event => {
    const card = event.target.closest('[data-student-profile]');
    if (card) openStudentProfile(card.dataset.studentProfile);
  });
  el('resultMarksList').addEventListener('input', event => {
    if (event.target.matches('[data-result-student]')) event.target.setCustomValidity('');
  });
  document.querySelector('.result-groups').addEventListener('click', event => {
    const button = event.target.closest('[data-assessment]');
    if (button) loadResultAssessment(button.dataset.assessment);
  });

  el('subjectChips').addEventListener('click', event => {
    const button = event.target.closest('[data-remove-subject]');
    if (!button) return;
    setupSubjects = setupSubjects.filter(subject => subject !== button.dataset.removeSubject);
    renderSubjectChips();
    renderTimetableEditor();
  });

  el('timetableEditor').addEventListener('input', updateSlotFromEvent);
  el('timetableEditor').addEventListener('change', updateSlotFromEvent);
  el('timetableEditor').addEventListener('click', event => {
    const deleteButton = event.target.closest('[data-delete-slot]');
    const addButton = event.target.closest('[data-add-slot]');
    if (deleteButton) {
      const { day, index } = deleteButton.dataset;
      setupTimetable[day].splice(Number(index), 1);
      renumberDay(day);
      renderTimetableEditor();
    }
    if (addButton) {
      addSlot(addButton.dataset.addSlot);
    }
  });

  el('sectionEditor').addEventListener('input', updateSectionFromEvent);
  el('sectionEditor').addEventListener('change', updateSectionFromEvent);
  el('sectionEditor').addEventListener('click', event => {
    const button = event.target.closest('[data-delete-section]');
    if (!button) return;
    setupSections.splice(Number(button.dataset.deleteSection), 1);
    renderSectionEditor();
    renderAssignmentEditor();
  });

  el('teachersList').addEventListener('click', event => {
    const editButton = event.target.closest('[data-edit-teacher]');
    const deleteButton = event.target.closest('[data-delete-teacher]');
    if (editButton) editTeacher(editButton.dataset.editTeacher);
    if (deleteButton) deleteTeacher(deleteButton.dataset.deleteTeacher);
  });

  el('dashboardTeachersList').addEventListener('click', event => {
    const editButton = event.target.closest('[data-dashboard-edit-teacher]');
    if (editButton) editDashboardTeacher(editButton.dataset.dashboardEditTeacher);
  });

  el('assignmentEditor').addEventListener('change', event => {
    const target = event.target;
    if (!target.dataset.assignmentField) return;
    const index = Number(target.dataset.assignmentIndex);
    setupAssignments[index][target.dataset.assignmentField] = target.value;
  });
}

async function init() {
  el('topDate').textContent = new Date().toLocaleDateString('en-IN', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });
  el('markDate').value = todayLocalISO();
  el('filterDate').value = todayLocalISO();
  el('classTeacherDate').value = todayLocalISO();

  bindEvents();
  updateLoginPlaceholder();
  await checkDB();
  const savedUser = sessionStorage.getItem('studentTrackUser');
  if (savedUser) {
    try {
      currentUser = JSON.parse(savedUser);
      if (currentUser.role !== 'student') await loadClassConfigs();
      if (currentUser.role === 'admin') await loadTeachers();
      el('loginState').textContent = `${currentUser.role}: ${currentUser.name}`;
      el('logoutBtn').classList.remove('hidden');
      applyRoleAccess();
    } catch {
      currentUser = null;
      sessionStorage.removeItem('studentTrackUser');
      applyRoleAccess();
    }
  } else {
    applyRoleAccess();
  }
  setInterval(checkDB, 30000);
}

async function checkDB() {
  try {
    const response = await request('/api/health');
    const connected = response.db === 'connected';
    el('dbDot').className = `db-dot ${connected ? 'connected' : 'disconnected'}`;
    el('dbStatusText').textContent = connected ? 'MongoDB Connected' : 'Database Disconnected';
  } catch {
    el('dbDot').className = 'db-dot disconnected';
    el('dbStatusText').textContent = 'Server Offline';
  }
}

async function loginAccount() {
  try {
    const response = await request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        role: el('loginRole').value,
        email: el('loginEmail').value.trim(),
        password: el('loginPassword').value.trim()
      })
    });
    resetResultEditor();
    classTeacherStudents = [];
    studentPortalData = null;
    studentAssignments = [];
    teacherAssignments = [];
    el('studentCards').innerHTML = '';
    el('studentLoginCredentials').innerHTML = '';
    closeStudentProfile();
    classConfigs = [];
    classMap = new Map();
    teachers = [];
    currentUser = response.data;
    if (currentUser.role !== 'student') await loadClassConfigs();
    if (currentUser.role === 'admin') await loadTeachers();
    sessionStorage.setItem('studentTrackUser', JSON.stringify(currentUser));
    el('loginState').textContent = `${currentUser.role}: ${currentUser.name}`;
    el('logoutBtn').classList.remove('hidden');
    if (currentUser.role === 'teacher' && currentUser.attendancePassword) {
      el('markTeacherPassword').value = currentUser.attendancePassword;
      el('classTeacherPassword').value = currentUser.attendancePassword;
    }
    if (currentUser.role === 'classTeacher' && currentUser.attendancePassword) {
      el('classTeacherPassword').value = currentUser.attendancePassword;
    }
    applyRoleAccess();
    toast(response.message, 'success');
  } catch (err) {
    toast(err.message, 'error');
  }
}

function logoutAccount() {
  resetResultEditor();
  classTeacherStudents = [];
  el('studentCards').innerHTML = '';
  el('studentLoginCredentials').innerHTML = '';
  closeStudentProfile();
  currentUser = null;
  el('loginEmail').value = '';
  el('loginPassword').value = '';
  el('loginState').textContent = 'Not logged in';
  el('logoutBtn').classList.add('hidden');
  sessionStorage.removeItem('studentTrackUser');
  studentPortalData = null;
  studentAssignments = [];
  teacherAssignments = [];
  applyRoleAccess();
}

function updateLoginPlaceholder() {
  const role = el('loginRole').value;
  el('loginEmail').placeholder = role === 'student' ? 'Student ID/USN or email' : role === 'admin' ? 'admin' : 'Teacher email';
}

function applyRoleAccess() {
  el('adminSubjectManagementPanel').classList.add('hidden');
  el('adminClassTeacherPanel').classList.add('hidden');
  el('adminTeacherRegisterPanel').classList.add('hidden');
  el('adminTeachersListPanel').classList.add('hidden');
  el('adminSubjectAssignmentPanel').classList.add('hidden');

  if (!currentUser) {
    document.body.classList.add('locked');
    setNavVisibility([]);
    return;
  }

  document.body.classList.remove('locked');
  hydrateSelects();

  if (currentUser.role === 'admin') {
    setNavVisibility(['dashboard', 'records', 'students', 'reports', 'setup']);
    setSelectOptions(el('studentClassFilter'), classConfigs.map(config => ({ value: config.className, label: config.className })));
    fillSectionSelect(el('studentSectionFilter'), el('studentClassFilter').value);
    fillAdminAssignmentControls();
    showView('dashboard');
    loadDashboard();
    loadStudents();
    loadSetup();
    return;
  }

  if (currentUser.role === 'teacher') {
    const assignments = subjectTeacherAssignments();
    setNavVisibility(['dashboard', 'mark', 'results-entry', 'records', 'teacher-work']);
    const classOptions = uniqueOptions(assignments, item => ({ value: item.className, label: item.className }));
    setSelectOptions(el('markClass'), classOptions);
    fillTeacherSectionAndSubject();
    setSelectOptions(el('dashboardClass'), classOptions);
    fillSubjectTeacherSectionSelect(el('dashboardSection'), el('dashboardClass').value);
    setSelectOptions(el('filterClass'), classOptions);
    fillSubjectTeacherSectionSelect(el('filterSection'), el('filterClass').value);
    fillSubjectTeacherSubjectSelect(el('filterSubject'), el('filterClass').value, el('filterSection').value);
    fillResultsControls();
    fillTeacherWorkControls();
    el('markTeacherPassword').value = currentUser.attendancePassword || '';
    showView('mark');
    updateMarkSchedule();
    return;
  }

  if (currentUser.role === 'classTeacher') {
    const sections = classTeacherSections();
    setNavVisibility(['dashboard', 'students', 'reports', 'class-data']);
    const classOptions = uniqueOptions(sections, item => ({ value: item.className, label: item.className }));
    setSelectOptions(el('studentClassFilter'), classOptions);
    setSelectOptions(el('dashboardClass'), classOptions);
    setSelectOptions(el('reportClass'), classOptions);
    setSelectOptions(el('classTeacherClass'), classOptions);
    setSelectOptions(el('profileClass'), classOptions);
    fillClassTeacherSectionControls();
    el('classTeacherPassword').value = currentUser.attendancePassword || '';
    showView('class-data');
    loadStudents();
    loadReports();
  }

  if (currentUser.role === 'student') {
    setNavVisibility(['student-home', 'student-profile', 'student-attendance', 'student-academics', 'student-assignments', 'student-projects']);
    showView('student-home');
  }
}

function fillTeacherSectionAndSubject() {
  const className = el('markClass').value;
  const assignments = subjectTeacherAssignments().filter(item => item.className === className);
  const sectionOptions = uniqueOptions(assignments, item => ({ value: item.section, label: item.section }));
  setSelectOptions(el('markSection'), sectionOptions);
  const section = el('markSection').value;
  const subjectOptions = assignments
    .filter(item => item.section === section)
    .map(item => ({ value: item.subject, label: item.subject }));
  setSelectOptions(el('markSubject'), subjectOptions);
  el('markSubjectCode').value = subjectCode(className, el('markSubject').value);
}

function fillSubjectTeacherSectionSelect(select, className, includeAll = false) {
  const assignments = subjectTeacherAssignments().filter(item => !className || item.className === className);
  const options = includeAll ? [{ value: '', label: 'Assigned Sections' }] : [];
  options.push(...uniqueOptions(assignments, item => ({ value: item.section, label: item.section })));
  setSelectOptions(select, options);
}

function fillSubjectTeacherSubjectSelect(select, className, section, includeAll = false) {
  const assignments = assignedTeacherSubjects(className, section);
  const options = includeAll ? [{ value: '', label: 'Assigned Subjects' }] : [];
  options.push(...uniqueOptions(assignments, item => ({ value: item.subject, label: item.subject })));
  setSelectOptions(select, options);
}

function fillResultsControls() {
  if (currentUser?.role !== 'teacher') return;
  const assignments = subjectTeacherAssignments();
  const classOptions = uniqueOptions(assignments, item => ({ value: item.className, label: item.className }));
  setSelectOptions(el('resultClass'), classOptions);
  fillSubjectTeacherSectionSelect(el('resultSection'), el('resultClass').value);
  fillSubjectTeacherSubjectSelect(el('resultSubject'), el('resultClass').value, el('resultSection').value);
}

function fillProfileSectionControl() {
  const sections = classTeacherSections().filter(item => item.className === el('profileClass').value);
  setSelectOptions(el('profileSection'), uniqueOptions(sections, item => ({ value: item.section, label: item.section })));
}

function fillTeacherWorkControls() {
  if (currentUser?.role !== 'teacher') return;
  const assignments = subjectTeacherAssignments();
  const options = uniqueOptions(assignments, item => ({ value: item.className, label: item.className }));
  setSelectOptions(el('workClass'), options);
  fillSubjectTeacherSectionSelect(el('workSection'), el('workClass').value);
  fillSubjectTeacherSubjectSelect(el('workSubject'), el('workClass').value, el('workSection').value);
}

function fillClassTeacherSectionControls() {
  const sections = classTeacherSections();
  ['studentClassFilter', 'dashboardClass', 'reportClass', 'classTeacherClass', 'profileClass'].forEach(classSelectId => {
    const sectionSelectId = {
      studentClassFilter: 'studentSectionFilter',
      dashboardClass: 'dashboardSection',
      reportClass: 'reportSection',
      classTeacherClass: 'classTeacherSection',
      profileClass: 'profileSection'
    }[classSelectId];
    const className = el(classSelectId).value;
    const options = sections
      .filter(item => item.className === className)
      .map(item => ({ value: item.section, label: item.section }));
    setSelectOptions(el(sectionSelectId), options);
  });
}

function fillAdminAssignmentControls() {
  if (currentUser?.role !== 'admin') return;
  el('adminSubjectManagementPanel').classList.remove('hidden');
  el('adminClassTeacherPanel').classList.remove('hidden');
  el('adminTeacherRegisterPanel').classList.remove('hidden');
  el('adminTeachersListPanel').classList.remove('hidden');
  el('adminSubjectAssignmentPanel').classList.remove('hidden');

  fillClassSelect(el('dashboardClassTeacherClass'), {
    selected: el('dashboardClassTeacherClass').value || el('dashboardClass').value
  });
  fillSectionSelect(el('dashboardClassTeacherSection'), el('dashboardClassTeacherClass').value, {
    selected: el('dashboardClassTeacherSection').value || el('dashboardSection').value
  });

  fillClassSelect(el('dashboardSubjectAssignClass'), {
    selected: el('dashboardSubjectAssignClass').value || el('dashboardClassTeacherClass').value
  });
  fillSectionSelect(el('dashboardSubjectAssignSection'), el('dashboardSubjectAssignClass').value, {
    selected: el('dashboardSubjectAssignSection').value || el('dashboardClassTeacherSection').value
  });
  fillClassSelect(el('dashboardTeacherAssignedClass'), {
    selected: el('dashboardTeacherAssignedClass').value || el('dashboardSubjectAssignClass').value
  });
  fillTeacherPrimarySubjectSelect(
    el('dashboardTeacherPrimarySubject'),
    el('dashboardTeacherAssignedClass').value,
    el('dashboardTeacherPrimarySubject').value
  );
  fillClassSelect(el('dashboardTeachersClassFilter'), {
    includeAll: true,
    selected: el('dashboardTeachersClassFilter').value
  });
  fillClassSelect(el('dashboardSubjectManagerClass'), {
    selected: el('dashboardSubjectManagerClass').value || el('dashboardClass').value
  });

  loadDashboardSubjectDraft();
  renderDashboardClassTeacherAssignment();
  renderDashboardSubjectAssignments();
  renderDashboardTeachersList();
}

function renderDashboardClassTeacherAssignment() {
  if (currentUser?.role !== 'admin') return;
  const className = el('dashboardClassTeacherClass').value;
  const sectionName = el('dashboardClassTeacherSection').value;
  const config = classConfig(className);
  const section = config?.sections?.find(item => item.name === sectionName);

  if (!config || !section) {
    el('dashboardClassTeacherSelect').innerHTML = teacherOptions('', className);
    return;
  }

  el('dashboardClassTeacherSelect').innerHTML = teacherOptions(teacherId(section.classTeacher) || '', className);
}

function renderDashboardSubjectAssignments() {
  if (currentUser?.role !== 'admin') return;
  const className = el('dashboardSubjectAssignClass').value;
  const sectionName = el('dashboardSubjectAssignSection').value;
  const config = classConfig(className);
  const section = config?.sections?.find(item => item.name === sectionName);

  if (!config || !section) {
    el('dashboardSubjectAssignments').innerHTML = '<div class="empty-state">Select class and section.</div>';
    return;
  }

  const assignments = config.subjectAssignments || [];
  el('dashboardSubjectAssignments').innerHTML = (config.subjects || []).map(subject => {
    const assignment = assignments.find(item => item.section === sectionName && item.subject === subject);
    const assignedTeacherId = teacherId(assignment?.teacher) || '';
    const selectedTeacher = isEligibleSubjectTeacher(assignedTeacherId, className, subject) ? assignedTeacherId : '';
    return `
      <div class="assignment-row">
        <strong>Sec ${escapeHtml(sectionName)}</strong>
        <span>${escapeHtml(subject)}</span>
        <select data-dashboard-assignment-subject="${escapeHtml(subject)}">${teacherOptions(selectedTeacher, className, subject)}</select>
        <span class="code-pill">${escapeHtml(subjectCode(className, subject))}</span>
        <span class="muted">${escapeHtml(selectedTeacher ? teacherName(selectedTeacher) : 'No matching teacher assigned')}</span>
      </div>
    `;
  }).join('') || '<div class="empty-state">No subjects configured.</div>';
}

async function saveDashboardClassTeacher() {
  if (currentUser?.role !== 'admin') {
    toast('Only admin can assign class teachers', 'error');
    return;
  }

  const className = el('dashboardClassTeacherClass').value;
  const sectionName = el('dashboardClassTeacherSection').value;
  const config = classConfig(className);
  if (!config || !sectionName) {
    toast('Select class and section first', 'error');
    return;
  }

  const sections = (config.sections || []).map(section => ({
    name: section.name,
    studentLimit: section.studentLimit,
    classTeacher: section.name === sectionName
      ? el('dashboardClassTeacherSelect').value || null
      : teacherId(section.classTeacher) || null
  }));

  try {
    const response = await request(`/api/classes/${encodeURIComponent(className)}/sections`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sections })
    });
    updateClassConfig(response.data);
    await loadClassConfigs();
    fillAdminAssignmentControls();
    if (el('setupClass').value === className) await loadSetup();
    toast('Class teacher assignment saved', 'success');
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function saveDashboardSubjectAssignments() {
  if (currentUser?.role !== 'admin') {
    toast('Only admin can assign subject teachers', 'error');
    return;
  }

  const className = el('dashboardSubjectAssignClass').value;
  const sectionName = el('dashboardSubjectAssignSection').value;
  const config = classConfig(className);
  if (!config || !sectionName) {
    toast('Select class and section first', 'error');
    return;
  }

  const untouchedAssignments = (config.subjectAssignments || [])
    .filter(item => item.section !== sectionName && isEligibleSubjectTeacher(teacherId(item.teacher), className, item.subject))
    .map(item => ({
      section: item.section,
      subject: item.subject,
      teacher: teacherId(item.teacher)
    }))
    .filter(item => item.teacher);

  const sectionAssignments = [...document.querySelectorAll('[data-dashboard-assignment-subject]')]
    .map(select => ({
      section: sectionName,
      subject: select.dataset.dashboardAssignmentSubject,
      teacher: select.value
    }))
    .filter(item => item.teacher);

  try {
    const response = await request(`/api/classes/${encodeURIComponent(className)}/assignments`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ assignments: [...untouchedAssignments, ...sectionAssignments] })
    });
    updateClassConfig(response.data);
    await loadClassConfigs();
    fillAdminAssignmentControls();
    if (el('setupClass').value === className) await loadSetup();
    toast('Subject teacher assignments saved', 'success');
  } catch (err) {
    toast(err.message, 'error');
  }
}

function fillDashboardGeneratedPasswords() {
  const className = el('dashboardTeacherAssignedClass').value;
  const subject = el('dashboardTeacherPrimarySubject').value;
  const passwords = teacherPasswordPair(className, subject);
  el('dashboardTeacherLoginPassword').value = passwords.loginPassword;
  el('dashboardTeacherAttendancePassword').value = passwords.attendancePassword;
}

function renderDashboardTeachersList() {
  if (currentUser?.role !== 'admin') return;
  if (!teachers.length) {
    el('dashboardTeachersList').innerHTML = '<div class="empty-state">No teachers registered yet.</div>';
    return;
  }

  const selectedClass = el('dashboardTeachersClassFilter').value;
  const visibleTeachers = selectedClass
    ? teachers.filter(teacher => teacher.assignedClass === selectedClass)
    : teachers;
  if (!visibleTeachers.length) {
    el('dashboardTeachersList').innerHTML = `<div class="empty-state">No teachers registered for ${escapeHtml(selectedClass)}.</div>`;
    return;
  }

  el('dashboardTeachersList').innerHTML = visibleTeachers.map(teacher => `
    <div class="teacher-row">
      <div>
        <strong>${escapeHtml(teacher.name)}</strong><br />
        <span class="muted">${escapeHtml(teacher.email)}</span>
      </div>
      <div>
        <span class="code-pill">${escapeHtml(teacher.assignedClass || 'No class')}</span>
        <span class="code-pill">${escapeHtml(teacher.primarySubject || 'No subject')}</span>
      </div>
      <div>
        <span class="muted">Login: ${escapeHtml(teacher.loginPassword)}</span><br />
        <span class="muted">Subject: ${escapeHtml(teacher.attendancePassword)}</span>
      </div>
      <button class="btn secondary small" data-dashboard-edit-teacher="${escapeHtml(teacher._id)}">Edit</button>
    </div>
  `).join('');
}

function loadDashboardSubjectDraft() {
  if (currentUser?.role !== 'admin') return;
  const className = el('dashboardSubjectManagerClass').value;
  if (!className) {
    el('dashboardSubjectChips').innerHTML = '<div class="empty-state">Select a class to manage its subjects.</div>';
    return;
  }

  if (!dashboardSubjectDrafts.has(className)) {
    dashboardSubjectDrafts.set(className, [...(classConfig(className)?.subjects || [])]);
  }
  renderDashboardSubjectChips();
}

function renderDashboardSubjectChips() {
  const className = el('dashboardSubjectManagerClass').value;
  const subjects = dashboardSubjectDrafts.get(className) || [];
  if (!subjects.length) {
    el('dashboardSubjectChips').innerHTML = '<div class="empty-state">No subjects added for this class.</div>';
    return;
  }

  el('dashboardSubjectChips').innerHTML = subjects.map(subject => {
    const code = subjectCode(className, subject);
    return `
      <div class="chip">
        <span>${escapeHtml(subject)}${code ? ` <span class="code-pill">${escapeHtml(code)}</span>` : ''}</span>
        <button type="button" data-dashboard-remove-subject="${escapeHtml(subject)}" aria-label="Remove ${escapeHtml(subject)} from ${escapeHtml(className)}">x</button>
      </div>
    `;
  }).join('');
}

function addDashboardSubject() {
  if (currentUser?.role !== 'admin') return;
  const className = el('dashboardSubjectManagerClass').value;
  const subject = el('dashboardNewSubjectInput').value.trim();
  if (!className) {
    toast('Select a class first', 'error');
    return;
  }
  if (!subject) {
    toast('Enter a subject name', 'error');
    return;
  }

  const subjects = dashboardSubjectDrafts.get(className) || [];
  if (subjects.some(existing => existing.toLowerCase() === subject.toLowerCase())) {
    toast('This subject is already in the selected class', 'error');
    return;
  }
  dashboardSubjectDrafts.set(className, [...subjects, subject]);
  el('dashboardNewSubjectInput').value = '';
  renderDashboardSubjectChips();
}

async function saveDashboardSubjects() {
  if (currentUser?.role !== 'admin') {
    toast('Only admin can manage class subjects', 'error');
    return;
  }
  const className = el('dashboardSubjectManagerClass').value;
  const subjects = dashboardSubjectDrafts.get(className) || [];
  if (!className) {
    toast('Select a class first', 'error');
    return;
  }
  if (!subjects.length) {
    toast('Each class must have at least one subject', 'error');
    return;
  }

  try {
    const response = await request(`/api/classes/${encodeURIComponent(className)}/subjects`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subjects })
    });
    updateClassConfig(response.data);
    dashboardSubjectDrafts.set(className, [...response.data.subjects]);
    hydrateSelects();
    fillAdminAssignmentControls();
    if (el('setupClass').value === className) await loadSetup();
    await loadDashboard();
    toast(`Subjects saved for ${className}`, 'success');
  } catch (err) {
    toast(err.message, 'error');
  }
}

function editDashboardTeacher(id) {
  const teacher = teachers.find(item => item._id === id);
  if (!teacher) return;
  el('dashboardTeacherId').value = teacher._id;
  el('dashboardTeacherName').value = teacher.name;
  el('dashboardTeacherEmail').value = teacher.email;
  el('dashboardTeacherPhone').value = teacher.phone || '';
  fillClassSelect(el('dashboardTeacherAssignedClass'), { selected: teacher.assignedClass || '' });
  fillTeacherPrimarySubjectSelect(el('dashboardTeacherPrimarySubject'), el('dashboardTeacherAssignedClass').value, teacher.primarySubject || '');
  el('dashboardTeacherLoginPassword').value = teacher.loginPassword;
  el('dashboardTeacherAttendancePassword').value = teacher.attendancePassword;
  el('registerDashboardTeacherBtn').textContent = 'Update Teacher';
  el('dashboardTeacherCredentials').innerHTML = '';
  el('adminTeacherRegisterPanel').scrollIntoView({ behavior: 'smooth', block: 'start' });
  el('dashboardTeacherName').focus({ preventScroll: true });
}

function clearDashboardTeacherForm() {
  [
    'dashboardTeacherId',
    'dashboardTeacherName',
    'dashboardTeacherEmail',
    'dashboardTeacherPhone',
    'dashboardTeacherLoginPassword',
    'dashboardTeacherAttendancePassword'
  ].forEach(id => {
    el(id).value = '';
  });
  fillClassSelect(el('dashboardTeacherAssignedClass'));
  fillTeacherPrimarySubjectSelect(el('dashboardTeacherPrimarySubject'), el('dashboardTeacherAssignedClass').value);
  el('registerDashboardTeacherBtn').textContent = 'Register Teacher';
  el('dashboardTeacherCredentials').innerHTML = '';
}

async function registerDashboardTeacher() {
  if (currentUser?.role !== 'admin') {
    toast('Only admin can register teachers', 'error');
    return;
  }

  const generated = teacherPasswordPair(el('dashboardTeacherAssignedClass').value, el('dashboardTeacherPrimarySubject').value);
  const loginPassword = el('dashboardTeacherLoginPassword').value.trim() || generated.loginPassword;
  const attendancePassword = el('dashboardTeacherAttendancePassword').value.trim() || generated.attendancePassword;
  const teacherIdValue = el('dashboardTeacherId').value;
  const payload = {
    name: el('dashboardTeacherName').value.trim(),
    email: el('dashboardTeacherEmail').value.trim(),
    phone: el('dashboardTeacherPhone').value.trim(),
    assignedClass: el('dashboardTeacherAssignedClass').value,
    primarySubject: el('dashboardTeacherPrimarySubject').value,
    loginPassword,
    attendancePassword
  };

  if (!payload.name || !payload.email || !payload.assignedClass || !payload.primarySubject) {
    toast('Teacher name, email, class and subject are required', 'error');
    return;
  }

  const limitMessage = teacherCombinationLimitMessage(payload, teacherIdValue);
  if (limitMessage) {
    toast(limitMessage, 'error');
    return;
  }

  try {
    const response = await request(teacherIdValue ? `/api/teachers/${teacherIdValue}` : '/api/teachers', {
      method: teacherIdValue ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    await loadTeachers();
    const credentials = response.data;
    clearDashboardTeacherForm();
    el('dashboardTeacherCredentials').innerHTML = `
      <span class="soft-label">Last registered:</span>
      <span class="code-pill">${escapeHtml(credentials.email)}</span>
      <span class="code-pill">Login: ${escapeHtml(credentials.loginPassword)}</span>
      <span class="code-pill">Subject: ${escapeHtml(credentials.attendancePassword)}</span>
    `;
    fillAdminAssignmentControls();
    if (currentUser?.role === 'admin') await loadSetup();
    toast(`Teacher saved. Login: ${response.data.loginPassword} | Subject password: ${response.data.attendancePassword}`, 'success');
  } catch (err) {
    toast(err.message, 'error');
  }
}

function showView(name) {
  if (!currentUser || !allowedViews.includes(name)) {
    const fallbackView = allowedViews[0];
    if (!fallbackView) return;
    showView(fallbackView);
    return;
  }

  document.querySelectorAll('.view').forEach(view => view.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(item => item.classList.remove('active'));
  el(`view-${name}`).classList.add('active');
  document.querySelector(`[data-view="${name}"]`)?.classList.add('active');

  const labels = {
    dashboard: 'Dashboard',
    mark: 'Mark Attendance',
    'results-entry': 'Results Management',
    records: 'Records',
    students: 'Students',
    'class-data': 'Student Data',
    'teacher-work': 'Assignments and Projects',
    'student-home': 'My Dashboard',
    'student-profile': 'My Profile',
    'student-attendance': 'My Attendance',
    'student-academics': 'My Academics',
    'student-assignments': 'My Assignments',
    'student-projects': 'My Projects',
    reports: 'Reports',
    setup: 'Academic Setup'
  };
  el('pageTitle').textContent = labels[name];

  if (name === 'dashboard') loadDashboard();
  if (name === 'records') loadRecords();
  if (name === 'students') loadStudents();
  if (name === 'reports') loadReports();
  if (name === 'setup') loadSetup();
  if (name === 'class-data') loadClassTeacherData();
  if (name === 'teacher-work') loadTeacherAssignments();
  if (name.startsWith('student-')) loadStudentPortalData();
}

async function loadDashboard() {
  const className = el('dashboardClass').value;
  const section = el('dashboardSection').value;
  const params = new URLSearchParams();
  if (className) params.set('className', className);
  if (section) params.set('section', section);
  const date = todayLocalISO();
  const recentParams = new URLSearchParams({ date });
  if (className) recentParams.set('className', className);
  if (section) recentParams.set('section', section);

  try {
    const [stats, recent] = await Promise.all([
      request(`/api/attendance/stats/overview?${params.toString()}`),
      request(`/api/attendance?${recentParams.toString()}`)
    ]);

    el('statStudents').textContent = stats.data.studentCount;
    const todayRecords = recent.data || [];
    el('statPresent').textContent = todayRecords.filter(row => row.status === 'present').length;
    el('statAbsent').textContent = todayRecords.filter(row => row.status === 'absent').length;
    el('statLate').textContent = todayRecords.filter(row => row.status === 'late').length;

    renderTrend(stats.data.trend || []);
    renderRecentRecords(todayRecords);
    await renderDashboardTimetable(className);
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function renderDashboardTimetable(className) {
  if (!className) {
    el('dashboardTimetableDay').textContent = '';
    el('dashboardTimetable').innerHTML = '<div class="empty-state">Select a class to see today timetable.</div>';
    return;
  }

  try {
    const response = await request(`/api/classes/${encodeURIComponent(className)}/today?date=${todayLocalISO()}`);
    const { dayKey, slots } = response.data;
    el('dashboardTimetableDay').textContent = DAY_LABELS[dayKey] || dayKey;
    el('dashboardTimetable').innerHTML = renderScheduleSlots(slots, false);
  } catch (err) {
    el('dashboardTimetable').innerHTML = `<div class="empty-state">${escapeHtml(err.message)}</div>`;
  }
}

function renderTrend(trend) {
  if (!trend.length) {
    el('trendChart').innerHTML = '<div class="empty-state">No trend data yet.</div>';
    return;
  }

  el('trendChart').innerHTML = trend.map(point => {
    const percent = point.total ? Math.round((point.present / point.total) * 100) : 0;
    const height = Math.max(6, percent * 1.35);
    const day = new Date(`${point.date}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short' });
    return `
      <div class="chart-col">
        <div class="chart-bar" style="height:${height}px" title="${escapeHtml(point.present)}/${escapeHtml(point.total)}"></div>
        <span>${escapeHtml(day)}</span>
      </div>
    `;
  }).join('');
}

function renderRecentRecords(records) {
  if (!records.length) {
    el('recentRecords').innerHTML = '<div class="empty-state">No attendance records for today.</div>';
    return;
  }

  el('recentRecords').innerHTML = `
    <table>
      <thead><tr><th>Student</th><th>Class</th><th>Subject</th><th>Status</th><th>Time</th></tr></thead>
      <tbody>
        ${records.slice(0, 8).map(record => `
          <tr>
            <td><strong>${escapeHtml(record.student?.name || 'N/A')}</strong><br><span class="muted">${escapeHtml(record.student?.studentId || '')}</span></td>
            <td>${escapeHtml(record.student?.class || '-')}</td>
            <td>${escapeHtml(record.subject)}</td>
            <td>${statusBadge(record.status)}</td>
            <td>${escapeHtml(new Date(record.createdAt).toLocaleTimeString('en-IN'))}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

function renderScheduleSlots(slots, interactive) {
  if (!slots || !slots.length) return '<div class="empty-state">No classes scheduled for this day.</div>';

  return slots.map(slot => `
    <div class="schedule-item">
      <span class="schedule-time">${escapeHtml(slot.startTime)} - ${escapeHtml(slot.endTime)}</span>
      <span class="schedule-subject">${escapeHtml(slot.subject)}</span>
      ${interactive ? `<button class="btn secondary small" data-subject="${escapeHtml(slot.subject)}">Use</button>` : `<span class="soft-label">P${escapeHtml(slot.period)}</span>`}
    </div>
  `).join('');
}

async function updateMarkSchedule() {
  const className = el('markClass').value;
  const date = el('markDate').value || todayLocalISO();
  if (currentUser?.role === 'teacher') {
    fillTeacherSectionAndSubject();
  } else {
    fillSubjectSelect(el('markSubject'), className, { selected: el('markSubject').value });
  }
  el('markSubjectCode').value = subjectCode(className, el('markSubject').value);

  if (!className) {
    el('todayScheduleBox').innerHTML = '<div class="empty-state">Select class to view scheduled subjects.</div>';
    return;
  }

  try {
    const response = await request(`/api/classes/${encodeURIComponent(className)}/today?date=${date}`);
    const section = el('markSection').value;
    const slots = currentUser?.role === 'teacher'
      ? response.data.slots.filter(slot => assignedTeacherSubjects(className, section).some(item => item.subject === slot.subject))
      : response.data.slots;
    el('todayScheduleBox').innerHTML = renderScheduleSlots(slots, true);
  } catch (err) {
    el('todayScheduleBox').innerHTML = `<div class="empty-state">${escapeHtml(err.message)}</div>`;
  }
}

function resetMarkingPanel() {
  markRows = [];
  markData = {};
  markSessionReadOnly = false;
  el('markingPanel').classList.add('hidden');
  el('saveAttendanceBtn').disabled = false;
  document.querySelectorAll('[data-mark-all]').forEach(button => {
    button.disabled = false;
  });
  el('markList').innerHTML = '';
}

async function loadMarkSession() {
  if (currentUser?.role === 'admin') {
    toast('Admin can manage setup, but cannot mark attendance', 'error');
    return;
  }
  if (currentUser?.role !== 'teacher') {
    toast('Only assigned subject teachers can mark attendance', 'error');
    return;
  }
  const date = el('markDate').value;
  const className = el('markClass').value;
  const section = el('markSection').value;
  const subject = el('markSubject').value;
  const subjectCodeValue = el('markSubjectCode').value.trim();
  const password = el('markTeacherPassword').value.trim();

  if (!date || !className || !section || !subject || !subjectCodeValue || !password) {
    toast('Please select date, class, section, subject, subject code and teacher password', 'error');
    return;
  }

  try {
    const params = new URLSearchParams({ date, className, section, subject, subjectCode: subjectCodeValue, password });
    const response = await request(`/api/attendance/session?${params.toString()}`);
    markRows = response.data || [];
    markSessionReadOnly = Boolean(response.readOnly);
    markData = {};
    markRows.forEach(row => {
      if (row.status) markData[row.student._id] = row.status;
    });

    el('markingPanel').classList.remove('hidden');
    el('markSessionTitle').textContent = `${className} ${section} - ${subject}`;
    el('markSessionMeta').textContent = `${date} | ${markRows.length} students | Teacher: ${response.teacher?.name || 'Verified'}${markSessionReadOnly ? ' | View only' : ''}`;
    el('saveAttendanceBtn').disabled = markSessionReadOnly;
    document.querySelectorAll('[data-mark-all]').forEach(button => {
      button.disabled = markSessionReadOnly;
    });
    renderMarkRows();
  } catch (err) {
    toast(err.message, 'error');
  }
}

function renderMarkRows() {
  if (!markRows.length) {
    el('markList').innerHTML = '<div class="empty-state">No students found in this class. Add students first.</div>';
    return;
  }

  el('markList').innerHTML = markRows.map(row => {
    const student = row.student;
    const status = markData[student._id] || '';
    return `
      <div class="attendance-row ${escapeHtml(status)}" data-row-student="${escapeHtml(student._id)}">
        <div class="roll">#${escapeHtml(student.rollNumber)}</div>
        <div class="student-line">
          <strong>${escapeHtml(student.name)}</strong>
          <span>${escapeHtml(student.studentId)} | ${escapeHtml(student.class)}</span>
        </div>
        <div class="status-buttons">
          ${statusButton(student._id, 'present', 'P', status)}
          ${statusButton(student._id, 'absent', 'A', status)}
          ${statusButton(student._id, 'late', 'L', status)}
        </div>
        <div>${status ? statusBadge(status) : '<span class="soft-label">Pending</span>'}</div>
      </div>
    `;
  }).join('');
}

function statusButton(studentId, status, label, selected) {
  return `<button class="status-btn ${selected === status ? `selected ${status}` : ''}" data-student="${escapeHtml(studentId)}" data-status="${status}" ${markSessionReadOnly ? 'disabled' : ''}>${label}</button>`;
}

function statusBadge(status) {
  return `<span class="badge ${escapeHtml(status)}">${escapeHtml(status)}</span>`;
}

function setStatus(studentId, status) {
  if (markSessionReadOnly) return;
  markData[studentId] = status;
  renderMarkRows();
}

function markAll(status) {
  if (markSessionReadOnly) return;
  markRows.forEach(row => {
    markData[row.student._id] = status;
  });
  renderMarkRows();
}

async function saveAttendance() {
  if (markSessionReadOnly || el('markDate').value !== todayLocalISO()) {
    toast('Only current date attendance can be changed', 'error');
    return;
  }
  const date = el('markDate').value;
  const className = el('markClass').value;
  const section = el('markSection').value;
  const subject = el('markSubject').value;
  const subjectCodeValue = el('markSubjectCode').value.trim();
  const password = el('markTeacherPassword').value.trim();
  const records = Object.entries(markData).map(([student, status]) => ({
    student,
    date,
    subject,
    status
  }));

  if (!records.length) {
    toast('Mark at least one student before saving', 'error');
    return;
  }

  try {
    const response = await request('/api/attendance/bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ records, className, section, subject, subjectCode: subjectCodeValue, password })
    });
    toast(response.message, 'success');
    await Promise.all([loadDashboard(), loadRecords()]);
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function loadRecords() {
  const params = new URLSearchParams();
  if (el('filterDate').value) params.set('date', el('filterDate').value);
  if (el('filterClass').value) params.set('className', el('filterClass').value);
  if (el('filterSection').value) params.set('section', el('filterSection').value);
  if (el('filterSubject').value) params.set('subject', el('filterSubject').value);
  if (el('filterStatus').value) params.set('status', el('filterStatus').value);

  try {
    const response = await request(`/api/attendance?${params.toString()}`);
    renderRecords(response.data || []);
  } catch (err) {
    toast(err.message, 'error');
  }
}

function renderRecords(records) {
  if (!records.length) {
    el('recordsTable').innerHTML = '<div class="empty-state">No records found for this filter.</div>';
    return;
  }

  const canDeleteRecords = currentUser?.role === 'admin';
  el('recordsTable').innerHTML = `
    <table>
      <thead><tr><th>Student</th><th>Class</th><th>Section</th><th>Date</th><th>Subject</th><th>Teacher</th><th>Status</th>${canDeleteRecords ? '<th>Action</th>' : ''}</tr></thead>
      <tbody>
        ${records.map(record => `
          <tr>
            <td><strong>${escapeHtml(record.student?.name || 'N/A')}</strong><br><span class="muted">${escapeHtml(record.student?.studentId || '')}</span></td>
            <td>${escapeHtml(record.student?.class || record.className || '-')}</td>
            <td>${escapeHtml(record.student?.section || record.section || '-')}</td>
            <td>${escapeHtml(record.date)}</td>
            <td>${escapeHtml(record.subject)}</td>
            <td>${escapeHtml(record.teacher?.name || record.markedBy || '-')}</td>
            <td>${statusBadge(record.status)}</td>
            ${canDeleteRecords ? `<td><button class="btn danger small" data-delete-record="${escapeHtml(record._id)}">Delete</button></td>` : ''}
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

async function deleteRecord(id) {
  if (currentUser?.role !== 'admin') {
    toast('Only admin can delete attendance records', 'error');
    return;
  }
  if (!confirm('Delete this attendance record?')) return;
  try {
    await request(`/api/attendance/${id}`, { method: 'DELETE' });
    toast('Record deleted', 'success');
    await Promise.all([loadRecords(), loadDashboard()]);
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function loadStudents() {
  if (currentUser?.role === 'admin' && (!el('studentClassFilter').value || !el('studentSectionFilter').value)) {
    el('studentsTable').innerHTML = '<div class="empty-state">Choose a class and section to view students.</div>';
    return;
  }
  const params = new URLSearchParams();
  if (el('studentClassFilter').value) params.set('className', el('studentClassFilter').value);
  if (el('studentSectionFilter').value) params.set('section', el('studentSectionFilter').value);
  try {
    const response = await request(`/api/students?${params.toString()}`);
    allStudents = response.data || [];
    renderStudents(allStudents);
  } catch (err) {
    toast(err.message, 'error');
  }
}

function renderStudents(students) {
  const query = el('studentSearch').value.trim().toLowerCase();
  const visible = students.filter(student => {
    return !query
      || student.name.toLowerCase().includes(query)
      || student.studentId.toLowerCase().includes(query)
      || student.class.toLowerCase().includes(query);
  });

  if (!visible.length) {
    el('studentsTable').innerHTML = '<div class="empty-state">No students found.</div>';
    return;
  }

  el('studentsTable').innerHTML = `
    <table>
      <thead><tr><th>Roll</th><th>Student ID</th><th>Name</th><th>Email</th><th>Class</th><th>Section</th><th>Actions</th></tr></thead>
      <tbody>
        ${visible.map(student => `
          <tr>
            <td><strong>#${escapeHtml(student.rollNumber)}</strong></td>
            <td>${escapeHtml(student.studentId)}</td>
            <td>${escapeHtml(student.name)}</td>
            <td>${escapeHtml(student.email)}</td>
            <td>${escapeHtml(student.class)}</td>
            <td>${escapeHtml(student.section || 'A')}</td>
            <td>
              <div class="button-group">
                <button class="btn secondary small" data-edit-student="${escapeHtml(student._id)}">Edit</button>
                <button class="btn danger small" data-delete-student="${escapeHtml(student._id)}">Delete</button>
              </div>
            </td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

function openStudentModal(student = null) {
  editingStudentId = student?._id || null;
  el('modalTitle').textContent = student ? 'Edit Student' : 'Add Student';
  el('studentPasswordLabel').textContent = student ? 'Set New Student Login Password' : 'Student Login Password';
  el('inputLoginPassword').placeholder = student
    ? 'Enter a new password to replace the current one'
    : 'Leave blank to generate a temporary password';
  el('studentPasswordHelp').textContent = student
    ? 'Leave blank to keep the current password. New passwords must be at least 8 characters.'
    : 'Leave blank to generate one. The password will be shown after saving.';
  el('inputStudentId').value = student?.studentId || '';
  el('inputRollNumber').value = student?.rollNumber || '';
  el('inputName').value = student?.name || '';
  el('inputEmail').value = student?.email || '';
  el('inputLoginPassword').value = '';
  el('inputStudentPhone').value = student?.phone || '';
  el('inputFatherName').value = student?.fatherName || '';
  el('inputMotherName').value = student?.motherName || '';
  el('inputParent1Phone').value = student?.parent1Phone || '';
  el('inputParent2Phone').value = student?.parent2Phone || '';
  el('inputAge').value = student?.age ?? '';
  el('inputBloodGroup').value = student?.bloodGroup || '';
  el('inputPhotoUrl').value = student?.photoUrl || '';
  el('inputSkills').value = (student?.skills || []).join('\n');
  el('inputCertifications').value = (student?.certifications || []).join('\n');
  el('inputStudentActive').checked = student?.active !== false;
  fillClassSelect(el('inputClass'), { selected: student?.class || el('studentClassFilter').value });
  fillSectionSelect(el('inputSection'), el('inputClass').value, { selected: student?.section || el('studentSectionFilter').value });
  const lockedToSection = currentUser?.role === 'classTeacher';
  el('inputClass').disabled = lockedToSection;
  el('inputSection').disabled = lockedToSection;
  el('studentModal').classList.add('open');
  el('studentModal').setAttribute('aria-hidden', 'false');
}

function closeStudentModal() {
  editingStudentId = null;
  el('inputLoginPassword').value = '';
  el('inputClass').disabled = false;
  el('inputSection').disabled = false;
  el('studentModal').classList.remove('open');
  el('studentModal').setAttribute('aria-hidden', 'true');
}

function editStudent(id) {
  const student = allStudents.find(item => item._id === id);
  if (student) openStudentModal(student);
}

async function saveStudent() {
  if (currentUser?.role === 'teacher') {
    toast('Subject teachers cannot manage students', 'error');
    return;
  }
  const payload = {
    studentId: el('inputStudentId').value.trim(),
    rollNumber: Number.parseInt(el('inputRollNumber').value, 10),
    name: el('inputName').value.trim(),
    email: el('inputEmail').value.trim(),
    loginPassword: el('inputLoginPassword').value,
    phone: el('inputStudentPhone').value.trim(),
    class: el('inputClass').value,
    section: el('inputSection').value,
    fatherName: el('inputFatherName').value.trim(),
    motherName: el('inputMotherName').value.trim(),
    parent1Phone: el('inputParent1Phone').value.trim(),
    parent2Phone: el('inputParent2Phone').value.trim(),
    age: el('inputAge').value ? Number.parseInt(el('inputAge').value, 10) : null,
    bloodGroup: el('inputBloodGroup').value,
    photoUrl: el('inputPhotoUrl').value.trim(),
    skills: el('inputSkills').value.split('\n').map(item => item.trim()).filter(Boolean),
    certifications: el('inputCertifications').value.split('\n').map(item => item.trim()).filter(Boolean),
    active: el('inputStudentActive').checked
  };

  if (!payload.studentId || !payload.name || !payload.email || !payload.class || !payload.section || !payload.fatherName || !payload.motherName || !payload.parent1Phone || !Number.isInteger(payload.rollNumber)) {
    toast('Please fill student details, both parent names, and Parent 1 phone number', 'error');
    return;
  }

  try {
    const path = editingStudentId ? `/api/students/${editingStudentId}` : '/api/students';
    const method = editingStudentId ? 'PUT' : 'POST';
    const response = await request(path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (response.loginPassword) {
      const passwordLabel = payload.loginPassword.trim() ? 'New login password' : 'Generated temporary password';
      el('studentLoginCredentials').innerHTML = `<span>Student login: <strong>${escapeHtml(response.data.studentId)}</strong></span><span>${passwordLabel}: <strong>${escapeHtml(response.loginPassword)}</strong></span>`;
      toast(`${response.message}. Copy the student's login password now.`, 'success');
    } else {
      toast(response.message, 'success');
    }
    closeStudentModal();
    await Promise.all([loadStudents(), loadDashboard()]);
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function deleteStudent(id) {
  if (!confirm('Delete this student and their attendance records?')) return;
  try {
    await request(`/api/students/${id}`, { method: 'DELETE' });
    toast('Student deleted', 'success');
    await Promise.all([loadStudents(), loadDashboard()]);
  } catch (err) {
    toast(err.message, 'error');
  }
}

function resetResultEditor() {
  activeResultAssessment = null;
  resultRoster = [];
  el('resultEditorPanel').classList.add('hidden');
  el('resultMarksList').innerHTML = '';
  document.querySelectorAll('[data-assessment]').forEach(button => button.classList.remove('selected'));
}

async function loadResultAssessment(assessment) {
  if (currentUser?.role !== 'teacher') {
    toast('Only subject teachers can enter marks', 'error');
    return;
  }
  const className = el('resultClass').value;
  const section = el('resultSection').value;
  const subject = el('resultSubject').value;
  if (!className || !section || !subject) {
    toast('Select an assigned class, section, and subject first', 'error');
    return;
  }
  activeResultAssessment = assessment;
  document.querySelectorAll('[data-assessment]').forEach(button => {
    button.classList.toggle('selected', button.dataset.assessment === assessment);
  });
  const params = new URLSearchParams({
    className,
    section,
    subject,
    assessment,
    teacherId: currentUser._id,
    password: currentUser.attendancePassword || ''
  });
  try {
    const response = await request(`/api/results/subject?${params.toString()}`);
    resultRoster = response.data.students || [];
    el('resultEditorPanel').classList.remove('hidden');
    el('resultAssessmentTitle').textContent = assessment;
    el('resultMaxMarks').value = response.data.maxMarks || 100;
    const isFinalized = response.data.status === 'finalized';
    el('resultAssessmentMeta').textContent = `${className} ${section} · ${subject} · ${resultRoster.length} students · ${isFinalized ? `Finalised ${new Date(response.data.finalizedAt).toLocaleDateString()}` : response.data.status === 'draft' ? 'Draft saved' : 'Not saved yet'}`;
    renderResultRoster(isFinalized);
  } catch (err) {
    resetResultEditor();
    toast(err.message, 'error');
  }
}

function renderResultRoster(isFinalized = false) {
  const maxMarks = Number(el('resultMaxMarks').value) || 100;
  if (!resultRoster.length) {
    el('resultMarksList').innerHTML = '<div class="empty-state">No students are enrolled in this class section.</div>';
  } else {
    el('resultMarksList').innerHTML = `
      <table class="result-table">
        <thead><tr><th>Roll</th><th>Student</th><th>Student ID</th><th>Marks / ${escapeHtml(maxMarks)}</th></tr></thead>
        <tbody>${resultRoster.map(student => `
          <tr>
            <td>${escapeHtml(student.rollNumber)}</td>
            <td><strong>${escapeHtml(student.name)}</strong></td>
            <td>${escapeHtml(student.studentId)}</td>
            <td><input class="marks-input" type="number" min="0" max="${escapeHtml(maxMarks)}" step="0.01" data-result-student="${escapeHtml(student._id)}" value="${student.marks ?? ''}" aria-label="Marks for ${escapeHtml(student.name)}" ${isFinalized ? 'disabled' : ''} /></td>
          </tr>
        `).join('')}</tbody>
      </table>
    `;
  }
  el('resultMaxMarks').disabled = isFinalized;
  el('saveResultDraftBtn').disabled = isFinalized;
  el('finalizeResultsBtn').disabled = isFinalized || resultRoster.length === 0;
  if (isFinalized) el('finalizeResultsBtn').textContent = 'Finalised';
  else el('finalizeResultsBtn').textContent = 'Finalise';
}

function updateResultScoreLimits() {
  const maxMarks = Number(el('resultMaxMarks').value);
  document.querySelectorAll('[data-result-student]').forEach(input => {
    input.max = Number.isFinite(maxMarks) && maxMarks > 0 ? String(maxMarks) : '';
  });
}

async function saveResultAssessment(status) {
  if (currentUser?.role !== 'teacher' || !activeResultAssessment) return;
  const maxMarks = Number(el('resultMaxMarks').value);
  const inputs = [...document.querySelectorAll('[data-result-student]')];
  const scores = inputs.map(input => ({ student: input.dataset.resultStudent, marks: input.value }));
  if (status === 'finalized' && scores.some(score => score.marks === '')) {
    toast('Enter marks for every student before finalising', 'error');
    return;
  }
  if (!Number.isFinite(maxMarks) || maxMarks <= 0 || scores.some(score => score.marks !== '' && (Number(score.marks) < 0 || Number(score.marks) > maxMarks))) {
    toast(`Enter marks between 0 and ${maxMarks || 'the maximum marks'}`, 'error');
    return;
  }

  const payload = {
    className: el('resultClass').value,
    section: el('resultSection').value,
    subject: el('resultSubject').value,
    assessment: activeResultAssessment,
    teacherId: currentUser._id,
    password: currentUser.attendancePassword || '',
    maxMarks,
    scores,
    status
  };
  try {
    const response = await request('/api/results/subject', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    toast(response.message, 'success');
    await loadResultAssessment(activeResultAssessment);
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function loadClassTeacherData() {
  if (currentUser?.role !== 'classTeacher') return;
  const className = el('profileClass').value;
  const section = el('profileSection').value;
  if (!className || !section) {
    el('studentCards').innerHTML = '<div class="empty-state">Choose an assigned class section to load student data.</div>';
    return;
  }
  const params = new URLSearchParams({
    className,
    section,
    password: currentUser.attendancePassword || ''
  });
  try {
    const response = await request(`/api/results/class-teacher?${params.toString()}`);
    classTeacherStudents = response.data || [];
    renderStudentCards(classTeacherStudents);
  } catch (err) {
    classTeacherStudents = [];
    el('studentCards').innerHTML = `<div class="empty-state">${escapeHtml(err.message)}</div>`;
    toast(err.message, 'error');
  }
}

function studentPhoto(student, className = 'student-avatar') {
  const initials = student.name?.split(/\s+/).map(part => part[0]).slice(0, 2).join('').toUpperCase() || 'ST';
  if (!student.photoUrl) return `<span class="${className} initials">${escapeHtml(initials)}</span>`;
  return `<span class="${className}-wrap"><span class="${className} initials">${escapeHtml(initials)}</span><img class="${className} photo-layer" src="${escapeHtml(student.photoUrl)}" alt="${escapeHtml(student.name)}" onerror="this.remove()" onload="this.previousElementSibling.hidden=true" /></span>`;
}

function renderStudentCards(students) {
  if (!students.length) {
    el('studentCards').innerHTML = '<div class="empty-state">No students are enrolled in this section yet.</div>';
    return;
  }
  el('studentCards').innerHTML = students.map(student => `
    <button type="button" class="student-card" data-student-profile="${escapeHtml(student._id)}">
      ${studentPhoto(student)}
      <span class="student-card-copy">
        <strong>${escapeHtml(student.name)}</strong>
        <span>${escapeHtml(student.studentId)} · Roll ${escapeHtml(student.rollNumber)}</span>
        <span class="attendance-score">Attendance ${escapeHtml(student.attendanceSummary?.percentage ?? 0)}%</span>
      </span>
      <span class="student-card-arrow" aria-hidden="true">›</span>
    </button>
  `).join('');
}

function scoreListMarkup(title, assessmentNames, results) {
  const entries = assessmentNames.flatMap(assessment => (results[assessment] || []).map(entry => ({ ...entry, assessment })));
  const details = entries.length ? entries.map(entry => `
    <div class="student-score-row">
      <span><strong>${escapeHtml(entry.subject)}</strong><small>${escapeHtml(entry.assessment)}</small></span>
      <strong>${entry.marks === null ? '—' : `${escapeHtml(entry.marks)} / ${escapeHtml(entry.maxMarks)}`}</strong>
    </div>
  `).join('') : '<p class="muted">No finalised marks yet.</p>';
  return `<section class="student-detail-section"><h4>${escapeHtml(title)}</h4><div class="student-score-list">${details}</div></section>`;
}

function finalResultsMarkup(results) {
  const entries = Object.entries(results).flatMap(([assessment, records]) => records.map(record => ({ ...record, assessment })));
  if (!entries.length) return '<section class="student-detail-section"><h4>Final Results</h4><p class="muted">Final result will appear after marks are finalised.</p></section>';
  const totals = new Map();
  entries.forEach(entry => {
    const total = totals.get(entry.subject) || { marks: 0, maxMarks: 0 };
    total.marks += Number(entry.marks) || 0;
    total.maxMarks += Number(entry.maxMarks) || 0;
    totals.set(entry.subject, total);
  });
  const totalMarks = [...totals.values()].reduce((sum, item) => sum + item.marks, 0);
  const totalMax = [...totals.values()].reduce((sum, item) => sum + item.maxMarks, 0);
  const percentage = totalMax ? (totalMarks / totalMax * 100).toFixed(1) : '0.0';
  return `
    <section class="student-detail-section">
      <h4>Final Results</h4>
      <div class="student-score-row final-score-total"><span>Overall across finalised assessments</span><strong>${totalMarks} / ${totalMax} · ${percentage}%</strong></div>
      <div class="student-score-list">${[...totals.entries()].map(([subject, total]) => `
        <div class="student-score-row"><span>${escapeHtml(subject)}</span><strong>${total.marks} / ${total.maxMarks} · ${(total.marks / total.maxMarks * 100).toFixed(1)}%</strong></div>
      `).join('')}</div>
    </section>
  `;
}

function openStudentProfile(studentId) {
  const student = classTeacherStudents.find(item => item._id === studentId);
  if (!student) return;
  const attendance = student.attendanceSummary || { total: 0, present: 0, absent: 0, late: 0, percentage: 0 };
  const results = student.results || {};
  el('studentDetailTitle').textContent = student.name;
  el('studentDetailContent').innerHTML = `
    <div class="student-detail-hero">
      ${studentPhoto(student, 'student-detail-photo')}
      <div><h3>${escapeHtml(student.name)}</h3><p>${escapeHtml(student.studentId)} · ${escapeHtml(student.class)} ${escapeHtml(student.section)} · Roll ${escapeHtml(student.rollNumber)}</p></div>
    </div>
    <section class="student-detail-section">
      <h4>Personal Details</h4>
      <div class="student-facts">
        <div><span>Student ID</span><strong>${escapeHtml(student.studentId)}</strong></div>
        <div><span>Student Phone</span><strong>${escapeHtml(student.phone || 'Not provided')}</strong></div>
        <div><span>Age</span><strong>${student.age ? `${escapeHtml(student.age)} years` : 'Not provided'}</strong></div>
        <div><span>Father</span><strong>${escapeHtml(student.fatherName || 'Not provided')}</strong></div>
        <div><span>Mother</span><strong>${escapeHtml(student.motherName || 'Not provided')}</strong></div>
        <div><span>Parent 1 Phone</span><strong>${escapeHtml(student.parent1Phone || 'Not provided')}</strong></div>
        <div><span>Parent 2 Phone</span><strong>${escapeHtml(student.parent2Phone || 'Not provided')}</strong></div>
        <div><span>Blood Group</span><strong>${escapeHtml(student.bloodGroup || 'Not provided')}</strong></div>
      </div>
    </section>
    <section class="student-detail-section">
      <h4>Attendance Score</h4>
      <div class="attendance-score-summary"><strong>${escapeHtml(attendance.percentage ?? 0)}%</strong><span>${attendance.present + attendance.late} present · ${attendance.absent} absent · ${attendance.late} late · ${attendance.total} marked</span></div>
    </section>
    <section class="student-detail-section">
      <h4>Results</h4>
      <div class="student-result-grid">
        ${scoreListMarkup('IA-1', ['IA-1'], results)}
        ${scoreListMarkup('IA-2', ['IA-2'], results)}
        ${scoreListMarkup('Mid Semester', ['Mid-Semester Exam'], results)}
        ${scoreListMarkup('IA-3', ['IA-3'], results)}
        ${scoreListMarkup('IA-4', ['IA-4'], results)}
        ${scoreListMarkup('Preparatory', ['Preparatory'], results)}
        ${scoreListMarkup('Final Exam', ['Final Exam'], results)}
        ${finalResultsMarkup(results)}
      </div>
    </section>
  `;
  el('studentDetailModal').classList.add('open');
  el('studentDetailModal').setAttribute('aria-hidden', 'false');
}

function closeStudentProfile() {
  el('studentDetailModal').classList.remove('open');
  el('studentDetailModal').setAttribute('aria-hidden', 'true');
}

function attendancePercent(summary) {
  return summary?.total ? Number((((summary.present || 0) + (summary.late || 0)) / summary.total * 100).toFixed(1)) : 0;
}

async function loadStudentPortalData() {
  if (currentUser?.role !== 'student') return;
  try {
    const [portalResponse, workResponse] = await Promise.all([
      request('/api/student-portal'),
      request('/api/work/student/assignments')
    ]);
    studentPortalData = portalResponse.data;
    studentAssignments = workResponse.data || [];
    renderStudentPortal();
  } catch (err) {
    toast(err.message, 'error');
  }
}

function renderStudentPortal() {
  if (!studentPortalData) return;
  const { student, attendance, lowAttendance, performance, assignmentMarks, resultHistory, notifications } = studentPortalData;
  const overall = attendancePercent({ total: attendance.total, present: attendance.present, late: attendance.late });
  el('studentWelcome').textContent = `Welcome, ${student.name}`;
  el('studentOverallAttendance').textContent = `${overall}%`;
  el('studentLowCount').textContent = String(lowAttendance.length);
  el('studentPendingCount').textContent = String(studentAssignments.filter(item => ['pending', 'not-submitted'].includes(item.submission?.status)).length);
  el('studentResultCount').textContent = String(resultHistory.length);
  const identity = `
    <div class="student-home-identity">${studentPhoto(student, 'student-detail-photo')}<div><h3>${escapeHtml(student.name)}</h3><p>${escapeHtml(student.studentId)} · ${escapeHtml(student.class)} ${escapeHtml(student.section)}</p><span>${escapeHtml(student.email)}</span></div></div>
    <div class="student-home-tags"><span class="soft-label">Roll ${escapeHtml(student.rollNumber)}</span><span class="soft-label">${overall}% attendance</span><span class="soft-label">Age ${escapeHtml(student.age || 'Not provided')}</span><span class="soft-label">Blood group ${escapeHtml(student.bloodGroup || 'Not provided')}</span><span class="soft-label">Phone ${escapeHtml(student.phone || 'Not provided')}</span><span class="soft-label">Parent 1 ${escapeHtml(student.parent1Phone || 'Not provided')}</span></div>
  `;
  el('studentHomeProfile').innerHTML = identity;
  el('studentProfileIdentity').innerHTML = identity;
  el('portalPhone').value = student.phone || '';
  el('portalPhotoUrl').value = student.photoUrl || '';
  el('portalFatherName').value = student.fatherName || '';
  el('portalMotherName').value = student.motherName || '';
  el('portalParent1Phone').value = student.parent1Phone || '';
  el('portalParent2Phone').value = student.parent2Phone || '';
  el('portalSkills').value = (student.skills || []).join('\n');
  el('portalCertifications').value = (student.certifications || []).join('\n');

  const notificationMarkup = notifications.length ? notifications.map(item => `
    <article class="notification-card ${item.type === 'low-attendance' ? 'warning' : ''}">
      <strong>${escapeHtml(item.type === 'low-attendance' ? 'Low attendance' : item.type)}</strong>
      <span>${escapeHtml(item.message)}</span>
      ${item.readAt ? '<span class="soft-label">Read</span>' : `<button class="btn secondary small" data-read-notification="${escapeHtml(item._id)}">Mark read</button>`}
    </article>
  `).join('') : '<div class="empty-state">You have no active notifications.</div>';
  el('studentHomeNotifications').innerHTML = notificationMarkup;
  el('studentLowAttendance').innerHTML = lowAttendance.length ? lowAttendance.map(item => `
    <article class="notification-card warning"><strong>${escapeHtml(item.subject)} · ${escapeHtml(item.percentage ?? '')}%</strong><span>${escapeHtml(item.message)}</span></article>
  `).join('') : '<div class="notification-card success"><strong>Attendance is on track</strong><span>No subjects are currently below 75%.</span></div>';

  el('studentSubjectAttendance').innerHTML = attendance.bySubject.length ? `
    <table><thead><tr><th>Subject</th><th>Present</th><th>Absent</th><th>Late</th><th>Attendance</th></tr></thead><tbody>
      ${attendance.bySubject.map(item => {
        const percent = attendancePercent(item);
        return `<tr class="${percent < 75 ? 'low-attendance-row' : ''}"><td>${escapeHtml(item.subject)}</td><td>${item.present}</td><td>${item.absent}</td><td>${item.late}</td><td><strong>${percent}%</strong>${percent < 75 ? ' <span class="status-text danger-text">Below 75%</span>' : ''}</td></tr>`;
      }).join('')}
    </tbody></table>
  ` : '<div class="empty-state">No attendance has been recorded yet.</div>';

  el('studentMonthlyAttendance').innerHTML = attendance.monthly.length ? `
    <table><thead><tr><th>Month</th><th>Subject</th><th>Sessions</th><th>Attendance</th></tr></thead><tbody>
      ${attendance.monthly.map(item => `<tr><td>${escapeHtml(item.month)}</td><td>${escapeHtml(item.subject)}</td><td>${item.present + item.absent + item.late}</td><td>${attendancePercent(item)}%</td></tr>`).join('')}
    </tbody></table>
  ` : '<div class="empty-state">Monthly attendance will appear after teachers record attendance.</div>';

  el('studentAttendanceRecords').innerHTML = attendance.records.length ? `
    <table><thead><tr><th>Date</th><th>Class</th><th>Section</th><th>Subject</th><th>Status</th></tr></thead><tbody>
      ${attendance.records.slice(0, 100).map(item => `<tr><td>${escapeHtml(item.date)}</td><td>${escapeHtml(item.className)}</td><td>${escapeHtml(item.section)}</td><td>${escapeHtml(item.subject)}</td><td>${statusBadge(item.status)}</td></tr>`).join('')}
    </tbody></table>
  ` : '<div class="empty-state">No daily records found.</div>';

  el('studentPerformance').innerHTML = performance.length ? `
    <table><thead><tr><th>Subject</th><th>Finalised Marks</th><th>Percentage</th><th>Status</th></tr></thead><tbody>
      ${performance.map(item => `<tr class="${item.status === 'Needs Improvement' ? 'low-attendance-row' : ''}"><td>${escapeHtml(item.subject)}</td><td>${item.marks} / ${item.maxMarks}</td><td>${item.percentage}%</td><td>${escapeHtml(item.status)}</td></tr>`).join('')}
    </tbody></table>
  ` : '<div class="empty-state">Subject performance will appear after marks are finalised.</div>';

  const coursework = [
    ...assignmentMarks.map(item => ({ ...item, assessment: item.type })),
    ...resultHistory.filter(item => item.assessment === 'Laboratory').map(item => ({ ...item, title: item.subject, type: 'Laboratory' }))
  ];
  el('studentCourseworkMarks').innerHTML = coursework.length ? `
    <table><thead><tr><th>Subject</th><th>Work</th><th>Marks</th><th>Feedback</th></tr></thead><tbody>
      ${coursework.map(item => `<tr><td>${escapeHtml(item.subject)}</td><td>${escapeHtml(item.title || item.assessment)}</td><td>${item.marks ?? '—'}${item.maxMarks ? ` / ${item.maxMarks}` : ''}</td><td>${escapeHtml(item.feedback || '—')}</td></tr>`).join('')}
    </tbody></table>
  ` : '<div class="empty-state">No assignment or lab marks yet.</div>';

  el('studentResultHistory').innerHTML = resultHistory.length ? `
    <table><thead><tr><th>Class</th><th>Section</th><th>Subject</th><th>Assessment</th><th>Marks</th><th>Finalised</th></tr></thead><tbody>
      ${resultHistory.map(item => `<tr><td>${escapeHtml(item.className)}</td><td>${escapeHtml(item.section)}</td><td>${escapeHtml(item.subject)}</td><td>${escapeHtml(item.assessment)}</td><td>${item.marks} / ${item.maxMarks}</td><td>${item.finalizedAt ? new Date(item.finalizedAt).toLocaleDateString() : '—'}</td></tr>`).join('')}
    </tbody></table>
  ` : '<div class="empty-state">Previous academic records will appear here as assessments are finalised.</div>';
  renderStudentWorkLists();
}

async function saveStudentProfile() {
  try {
    const payload = {
      phone: el('portalPhone').value.trim(),
      photoUrl: el('portalPhotoUrl').value.trim(),
      fatherName: el('portalFatherName').value.trim(),
      motherName: el('portalMotherName').value.trim(),
      parent1Phone: el('portalParent1Phone').value.trim(),
      parent2Phone: el('portalParent2Phone').value.trim(),
      skills: el('portalSkills').value.split('\n').map(item => item.trim()).filter(Boolean),
      certifications: el('portalCertifications').value.split('\n').map(item => item.trim()).filter(Boolean)
    };
    const response = await request('/api/student-portal/profile', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
    });
    toast(response.message, 'success');
    await loadStudentPortalData();
  } catch (err) {
    toast(err.message, 'error');
  }
}

function renderStudentWorkLists() {
  const render = (items, projectsOnly) => {
    const visible = items.filter(item => (item.kind === 'project') === projectsOnly);
    if (!visible.length) return '<div class="empty-state">No work has been published for your class and section.</div>';
    return visible.map(item => {
      const submission = item.submission || {};
      const expired = item.submission?.deadlinePassed || (new Date(item.deadline).getTime() < Date.now() && !['submitted', 'evaluated', 'late'].includes(submission.status));
      const status = submission.status || 'pending';
      const fileLinks = [item.questionFile && { ...item.questionFile, label: 'Download question' }, ...(submission.files || []).map(file => ({ ...file, label: 'Your submitted file' }))].filter(Boolean);
      const milestones = item.milestones?.length ? `<ul class="milestone-list">${item.milestones.map(milestone => `<li><strong>${escapeHtml(milestone.title)}</strong>${milestone.dueDate ? ` · ${new Date(milestone.dueDate).toLocaleDateString()}` : ''}${milestone.description ? `<span>${escapeHtml(milestone.description)}</span>` : ''}</li>`).join('')}</ul>` : '';
      return `
        <article class="panel work-card">
          <div class="panel-header"><div><p class="section-kicker">${escapeHtml(item.kind)} · ${escapeHtml(item.subject)}</p><h3>${escapeHtml(item.title)}</h3></div><span class="work-status ${status === 'not-submitted' ? 'danger' : status === 'evaluated' ? 'success' : ''}">${escapeHtml(status.replaceAll('-', ' '))}</span></div>
          <p>${escapeHtml(item.description || 'No extra instructions.')}</p>
          <div class="work-meta"><span>Due: ${new Date(item.deadline).toLocaleString()}</span><span>Teacher: ${escapeHtml(item.teacherName || 'Subject Teacher')}</span><span>Max marks: ${escapeHtml(item.maxMarks)}</span></div>
          ${milestones}
          <div class="button-group work-files">${fileLinks.map(file => `<button type="button" class="btn secondary small" data-download-file="${escapeHtml(file._id)}" data-download-name="${escapeHtml(file.originalName)}">${escapeHtml(file.label)}: ${escapeHtml(file.originalName)}</button>`).join('')}</div>
          ${submission.marks !== null && submission.marks !== undefined ? `<div class="work-feedback"><strong>Marks: ${submission.marks} / ${item.maxMarks}</strong><p>${escapeHtml(submission.feedback || 'No feedback provided.')}</p></div>` : ''}
          ${item.kind === 'project' ? `<div class="form-row compact project-progress"><label>Progress %<input type="number" min="0" max="100" id="project-progress-${escapeHtml(item._id)}" value="${escapeHtml(submission.progress ?? 0)}" ${expired ? 'disabled' : ''} /></label><label class="grow">Progress note<input type="text" id="project-note-${escapeHtml(item._id)}" value="${escapeHtml(submission.progressNote || '')}" ${expired ? 'disabled' : ''} /></label></div>` : ''}
          <label class="upload-field">${item.kind === 'project' ? 'Upload project documentation' : 'Upload completed assignment'}<input type="file" multiple id="work-files-${escapeHtml(item._id)}" accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.csv,.txt,.png,.jpg,.jpeg,.webp,.zip" ${expired ? 'disabled' : ''} /></label>
          <div class="panel-footer"><button class="btn primary" data-submit-work="${escapeHtml(item._id)}" ${expired ? 'disabled' : ''}>${expired ? 'Deadline Passed' : status === 'submitted' || status === 'evaluated' ? 'Update Submission' : 'Submit Work'}</button>${submission.submittedAt ? `<span class="muted">Submitted ${new Date(submission.submittedAt).toLocaleString()}${submission.progress !== undefined ? ` · ${submission.progress}% complete` : ''}</span>` : ''}</div>
        </article>
      `;
    }).join('');
  };
  el('studentAssignmentsList').innerHTML = render(studentAssignments, false);
  el('studentProjectsList').innerHTML = render(studentAssignments, true);
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ name: file.name, data: reader.result });
    reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

async function submitStudentWork(assignmentId) {
  try {
    const fileInput = el(`work-files-${assignmentId}`);
    const files = await Promise.all([...fileInput.files].map(fileToDataUrl));
    const progress = el(`project-progress-${assignmentId}`)?.value;
    const progressNote = el(`project-note-${assignmentId}`)?.value || '';
    const response = await request(`/api/work/student/assignments/${assignmentId}/submit`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ files, progress, progressNote })
    });
    toast(response.message, 'success');
    await loadStudentPortalData();
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function downloadProtectedFile(fileId, fileName) {
  try {
    const response = await fetch(`/api/work/files/${encodeURIComponent(fileId)}`, {
      headers: currentUser?.token ? { Authorization: `Bearer ${currentUser.token}` } : {}
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.message || 'Could not download this file');
    }
    const link = document.createElement('a');
    const url = URL.createObjectURL(await response.blob());
    link.href = url;
    link.download = fileName || 'download';
    link.click();
    URL.revokeObjectURL(url);
  } catch (err) {
    toast(err.message, 'error');
  }
}

function handleStudentWorkClick(event) {
  const download = event.target.closest('[data-download-file]');
  const submit = event.target.closest('[data-submit-work]');
  if (download) downloadProtectedFile(download.dataset.downloadFile, download.dataset.downloadName);
  if (submit) submitStudentWork(submit.dataset.submitWork);
}

async function publishTeacherWork() {
  const file = el('workQuestionFile').files[0];
  const title = el('workTitle').value.trim();
  const deadline = el('workDeadline').value;
  if (!title || !deadline || !file) {
    toast('Add a title, deadline, and question or brief file', 'error');
    return;
  }
  try {
    const milestones = el('workMilestones').value.split('\n').map(item => item.trim()).filter(Boolean);
    const questionFile = await fileToDataUrl(file);
    const response = await request('/api/work/teacher/assignments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title,
        description: el('workDescription').value.trim(),
        kind: el('workKind').value,
        className: el('workClass').value,
        section: el('workSection').value,
        subject: el('workSubject').value,
        deadline: new Date(deadline).toISOString(),
        maxMarks: Number(el('workMaxMarks').value) || 100,
        questionFile,
        milestones
      })
    });
    toast(response.message, 'success');
    el('workTitle').value = '';
    el('workDescription').value = '';
    el('workQuestionFile').value = '';
    el('workMilestones').value = '';
    await loadTeacherAssignments();
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function loadTeacherAssignments() {
  if (currentUser?.role !== 'teacher') return;
  try {
    const response = await request('/api/work/teacher/assignments');
    teacherAssignments = response.data || [];
    renderTeacherAssignments();
  } catch (err) {
    toast(err.message, 'error');
  }
}

function renderTeacherAssignments() {
  if (!teacherAssignments.length) {
    el('teacherAssignmentsList').innerHTML = '<div class="empty-state">No assignments or projects published yet.</div>';
    return;
  }
  el('teacherAssignmentsList').innerHTML = teacherAssignments.map(item => `
    <article class="panel work-card">
      <div class="panel-header"><div><p class="section-kicker">${escapeHtml(item.kind)} · ${escapeHtml(item.className)} ${escapeHtml(item.section)} · ${escapeHtml(item.subject)}</p><h3>${escapeHtml(item.title)}</h3></div><span class="soft-label">Due ${new Date(item.deadline).toLocaleString()}</span></div>
      <p>${escapeHtml(item.description || '')}</p>
      <button class="btn secondary small" data-download-file="${escapeHtml(item.questionFile?._id)}" data-download-name="${escapeHtml(item.questionFile?.originalName)}">Download question: ${escapeHtml(item.questionFile?.originalName)}</button>
      <div class="submission-roster">${(item.submission?.roster || []).map(row => `
        <div class="submission-row">
          <div><strong>${escapeHtml(row.student.name)}</strong><span>${escapeHtml(row.student.studentId)} · Roll ${escapeHtml(row.student.rollNumber)}</span></div>
          <span class="work-status ${row.status === 'not-submitted' ? 'danger' : row.status === 'evaluated' ? 'success' : ''}">${escapeHtml(row.status.replaceAll('-', ' '))}</span>
          <span>${row.submittedAt ? new Date(row.submittedAt).toLocaleString() : '—'}</span>
          <span>${row.progress === null ? '—' : `${row.progress}%`}</span>
          <div class="button-group">${(row.files || []).map(file => `<button class="btn secondary small" data-download-file="${escapeHtml(file._id)}" data-download-name="${escapeHtml(file.originalName)}">${escapeHtml(file.originalName)}</button>`).join('')}</div>
          ${row.status === 'submitted' || row.status === 'evaluated' ? `<div class="evaluation-fields"><input type="number" min="0" max="${escapeHtml(item.maxMarks)}" placeholder="Marks / ${escapeHtml(item.maxMarks)}" id="eval-marks-${escapeHtml(item._id)}-${escapeHtml(row.student._id)}" value="${row.marks ?? ''}" /><input type="text" placeholder="Feedback" id="eval-feedback-${escapeHtml(item._id)}-${escapeHtml(row.student._id)}" value="${escapeHtml(row.feedback || '')}" /><button class="btn primary small" data-evaluate-work="${escapeHtml(item._id)}" data-student="${escapeHtml(row.student._id)}">Save Evaluation</button></div>` : ''}
        </div>
      `).join('')}</div>
    </article>
  `).join('');
}

async function handleTeacherWorkClick(event) {
  const download = event.target.closest('[data-download-file]');
  const evaluate = event.target.closest('[data-evaluate-work]');
  if (download) downloadProtectedFile(download.dataset.downloadFile, download.dataset.downloadName);
  if (!evaluate) return;
  const assignmentId = evaluate.dataset.evaluateWork;
  const studentId = evaluate.dataset.student;
  try {
    const response = await request(`/api/work/teacher/assignments/${assignmentId}/evaluate/${studentId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        marks: el(`eval-marks-${assignmentId}-${studentId}`).value,
        feedback: el(`eval-feedback-${assignmentId}-${studentId}`).value
      })
    });
    toast(response.message, 'success');
    await loadTeacherAssignments();
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function handleNotificationClick(event) {
  const button = event.target.closest('[data-read-notification]');
  if (!button) return;
  try {
    await request(`/api/student-portal/notifications/${button.dataset.readNotification}/read`, { method: 'PUT' });
    await loadStudentPortalData();
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function loadReports() {
  const className = el('reportClass').value;
  const section = el('reportSection').value;
  const params = new URLSearchParams();
  if (className) params.set('className', className);
  if (section) params.set('section', section);

  try {
    const response = await request(`/api/students?${params.toString()}`);
    const students = response.data || [];
    if (!students.length) {
      el('reportsList').innerHTML = '<div class="empty-state">No students available for this report.</div>';
      return;
    }

    const summaries = await Promise.all(students.map(async student => {
      const summary = await request(`/api/students/${student._id}/summary`);
      return { student, summary: summary.data };
    }));
    renderReports(summaries);
  } catch (err) {
    toast(err.message, 'error');
  }
}

function renderReports(summaries) {
  el('reportsList').innerHTML = `
    <table>
      <thead><tr><th>Student</th><th>Class</th><th>Total</th><th>Present</th><th>Absent</th><th>Late</th><th>Attendance</th></tr></thead>
      <tbody>
        ${summaries.map(({ student, summary }) => {
          const percent = Number.parseFloat(summary.percentage) || 0;
          return `
            <tr>
              <td><strong>${escapeHtml(student.name)}</strong><br><span class="muted">${escapeHtml(student.studentId)}</span></td>
              <td>${escapeHtml(student.class)}</td>
              <td>${escapeHtml(summary.total)}</td>
              <td>${escapeHtml(summary.present)}</td>
              <td>${escapeHtml(summary.absent)}</td>
              <td>${escapeHtml(summary.late)}</td>
              <td>
                <div class="button-group">
                  <div class="progress-wrap"><div class="progress-bar" style="width:${percent}%"></div></div>
                  <strong>${percent.toFixed(1)}%</strong>
                </div>
              </td>
            </tr>
          `;
        }).join('')}
      </tbody>
    </table>
  `;
}

async function loadClassTeacherView() {
  const params = new URLSearchParams();
  params.set('className', el('classTeacherClass').value);
  params.set('section', el('classTeacherSection').value);
  params.set('password', el('classTeacherPassword').value.trim());
  if (el('classTeacherDate').value) params.set('date', el('classTeacherDate').value);

  try {
    const response = await request(`/api/attendance/class-teacher-view?${params.toString()}`);
    const records = response.data || [];
    classTeacherViewRecords = records;
    if (!records.length) {
      el('classTeacherRecords').innerHTML = '<div class="empty-state">No attendance records found.</div>';
      setSelectOptions(el('classTeacherDownloadStudent'), []);
      return;
    }

    fillClassTeacherDownloadStudents(records);
    el('classTeacherRecords').innerHTML = `
      <table>
        <thead><tr><th>Student</th><th>Date</th><th>Subject</th><th>Marked By</th><th>Status</th></tr></thead>
        <tbody>
          ${records.map(record => `
            <tr>
              <td><strong>${escapeHtml(record.student?.name || 'N/A')}</strong><br><span class="muted">${escapeHtml(record.student?.studentId || '')}</span></td>
              <td>${escapeHtml(record.date)}</td>
              <td>${escapeHtml(record.subject)}</td>
              <td>${escapeHtml(record.teacher?.name || record.markedBy || '-')}</td>
              <td>${statusBadge(record.status)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;
    toast(`Loaded ${records.length} records for ${response.teacher?.name || 'class teacher'}`, 'success');
  } catch (err) {
    toast(err.message, 'error');
  }
}

function fillClassTeacherDownloadStudents(records) {
  const byStudent = new Map();
  records.forEach(record => {
    const student = record.student;
    if (student?._id && !byStudent.has(student._id)) {
      byStudent.set(student._id, {
        value: student._id,
        label: `${student.name} (${student.studentId})`
      });
    }
  });
  setSelectOptions(el('classTeacherDownloadStudent'), [...byStudent.values()]);
}

function csvCell(value) {
  const text = String(value ?? '');
  return `"${text.replaceAll('"', '""')}"`;
}

function downloadCsv(filename, rows) {
  const blob = new Blob([rows.map(row => row.map(csvCell).join(',')).join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function downloadClassTeacherStudentRecord() {
  const studentIdValue = el('classTeacherDownloadStudent').value;
  if (!studentIdValue || !classTeacherViewRecords.length) {
    toast('Load class teacher records and select a student first', 'error');
    return;
  }

  const records = classTeacherViewRecords.filter(record => record.student?._id === studentIdValue);
  if (!records.length) {
    toast('No attendance records found for selected student', 'error');
    return;
  }

  const student = records[0].student;
  const rows = [
    ['Student Name', 'Student ID', 'Class', 'Section', 'Date', 'Subject', 'Status', 'Marked By'],
    ...records.map(record => [
      student.name,
      student.studentId,
      student.class,
      student.section,
      record.date,
      record.subject,
      record.status,
      record.teacher?.name || record.markedBy || ''
    ])
  ];
  const safeName = `${student.studentId}-${student.name}`.replace(/[^a-z0-9-]+/gi, '-').toLowerCase();
  downloadCsv(`${safeName}-attendance.csv`, rows);
}

async function loadSetup() {
  const className = el('setupClass').value;
  if (!className) return;

  const config = classConfig(className);
  setupSubjects = [...(config?.subjects || [])];
  setupTimetable = structuredClone(config?.timetable || {});
  setupSections = structuredClone(config?.sections || []);
  setupAssignments = (config?.subjectAssignments || []).map(item => ({
    section: item.section,
    subject: item.subject,
    teacher: teacherId(item.teacher)
  }));
  DAY_KEYS.forEach(day => {
    if (!Array.isArray(setupTimetable[day])) setupTimetable[day] = [];
  });
  renderSubjectChips();
  renderSectionEditor();
  renderTeachersList();
  renderAssignmentEditor();
  renderTimetableEditor();
}

function renderSubjectChips() {
  if (!setupSubjects.length) {
    el('subjectChips').innerHTML = '<div class="empty-state">No subjects configured.</div>';
    return;
  }

  el('subjectChips').innerHTML = setupSubjects.map(subject => `
    <div class="chip">
      <span>${escapeHtml(subject)} <span class="code-pill">${escapeHtml(subjectCode(el('setupClass').value, subject))}</span></span>
      <button type="button" data-remove-subject="${escapeHtml(subject)}" aria-label="Remove ${escapeHtml(subject)}">x</button>
    </div>
  `).join('');
}

function addSubject() {
  const subject = el('newSubjectInput').value.trim();
  if (!subject) return;
  if (!setupSubjects.includes(subject)) setupSubjects.push(subject);
  el('newSubjectInput').value = '';
    renderSubjectChips();
    renderAssignmentEditor();
    renderTimetableEditor();
  }

async function saveSubjects() {
  const className = el('setupClass').value;
  try {
    const response = await request(`/api/classes/${encodeURIComponent(className)}/subjects`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subjects: setupSubjects })
    });
    updateClassConfig(response.data);
    dashboardSubjectDrafts.set(className, [...response.data.subjects]);
    hydrateSelects();
    fillAdminAssignmentControls();
    fillClassSelect(el('setupClass'), { selected: className });
    await loadSetup();
    if (el('dashboardSubjectManagerClass').value === className) renderDashboardSubjectChips();
    toast(response.message, 'success');
  } catch (err) {
    toast(err.message, 'error');
  }
}

function updateClassConfig(config) {
  classMap.set(config.className, config);
  classConfigs = classConfigs.map(item => item.className === config.className ? config : item);
}

function teacherOptions(selected = '', className = '', subject = '') {
  const visibleTeachers = subject
    ? teachers.filter(teacher => teacher.assignedClass === className && teacher.primarySubject === subject)
    : className
      ? teachers.filter(teacher => !teacher.assignedClass || teacher.assignedClass === className)
      : teachers;
  const selectedIsVisible = visibleTeachers.some(teacher => teacher._id === selected);
  const unassignedLabel = subject && !visibleTeachers.length ? 'No matching teacher registered' : 'Not assigned';
  return [
    `<option value="" ${!selectedIsVisible ? 'selected' : ''}>${unassignedLabel}</option>`,
    ...visibleTeachers.map(teacher => `<option value="${escapeHtml(teacher._id)}" ${teacher._id === selected ? 'selected' : ''}>${escapeHtml(teacher.name)}${teacher.assignedClass ? ` (${escapeHtml(teacher.assignedClass)})` : ''}</option>`)
  ].join('');
}

function renderSectionEditor() {
  if (!setupSections.length) {
    el('sectionEditor').innerHTML = '<div class="empty-state">No sections configured.</div>';
    return;
  }

  el('sectionEditor').innerHTML = setupSections.map((section, index) => `
    <div class="section-row">
      <label>Section<input type="text" value="${escapeHtml(section.name)}" data-section-index="${index}" data-section-field="name" /></label>
      <label>Student Limit<input type="number" min="1" value="${escapeHtml(section.studentLimit || 40)}" data-section-index="${index}" data-section-field="studentLimit" /></label>
      <label>Class Teacher<select data-section-index="${index}" data-section-field="classTeacher">${teacherOptions(teacherId(section.classTeacher) || '', el('setupClass').value)}</select></label>
      <span class="soft-label">Read-only reports</span>
      <button class="btn danger small" data-delete-section="${index}">Remove</button>
    </div>
  `).join('');
}

function updateSectionFromEvent(event) {
  const target = event.target;
  if (!target.dataset.sectionField) return;
  const index = Number(target.dataset.sectionIndex);
  const field = target.dataset.sectionField;
  setupSections[index][field] = field === 'studentLimit'
    ? Number.parseInt(target.value, 10)
    : String(target.value || '').trim().toUpperCase();
  if (field === 'classTeacher') setupSections[index][field] = target.value || null;
}

function addSection() {
  const nextName = String.fromCharCode(65 + setupSections.length);
  setupSections.push({ name: nextName, studentLimit: 40, classTeacher: null });
  renderSectionEditor();
  renderAssignmentEditor();
}

async function saveSections() {
  const className = el('setupClass').value;
  try {
    const response = await request(`/api/classes/${encodeURIComponent(className)}/sections`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sections: setupSections })
    });
    updateClassConfig(response.data);
    hydrateSelects();
    fillClassSelect(el('setupClass'), { selected: className });
    await loadSetup();
    toast(response.message, 'success');
  } catch (err) {
    toast(err.message, 'error');
  }
}

function renderTeachersList() {
  const className = el('setupClass').value;
  const section = el('setupTeacherSectionFilter').value;
  let visibleTeachers = teachers;
  if (className && section) {
    const config = classConfig(className);
    const teacherIds = new Set();
    const sectionConfig = config?.sections?.find(item => item.name === section);
    if (sectionConfig?.classTeacher) teacherIds.add(teacherId(sectionConfig.classTeacher));
    (config?.subjectAssignments || [])
      .filter(item => item.section === section)
      .forEach(item => teacherIds.add(teacherId(item.teacher)));
    visibleTeachers = teachers.filter(teacher => teacherIds.has(teacher._id));
  }

  if (!visibleTeachers.length) {
    el('teachersList').innerHTML = '<div class="empty-state">No teachers added yet.</div>';
    return;
  }

  el('teachersList').innerHTML = visibleTeachers.map(teacher => `
    <div class="teacher-row">
      <div>
        <strong>${escapeHtml(teacher.name)}</strong><br />
        <span class="muted">${escapeHtml(teacher.email)}</span>
      </div>
      <div>
        <span class="code-pill">${escapeHtml(teacher.attendancePassword)}</span>
        <span class="code-pill">${escapeHtml(teacher.assignedClass || 'No class')}</span>
        <span class="muted">Login: ${escapeHtml(teacher.loginPassword)}</span>
      </div>
      <div class="button-group">
        <button class="btn secondary small" data-edit-teacher="${escapeHtml(teacher._id)}">Edit</button>
        <button class="btn danger small" data-delete-teacher="${escapeHtml(teacher._id)}">Delete</button>
      </div>
    </div>
  `).join('');
}

function editTeacher(id) {
  const teacher = teachers.find(item => item._id === id);
  if (!teacher) return;
  el('teacherId').value = teacher._id;
  el('teacherName').value = teacher.name;
  el('teacherEmail').value = teacher.email;
  el('teacherPhone').value = teacher.phone || '';
  fillClassSelect(el('teacherAssignedClass'), { selected: teacher.assignedClass || el('setupClass').value });
  fillTeacherPrimarySubjectSelect(el('teacherPrimarySubject'), el('teacherAssignedClass').value, teacher.primarySubject || '');
  el('teacherLoginPassword').value = teacher.loginPassword;
  el('teacherAttendancePassword').value = teacher.attendancePassword;
}

async function saveTeacher() {
  const id = el('teacherId').value;
  const payload = {
    name: el('teacherName').value.trim(),
    email: el('teacherEmail').value.trim(),
    phone: el('teacherPhone').value.trim(),
    assignedClass: el('teacherAssignedClass').value,
    primarySubject: el('teacherPrimarySubject').value,
    loginPassword: el('teacherLoginPassword').value.trim() || undefined,
    attendancePassword: el('teacherAttendancePassword').value.trim() || undefined
  };

  const limitMessage = teacherCombinationLimitMessage(payload, id);
  if (limitMessage) {
    toast(limitMessage, 'error');
    return;
  }

  try {
    const response = await request(id ? `/api/teachers/${id}` : '/api/teachers', {
      method: id ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    await loadTeachers();
    clearTeacherForm();
    renderTeachersList();
    renderDashboardTeachersList();
    renderSectionEditor();
    renderAssignmentEditor();
    toast(response.message, 'success');
  } catch (err) {
    toast(err.message, 'error');
  }
}

function clearTeacherForm() {
  ['teacherId', 'teacherName', 'teacherEmail', 'teacherPhone', 'teacherLoginPassword', 'teacherAttendancePassword']
    .forEach(id => { el(id).value = ''; });
  fillClassSelect(el('teacherAssignedClass'), { selected: el('setupClass').value });
  fillTeacherPrimarySubjectSelect(el('teacherPrimarySubject'), el('teacherAssignedClass').value);
}

async function deleteTeacher(id) {
  if (!confirm('Delete this teacher account and remove assignments?')) return;
  try {
    await request(`/api/teachers/${id}`, { method: 'DELETE' });
    await Promise.all([loadTeachers(), loadClassConfigs()]);
    hydrateSelects();
    await loadSetup();
    toast('Teacher deleted', 'success');
  } catch (err) {
    toast(err.message, 'error');
  }
}

function renderAssignmentEditor() {
  const rows = [];
  setupSections.forEach(section => {
    setupSubjects.forEach(subject => {
      let assignment = setupAssignments.find(item => item.section === section.name && item.subject === subject);
      if (!assignment) {
        assignment = { section: section.name, subject, teacher: '' };
        setupAssignments.push(assignment);
      }
      if (assignment.teacher && !isEligibleSubjectTeacher(assignment.teacher, el('setupClass').value, subject)) {
        assignment.teacher = '';
      }
      rows.push(assignment);
    });
  });
  setupAssignments = rows;

  if (!rows.length) {
    el('assignmentEditor').innerHTML = '<div class="empty-state">Add sections and subjects first.</div>';
    return;
  }

  el('assignmentEditor').innerHTML = rows.map((assignment, index) => `
    <div class="assignment-row">
      <strong>Sec ${escapeHtml(assignment.section)}</strong>
      <span>${escapeHtml(assignment.subject)}</span>
      <select data-assignment-index="${index}" data-assignment-field="teacher">${teacherOptions(teacherId(assignment.teacher) || '', el('setupClass').value, assignment.subject)}</select>
      <span class="code-pill">${escapeHtml(subjectCode(el('setupClass').value, assignment.subject))}</span>
      <span class="muted">${escapeHtml(teacherName(assignment.teacher))}</span>
    </div>
  `).join('');
}

async function saveAssignments() {
  const className = el('setupClass').value;
  try {
    const response = await request(`/api/classes/${encodeURIComponent(className)}/assignments`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ assignments: setupAssignments.filter(item => item.teacher) })
    });
    updateClassConfig(response.data);
    await loadSetup();
    toast(response.message, 'success');
  } catch (err) {
    toast(err.message, 'error');
  }
}

function subjectOptions(selected) {
  return setupSubjects.map(subject => `
    <option value="${escapeHtml(subject)}" ${subject === selected ? 'selected' : ''}>${escapeHtml(subject)}</option>
  `).join('');
}

function renderTimetableEditor() {
  el('timetableEditor').innerHTML = DAY_KEYS.map(day => {
    const slots = setupTimetable[day] || [];
    return `
      <div class="day-board">
        <div class="day-title">${DAY_LABELS[day]}</div>
        ${slots.map((slot, index) => `
          <div class="slot-row">
            <span class="period-label">Period ${escapeHtml(slot.period || index + 1)}</span>
            <input type="time" value="${escapeHtml(slot.startTime || '09:00')}" data-day="${day}" data-index="${index}" data-field="startTime" />
            <input type="time" value="${escapeHtml(slot.endTime || '09:45')}" data-day="${day}" data-index="${index}" data-field="endTime" />
            <select data-day="${day}" data-index="${index}" data-field="subject">${subjectOptions(slot.subject)}</select>
            <button class="btn danger small" data-delete-slot="1" data-day="${day}" data-index="${index}">Remove</button>
          </div>
        `).join('')}
        <div class="add-slot-row">
          <button class="btn secondary small" data-add-slot="${day}">Add Period</button>
        </div>
      </div>
    `;
  }).join('');
}

function updateSlotFromEvent(event) {
  const target = event.target;
  if (!target.dataset.day || !target.dataset.field) return;
  const day = target.dataset.day;
  const index = Number(target.dataset.index);
  const field = target.dataset.field;
  setupTimetable[day][index][field] = target.value;
}

function addSlot(day) {
  if (!setupTimetable[day]) setupTimetable[day] = [];
  setupTimetable[day].push({
    period: setupTimetable[day].length + 1,
    startTime: '09:00',
    endTime: '09:45',
    subject: setupSubjects[0] || 'General'
  });
  renderTimetableEditor();
}

function renumberDay(day) {
  setupTimetable[day] = (setupTimetable[day] || []).map((slot, index) => ({
    ...slot,
    period: index + 1
  }));
}

async function saveTimetable() {
  const className = el('setupClass').value;
  try {
    const response = await request(`/api/classes/${encodeURIComponent(className)}/timetable`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ timetable: setupTimetable })
    });
    updateClassConfig(response.data);
    await loadSetup();
    await updateMarkSchedule();
    await loadDashboard();
    toast(response.message, 'success');
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function applyDefaultTimetable() {
  const className = el('setupClass').value;
  if (!confirm(`Apply default timetable for ${className}?`)) return;
  try {
    const response = await request(`/api/classes/${encodeURIComponent(className)}/timetable/default`, { method: 'POST' });
    updateClassConfig(response.data);
    await loadSetup();
    await updateMarkSchedule();
    toast(response.message, 'success');
  } catch (err) {
    toast(err.message, 'error');
  }
}

document.addEventListener('DOMContentLoaded', () => {
  init().catch(err => toast(err.message, 'error'));
});
