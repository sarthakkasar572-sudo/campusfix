const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const { getDb, toPlain } = require('../db/database');
const { sanitizeUser, setAuthCookie, clearAuthCookie, requireAuth } = require('../middleware/auth');

const router = express.Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Please try again in a few minutes.' }
});

// POST /api/auth/register — always creates a 'student' account (never admin)
router.post('/register', authLimiter, (req, res) => {
  const fullName = String(req.body.full_name || '').trim();
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const studentId = String(req.body.student_id_or_roll || '').trim();
  const phone = String(req.body.phone || '').trim();

  if (fullName.length < 2 || fullName.length > 100) {
    return res.status(400).json({ error: 'Full name must be between 2 and 100 characters.' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }
  if (password.length < 8 || password.length > 128) {
    return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
  }

  const db = getDb();
  const existing = toPlain(db.prepare('SELECT id FROM users WHERE email = ?').get(email));
  if (existing) {
    return res.status(409).json({ error: 'An account with this email already exists.' });
  }

  const passwordHash = bcrypt.hashSync(password, 10);
  const info = db
    .prepare(
      `INSERT INTO users (full_name, email, password_hash, role, student_id_or_roll, phone)
       VALUES (?, ?, ?, 'student', ?, ?)`
    )
    .run(fullName, email, passwordHash, studentId.slice(0, 40), phone.slice(0, 20));

  const user = toPlain(
    db
      .prepare(
        'SELECT id, full_name, email, role, student_id_or_roll, department_id, phone, created_at FROM users WHERE id = ?'
      )
      .get(Number(info.lastInsertRowid))
  );

  setAuthCookie(res, user);
  return res.status(201).json({ user: sanitizeUser(user) });
});

// POST /api/auth/login
router.post('/login', authLimiter, (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');

  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required.' });
  }

  const db = getDb();
  const user = toPlain(db.prepare('SELECT * FROM users WHERE email = ?').get(email));
  if (!user || !user.is_active) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }

  const valid = bcrypt.compareSync(password, user.password_hash);
  if (!valid) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }

  setAuthCookie(res, user);
  return res.json({ user: sanitizeUser(user) });
});

// POST /api/auth/logout
router.post('/logout', (_req, res) => {
  clearAuthCookie(res);
  return res.json({ message: 'Logged out successfully.' });
});

// GET /api/auth/me
router.get('/me', requireAuth, (req, res) => {
  return res.json({ user: sanitizeUser(req.user) });
});

module.exports = router;
