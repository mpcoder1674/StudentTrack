const crypto = require('crypto');

const runtimeSecret = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

function sign(value) {
  return crypto.createHmac('sha256', runtimeSecret).update(value).digest('base64url');
}

function issueToken(user) {
  const payload = Buffer.from(JSON.stringify({
    sub: String(user._id),
    role: user.role,
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000
  })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

function readToken(token) {
  const [payload, signature] = String(token || '').split('.');
  if (!payload || !signature) return null;
  const expected = Buffer.from(sign(payload));
  const received = Buffer.from(signature);
  if (expected.length !== received.length || !crypto.timingSafeEqual(expected, received)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return data.exp > Date.now() ? data : null;
  } catch {
    return null;
  }
}

function requireAuth(roles = []) {
  const allowed = Array.isArray(roles) ? roles : [roles];
  return (req, res, next) => {
    const token = req.get('Authorization')?.replace(/^Bearer\s+/i, '');
    const identity = readToken(token);
    if (!identity) return res.status(401).json({ success: false, message: 'Please log in again' });
    if (allowed.length && !allowed.includes(identity.role)) {
      return res.status(403).json({ success: false, message: 'Your account cannot access this page' });
    }
    req.auth = identity;
    next();
  };
}

module.exports = { issueToken, requireAuth };
