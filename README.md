# StudentTrack

StudentTrack is a class-and-section-based attendance and results management system built with Node.js, Express, and MongoDB. It includes Admin, Subject Teacher, Class Teacher, and Student pages, plus assignment and project submissions.

The system uses classes and sections only. It does not use department, branch, semester, academic-year, SGPA, or CGPA fields.

## Run from PowerShell

Requirements: Node.js 18 or later and a running MongoDB service (local MongoDB or MongoDB Atlas).

Copy and run these commands from any PowerShell window:

```powershell
Set-Location -LiteralPath "C:\Users\Admin\OneDrive\Pictures\Documents\Desktop\ATTENDANCE MANAGEMENT SYSTEM"
npm.cmd install
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
npm.cmd start
```

Open [http://localhost:3000](http://localhost:3000) in a browser. If this project folder is somewhere else, change the path in `Set-Location` to that folder.

The default local database address is `mongodb://127.0.0.1:27017/attendance_db`. Edit `.env` to use another database or port. Set `SESSION_SECRET` to a long random value and keep it stable between server restarts; changing it signs everyone out. Start MongoDB before starting StudentTrack.

To stop the server, press `Ctrl+C` in the terminal running `npm.cmd start`.

## Automated Tests

Run the helper-level automated tests from the project folder:

```powershell
npm.cmd test
```

The current suite checks student password hashing, session role validation, upload filenames, and upload type/size limits. It does not yet run database-backed API or browser end-to-end tests. See [TESTING_REPORT.md](TESTING_REPORT.md) for the latest test coverage, results, security findings, and environment limitations.

## Login Accounts

### Admin

```text
Role: Admin
Username: admin
Password: admin123
```

Admin manages classes, sections, subjects, timetables, teachers, class and subject teacher assignments, and student accounts. The Students page requires choosing a class and section before showing its roster. Admin can create, edit, activate/deactivate, and delete student accounts, and can set or generate student login passwords.

### Subject Teacher

Use the Subject Teacher role, teacher email, and login password. The demo seed includes:

```text
Role: Subject Teacher
Email: 1st-standard-a-english@school.demo
Login password: 1engl1001
Attendance password: engl1001
Subject: English
Subject code: ENGL
```

The Subject Teacher page supports assigned-section attendance, marks for IA-1 through IA-4, Preparatory, Mid-Semester Exam, Final Exam, and Laboratory, plus assignment and project publishing. Save keeps marks as that teacher's draft. Finalise publishes them to the class teacher and student portal; finalised marks cannot be edited.

Teachers can attach a question or project brief, set a deadline and maximum marks, review student submissions, and enter marks and feedback. Project work also supports milestone lists, progress updates, and documentation uploads.

### Class Teacher

Use the Class Teacher role and the assigned teacher email and login password. Demo seed assigns the first subject teacher in each section as its class teacher. For example:

```text
Role: Class Teacher
Email: 1st-standard-a-english@school.demo
Login password: 1engl1001
```

The Class Teacher page shows Student Data cards for the teacher's assigned section. Opening a card shows personal details, attendance totals and percentage, and finalised marks. Class teachers can also view attendance reports and manage students in their assigned section.

### Student

Admin creates student accounts. Students sign in with their Student ID/USN or email and the password set by Admin. The demo seed password is `Student@123`; one sample Student ID is `1ST-STANDARD-A-01`.

Each student has an individual dashboard with profile/contact details, skills and certifications, daily, monthly, and subject attendance, low-attendance alerts below 75%, finalised marks and previous records, assignments, and project progress. Students can submit files before the deadline; uploads close at the deadline. Teachers can then see each student's submission status and evaluate submitted work.

Low-attendance alerts are in-app notifications. This version does not send email or SMS notifications.

## Create Demo Data

Start the server, sign in as Admin, then run this PowerShell command in a second terminal. It creates or refreshes the demonstration classes, sections, students, teachers, and assignments:

```powershell
$adminLogin = Invoke-RestMethod -Uri "http://127.0.0.1:3000/api/auth/login" -Method Post -ContentType "application/json" -Body (@{ role = "admin"; email = "admin"; password = "admin123" } | ConvertTo-Json)
Invoke-RestMethod -Uri "http://127.0.0.1:3000/api/seed/demo" -Method Post -Headers @{ Authorization = "Bearer $($adminLogin.data.token)" }
```

Demo data covers classes `1st Standard` through `2nd PUC`, sections A/B/C, 20 students per section, and subject teacher assignments. Demo student accounts use `Student@123`.

## Main Features

- Signed-in, role-based access for Admin, Subject Teacher, Class Teacher, and Student
- Class, section, subject, teacher, and timetable management
- Daily subject-wise attendance, class reports, and student attendance summaries
- Automatic in-app warning when a student's subject attendance falls below 75%
- Draft and finalised assessment marks, with finalised marks visible to class teachers and students
- Student profile management, parent contacts, photo URL, skills, and certifications
- Subject performance summaries and previous finalised assessment records
- Teacher-uploaded assignment questions and project briefs
- Student file submissions, due dates, submission status, project progress, milestones, evaluation, and feedback
- Private local file storage in the `uploads` folder; uploaded files are available only through authenticated routes

Each uploaded file is limited to 10 MB. Supported file types are PDF, Office documents, CSV/text, common images, and ZIP files. Back up the MongoDB database and the `uploads` folder together.

## Important Run Notes

- `npm.cmd start` runs the production server. `npm.cmd run dev` runs it with Node's watch mode.
- If port 3000 is busy, change `PORT` in `.env` or stop the other server process.
- Check whether StudentTrack is responding with `Invoke-RestMethod http://127.0.0.1:3000/api/health`.
- Admin credentials above are demonstration credentials. Change them in `routes/auth.js` before using the application outside a local demo; this project currently uses a fixed demo Admin login.
- Teacher login passwords are managed as plain values by the existing teacher model. Student passwords are stored as salted hashes.

## Project Structure

```text
.
|-- server.js
|-- .env.example
|-- package.json
|-- models/
|   |-- Assignment.js
|   |-- Attendance.js
|   |-- ClassConfig.js
|   |-- Notification.js
|   |-- Result.js
|   |-- Student.js
|   |-- Submission.js
|   `-- Teacher.js
|-- routes/
|   |-- attendance.js
|   |-- auth.js
|   |-- classes.js
|   |-- results.js
|   |-- seed.js
|   |-- studentPortal.js
|   |-- students.js
|   |-- teachers.js
|   `-- work.js
|-- utils/
|   |-- attendanceNotifications.js
|   |-- auth.js
|   |-- passwords.js
|   `-- uploads.js
`-- public/
    |-- app.js
    |-- index.html
    `-- styles.css
```

## API Overview

Except for health check and login, API routes require the `Authorization: Bearer <token>` header. Tokens are issued by login and expire after seven days.

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/auth/login` | Admin, teacher, class teacher, or student login |
| GET | `/api/health` | Server and database status |
| GET/PUT | `/api/classes` and `/api/classes/:className/...` | Class settings, subjects, sections, assignments, timetable |
| GET/POST/PUT/DELETE | `/api/teachers` and `/api/teachers/:id` | Admin teacher management |
| GET/POST/PUT/DELETE | `/api/students` and `/api/students/:id` | Student roster and account management |
| GET/POST/PUT/DELETE | `/api/attendance/...` | Attendance sessions, records, and reports |
| GET/PUT | `/api/results/subject` | Subject teacher assessment marks: load/save/finalise |
| GET | `/api/results/class-teacher` | Assigned class teacher's student data and finalised marks |
| GET/PUT | `/api/student-portal` and `/api/student-portal/profile` | Student dashboard and profile |
| GET/POST | `/api/work/teacher/assignments` | Subject teacher assignment/project publishing and list |
| GET/PUT | `/api/work/student/assignments` | Student work list and submission |
| PUT | `/api/work/teacher/assignments/:id/evaluate/:studentId` | Evaluate a student's submission |
| GET | `/api/work/files/:fileId` | Authenticated question or submission download |
| POST | `/api/seed/demo` | Admin-only demo data setup |

Use the web interface for the complete workflows; detailed route validation and allowed roles are enforced by the server.

Powershell:
Set-Location -LiteralPath "C:\Users\Admin\OneDrive\Pictures\Documents\Desktop\ATTENDANCE MANAGEMENT SYSTEM"
npm.cmd install
npm.cmd start
