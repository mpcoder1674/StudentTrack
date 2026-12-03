const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { hashPassword, verifyPassword, temporaryPassword } = require('../utils/passwords');
const { issueToken, requireAuth } = require('../utils/auth');
const { safeName, storeUpload, deleteStoredUpload, uploadPath, MAX_FILE_BYTES } = require('../utils/uploads');

test('student password hashing verifies the original password only', async () => {
  const credentials = await hashPassword('Student-Test-Password-1');
  assert.notEqual(credentials.passwordHash, 'Student-Test-Password-1');
  assert.notEqual(credentials.passwordSalt, '');
  assert.equal(await verifyPassword('Student-Test-Password-1', credentials.passwordSalt, credentials.passwordHash), true);
  assert.equal(await verifyPassword('incorrect', credentials.passwordSalt, credentials.passwordHash), false);
});

test('temporary student passwords are generated as non-empty strings', () => {
  const first = temporaryPassword();
  const second = temporaryPassword();
  assert.equal(typeof first, 'string');
  assert.ok(first.length >= 8);
  assert.notEqual(first, second);
});

test('signed sessions accept the correct role and reject invalid access', () => {
  const token = issueToken({ _id: 'student-123', role: 'student' });

  function invoke(authHeader, roles) {
    const req = { get: name => name === 'Authorization' ? authHeader : undefined };
    const res = {
      statusCode: null,
      payload: null,
      status(code) { this.statusCode = code; return this; },
      json(payload) { this.payload = payload; return this; }
    };
    let calledNext = false;
    requireAuth(roles)(req, res, () => { calledNext = true; });
    return { req, res, calledNext };
  }

  const accepted = invoke(`Bearer ${token}`, ['student']);
  assert.equal(accepted.calledNext, true);
  assert.equal(accepted.req.auth.role, 'student');

  const wrongRole = invoke(`Bearer ${token}`, ['admin']);
  assert.equal(wrongRole.calledNext, false);
  assert.equal(wrongRole.res.statusCode, 403);

  const missingToken = invoke(undefined, ['student']);
  assert.equal(missingToken.calledNext, false);
  assert.equal(missingToken.res.statusCode, 401);

  const tamperedToken = invoke(`${token.split('.')[0]}.invalid`, ['student']);
  assert.equal(tamperedToken.calledNext, false);
  assert.equal(tamperedToken.res.statusCode, 401);
});

test('upload names are reduced to safe basenames', () => {
  assert.equal(safeName('..\\private\\marks.txt'), 'marks.txt');
  assert.equal(safeName('report\r\n.txt'), 'report__.txt');
});

test('upload storage accepts an allowed file and rejects unsupported or oversized files', async () => {
  let stored;
  try {
    stored = await storeUpload({ name: 'automated-test.txt', data: 'data:text/plain;base64,SGVsbG8=' });
    assert.equal(stored.originalName, 'automated-test.txt');
    assert.equal(stored.size, 5);
    assert.ok(await fs.stat(uploadPath(stored.storageName)));

    await assert.rejects(
      storeUpload({ name: 'program.exe', data: 'data:application/octet-stream;base64,SGVsbG8=' }),
      /File type not supported/
    );

    const oversizedData = `data:text/plain;base64,${Buffer.alloc(MAX_FILE_BYTES + 1, 65).toString('base64')}`;
    await assert.rejects(
      storeUpload({ name: 'oversized.txt', data: oversizedData }),
      /smaller than 10 MB/
    );
  } finally {
    if (stored) await deleteStoredUpload(stored.storageName);
  }
});
