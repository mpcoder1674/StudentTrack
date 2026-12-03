const crypto = require('crypto');
const { promisify } = require('util');

const scrypt = promisify(crypto.scrypt);

async function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const derived = await scrypt(String(password), salt, 64);
  return { passwordSalt: salt, passwordHash: derived.toString('hex') };
}

async function verifyPassword(password, salt, expectedHash) {
  if (!salt || !expectedHash) return false;
  const actual = await scrypt(String(password), salt, 64);
  const expected = Buffer.from(expectedHash, 'hex');
  return expected.length === actual.length && crypto.timingSafeEqual(actual, expected);
}

function temporaryPassword() {
  return crypto.randomBytes(7).toString('base64url');
}

module.exports = { hashPassword, verifyPassword, temporaryPassword };
