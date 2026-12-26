const jwt = require('jsonwebtoken');
const config = require('../config');
const { getDb, toPlain } = require('../db/database');

function sanitizeUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    full_name: user.full_name,
    email: user.email,
    role: user.role,
    student_id_or_roll: user.student_id_or_roll || '',
    department_id: user.department_id || null,
    phone: user.phone || '',
    created_at: user.created_at
  };
}

function setAuthCookie(res, user) {
  const token = jwt.sign(
    { sub: user.id, role: user.role },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn }
  );
  res.cookie(config.cookieName, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.isProduction,
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/'
  });
}

function clearAuthCookie(res) {
  res.clearCookie(config.cookieName, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.isProduction,
    path: '/'
  });
}

function loadUserFromCookie(req) {
  const token = req.cookies && req.cookies[config.cookieName];
  if (!token) return null;
  try {
    const payload = jwt.verify(token, config.jwtSecret);
    const db = getDb();
    const user = toPlain(
      db
        .prepare(
          'SELECT id, full_name, email, role, student_id_or_roll, department_id, phone, is_active, created_at FROM users WHERE id = ?'
        )
        .get(payload.sub)
    );
    if (!user || !user.is_active) return null;
    return user;
  } catch {
    return null;
  }
}

function requireAuth(req, res, next) {
  const user = loadUserFromCookie(req);
  if (!user) {
    return res.status(401).json({ error: 'Please log in to continue.' });
  }
  req.user = user;
  next();
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Please log in to continue.' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: 'You do not have permission to perform this action.' });
    }
    next();
  };
}

module.exports = {
  sanitizeUser,
  setAuthCookie,
  clearAuthCookie,
  requireAuth,
  requireRole
};
