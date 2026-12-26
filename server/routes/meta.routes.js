const express = require('express');
const config = require('../config');
const { getDb, toPlain, toPlainAll } = require('../db/database');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

// GET /api/health
router.get('/health', (_req, res) => {
  try {
    const db = getDb();
    db.prepare('SELECT 1 AS ok').get();
    res.json({
      status: 'ok',
      service: 'CampusFix API',
      ai_mode: config.aiServiceUrl ? 'python-ai' : 'rule-based-preview',
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    console.error('[health] DB error:', err);
    res.status(500).json({ status: 'error', error: 'Database unavailable.' });
  }
});

// GET /api/stats/public — safe aggregate counters for the landing page (no PII)
router.get('/stats/public', (_req, res) => {
  const db = getDb();
  const total = toPlain(db.prepare('SELECT COUNT(*) AS count FROM complaints').get()).count;
  const resolved = toPlain(
    db.prepare("SELECT COUNT(*) AS count FROM complaints WHERE status = 'resolved'").get()
  ).count;
  const active = toPlain(
    db
      .prepare(
        "SELECT COUNT(*) AS count FROM complaints WHERE status IN ('submitted', 'under_review', 'in_progress')"
      )
      .get()
  ).count;
  const deptCount = toPlain(db.prepare('SELECT COUNT(*) AS count FROM departments').get()).count;
  const avgRow = toPlain(db.prepare('SELECT ROUND(AVG(rating), 1) AS avg_rating FROM feedback').get());

  res.json({
    total_complaints: total,
    resolved_complaints: resolved,
    active_complaints: active,
    departments_count: deptCount,
    average_rating: avgRow && avgRow.avg_rating ? avgRow.avg_rating : null
  });
});

// GET /api/departments
router.get('/departments', (_req, res) => {
  const db = getDb();
  const rows = toPlainAll(db.prepare('SELECT id, name, description, contact_email FROM departments ORDER BY name ASC').all());
  res.json({ departments: rows });
});

// GET /api/categories
router.get('/categories', (_req, res) => {
  const db = getDb();
  const rows = toPlainAll(
    db
      .prepare(
        `SELECT c.id, c.name, c.department_id, c.default_priority, d.name AS department_name
         FROM categories c
         JOIN departments d ON d.id = c.department_id
         ORDER BY d.name ASC, c.name ASC`
      )
      .all()
  );
  res.json({ categories: rows });
});

// POST /api/admin/categories
router.post('/admin/categories', requireAuth, requireRole('admin'), (req, res) => {
  const name = String(req.body.name || '').trim();
  const departmentId = Number(req.body.department_id);
  const defaultPriority = String(req.body.default_priority || 'medium');

  if (name.length < 2 || name.length > 80) {
    return res.status(400).json({ error: 'Category name must be between 2 and 80 characters.' });
  }
  if (!Number.isInteger(departmentId) || departmentId <= 0) {
    return res.status(400).json({ error: 'Valid department_id is required.' });
  }
  if (!config.allowedPriorities.includes(defaultPriority)) {
    return res.status(400).json({ error: 'Invalid default priority.' });
  }

  const db = getDb();
  const dept = toPlain(db.prepare('SELECT id FROM departments WHERE id = ?').get(departmentId));
  if (!dept) return res.status(404).json({ error: 'Department not found.' });

  try {
    const info = db
      .prepare('INSERT INTO categories (name, department_id, default_priority) VALUES (?, ?, ?)')
      .run(name, departmentId, defaultPriority);
    const created = toPlain(db.prepare('SELECT * FROM categories WHERE id = ?').get(Number(info.lastInsertRowid)));
    return res.status(201).json({ category: created });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'A category with that name already exists.' });
    }
    throw err;
  }
});

// PATCH /api/admin/categories/:id
router.patch('/admin/categories/:id', requireAuth, requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const existing = toPlain(db.prepare('SELECT * FROM categories WHERE id = ?').get(id));
  if (!existing) return res.status(404).json({ error: 'Category not found.' });

  const name = req.body.name !== undefined ? String(req.body.name).trim() : existing.name;
  const departmentId = req.body.department_id !== undefined ? Number(req.body.department_id) : existing.department_id;
  const defaultPriority =
    req.body.default_priority !== undefined ? String(req.body.default_priority) : existing.default_priority;

  if (name.length < 2 || name.length > 80) {
    return res.status(400).json({ error: 'Category name must be between 2 and 80 characters.' });
  }
  if (!config.allowedPriorities.includes(defaultPriority)) {
    return res.status(400).json({ error: 'Invalid default priority.' });
  }

  try {
    db.prepare('UPDATE categories SET name = ?, department_id = ?, default_priority = ? WHERE id = ?').run(
      name,
      departmentId,
      defaultPriority,
      id
    );
    const updated = toPlain(db.prepare('SELECT * FROM categories WHERE id = ?').get(id));
    return res.json({ category: updated });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'Category name already exists.' });
    }
    throw err;
  }
});

module.exports = router;
