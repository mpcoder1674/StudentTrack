# StudentTrack Testing Report

**Run date:** 30 November 2026  
**Test target:** StudentTrack attendance and results management website  
**Overall result:** Partial pass. The checked Admin smoke-test path and the new helper-level automated tests passed. The full test matrix was not run because the shell test environment cannot reach the desktop app's MongoDB service, and the browser safety layer stopped the native Edge check.

## Results by Testing Type

| Testing type | Result | Evidence and limits |
| --- | --- | --- |
| Functional testing | **Partial pass** | Admin login succeeded. Selecting `1st Standard` and section `A` loaded 20 student rows. The student edit modal opened. Teacher, Class Teacher, Student, marks, and submission workflows were not exercised end to end. |
| UI testing | **Pass for checked desktop views** | StudentTrack title, login controls, Admin dashboard, class/section filters, and student roster displayed. At the captured 528 px viewport height, the edit modal was 488 px high and stayed inside the viewport. Its form scrolled internally (347 px client height / 911 px content height), with the Save/Cancel bar visible. |
| Integration testing | **Partial pass** | Admin login loaded the dashboard, which reported MongoDB connected and displayed the aggregate student count. This confirms the checked browser/API/database path. Results, attendance writes, notifications, and assignment submission were not integration-tested. |
| Performance testing | **Not run** | No concurrent-load or response-time benchmark was run. The browser smoke-test timings are not treated as a performance benchmark. |
| Security testing | **Partial pass with findings** | A direct unauthenticated `GET /api/students` request returned `Please log in again`. Static code review found security issues listed below. No penetration test was performed. |
| Compatibility testing | **Partial / unverified** | The site was checked in the Codex in-app browser only. Native Edge automation was stopped by the browser safety layer; Chrome and Firefox were not tested. |
| Usability testing | **Partial pass** | The Admin class/section selection and student edit form were usable in the checked view. The form scroll keeps its action buttons visible. Mobile, keyboard-only, and assistive-technology use were not tested. |
| Regression testing | **Partial pass** | Admin login, the filtered roster, and edit-modal layout passed a manual smoke check. The five new helper-level tests passed. Full role and database workflow regression coverage is not present yet. |

## Automated Tests Added

Run from the project directory:

```powershell
npm.cmd test
```

The current suite uses Node's built-in test runner and covers:

- Student password hashing and verification
- Temporary password generation
- Signed session acceptance, wrong-role rejection, missing-token rejection, and tampered-token rejection
- Safe upload filenames
- Accepted upload storage and unsupported/oversized upload rejection

**Latest run:** 5 tests passed, 0 failed. JavaScript syntax checks also passed.

These are helper-level tests. They do not replace database-backed API tests or browser end-to-end tests.

## Security Findings

1. **Fixed Admin credentials are hard-coded.** `routes/auth.js` accepts the demonstration Admin credential pair directly in source code. Replace this with configurable, hashed Admin credentials before using the site with real student data.
2. **Teacher passwords are stored as plain text.** `models/Teacher.js` stores login and attendance passwords as ordinary fields; the teacher routes also return those values to Admin screens. Store hashes and provide a controlled reset flow instead.

## Environment Limitations

The desktop browser can reach the existing site at `127.0.0.1:3000`, but the command-line test environment cannot reach that desktop MongoDB port. The live checks therefore avoided writing test records to the existing database. The same isolation prevented a safe database-backed integration and load test. The native Edge check was also stopped by the computer-use safety layer because it could not verify the current URL.

## Recommended Next Test Pass

Run API and browser end-to-end tests against a disposable MongoDB database, then run a modest concurrent read benchmark against that isolated server. Repeat the UI checks in Chrome and Edge, and add mobile viewport, keyboard navigation, and screen-reader checks. Re-run the regression suite after replacing the hard-coded/plain-text credential handling.
