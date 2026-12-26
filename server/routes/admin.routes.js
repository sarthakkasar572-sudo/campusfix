const express = require('express');
const config = require('../config');
const { getDb, toPlain, toPlainAll, createNotification } = require('../db/database');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

// Protect all /api/admin/* endpoints
router.use(requireAuth, requireRole('admin'));

// GET /api/admin/complaints
router.get('/complaints', (req, res) => {
  const status = String(req.query.status || '').trim();
  const priority = String(req.query.priority || '').trim();
  const departmentId = Number(req.query.department_id || 0);
  const categoryId = Number(req.query.category_id || 0);
  const q = String(req.query.q || '').trim();

  const where = ['1=1'];
  const params = [];

  if (status && config.allowedStatuses.includes(status)) {
    where.push('c.status = ?');
    params.push(status);
  }
  if (priority && config.allowedPriorities.includes(priority)) {
    where.push('c.priority = ?');
    params.push(priority);
  }
  if (Number.isInteger(departmentId) && departmentId > 0) {
    where.push('cat.department_id = ?');
    params.push(departmentId);
  }
  if (Number.isInteger(categoryId) && categoryId > 0) {
    where.push('c.category_id = ?');
    params.push(categoryId);
  }
  if (q) {
    where.push('(c.ticket_code LIKE ? OR c.title LIKE ? OR c.location_building LIKE ? OR c.description LIKE ?)');
    const like = `%${q}%`;
    params.push(like, like, like, like);
  }

  const db = getDb();
  const rows = toPlainAll(
    db
      .prepare(
        `SELECT c.*, cat.name AS category_name, d.id AS department_id, d.name AS department_name,
                u.full_name AS student_name, u.email AS student_email, u.student_id_or_roll AS student_roll,
                a.full_name AS assigned_admin_name,
                (SELECT COUNT(*) FROM complaint_attachments att WHERE att.complaint_id = c.id) AS attachment_count
         FROM complaints c
         JOIN categories cat ON cat.id = c.category_id
         JOIN departments d ON d.id = cat.department_id
         JOIN users u ON u.id = c.student_id
         LEFT JOIN users a ON a.id = c.assigned_admin_id
         WHERE ${where.join(' AND ')}
         ORDER BY
           CASE c.priority WHEN 'urgent' THEN 1 WHEN 'high' THEN 2 WHEN 'medium' THEN 3 ELSE 4 END ASC,
           c.id DESC`
      )
      .all(...params)
  );

  const formatted = rows.map((row) => ({
    id: row.id,
    ticket_code: row.ticket_code,
    student_name: row.is_anonymous ? 'Anonymous Student' : row.student_name,
    student_email: row.is_anonymous ? 'hidden@privacy' : row.student_email,
    student_roll: row.is_anonymous ? 'Hidden' : row.student_roll,
    category_id: row.category_id,
    category_name: row.category_name,
    department_id: row.department_id,
    department_name: row.department_name,
    assigned_admin_id: row.assigned_admin_id,
    assigned_admin_name: row.assigned_admin_name || null,
    title: row.title,
    location_building: row.location_building,
    location_room: row.location_room || '',
    priority: row.priority,
    status: row.status,
    is_anonymous: Boolean(row.is_anonymous),
    attachment_count: row.attachment_count || 0,
    created_at: row.created_at,
    updated_at: row.updated_at,
    resolved_at: row.resolved_at
  }));

  res.json({ complaints: formatted });
});

// PATCH /api/admin/complaints/:id/status
router.patch('/complaints/:id/status', (req, res) => {
  const id = Number(req.params.id);
  const newStatus = String(req.body.status || '').trim();
  const note = String(req.body.note || '').trim();

  if (!config.allowedStatuses.includes(newStatus)) {
    return res.status(400).json({ error: 'Invalid status value.' });
  }
  if (note.length > 800) {
    return res.status(400).json({ error: 'Status note must be 800 characters or less.' });
  }

  const db = getDb();
  const complaint = toPlain(db.prepare('SELECT * FROM complaints WHERE id = ?').get(id));
  if (!complaint) return res.status(404).json({ error: 'Complaint not found.' });

  const resolvedAt = newStatus === 'resolved' ? new Date().toISOString() : complaint.resolved_at;
  const assignedAdminId = complaint.assigned_admin_id || req.user.id;

  db.prepare(
    `UPDATE complaints
     SET status = ?, assigned_admin_id = ?, resolved_at = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(newStatus, assignedAdminId, resolvedAt, id);

  db.prepare(
    `INSERT INTO complaint_updates (complaint_id, updated_by, old_status, new_status, note)
     VALUES (?, ?, ?, ?, ?)`
  ).run(
    id,
    req.user.id,
    complaint.status,
    newStatus,
    note || `Status changed from ${complaint.status.replace('_', ' ')} to ${newStatus.replace('_', ' ')}.`
  );

  createNotification(db, {
    userId: complaint.student_id,
    complaintId: id,
    title: `${complaint.ticket_code} is now ${newStatus.replace('_', ' ')}`,
    message: note || `Your complaint "${complaint.title}" moved to ${newStatus.replace('_', ' ')}.`
  });

  const updated = toPlain(db.prepare('SELECT * FROM complaints WHERE id = ?').get(id));
  return res.json({ complaint: updated });
});

// PATCH /api/admin/complaints/:id/assign
router.patch('/complaints/:id/assign', (req, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const complaint = toPlain(db.prepare('SELECT * FROM complaints WHERE id = ?').get(id));
  if (!complaint) return res.status(404).json({ error: 'Complaint not found.' });

  const priority =
    req.body.priority !== undefined ? String(req.body.priority).trim().toLowerCase() : complaint.priority;
  if (!config.allowedPriorities.includes(priority)) {
    return res.status(400).json({ error: 'Invalid priority value.' });
  }

  let assignedAdminId = complaint.assigned_admin_id;
  if (req.body.assigned_admin_id !== undefined) {
    if (req.body.assigned_admin_id === null || req.body.assigned_admin_id === '') {
      assignedAdminId = null;
    } else {
      const candidate = Number(req.body.assigned_admin_id);
      const adminRow = toPlain(
        db.prepare("SELECT id FROM users WHERE id = ? AND role = 'admin'").get(candidate)
      );
      if (!adminRow) return res.status(400).json({ error: 'Assigned user must be an admin.' });
      assignedAdminId = adminRow.id;
    }
  }

  db.prepare(
    `UPDATE complaints SET assigned_admin_id = ?, priority = ?, updated_at = datetime('now') WHERE id = ?`
  ).run(assignedAdminId, priority, id);

  if (priority !== complaint.priority) {
    db.prepare(
      `INSERT INTO complaint_updates (complaint_id, updated_by, old_status, new_status, note)
       VALUES (?, ?, ?, ?, ?)`
    ).run(id, req.user.id, complaint.status, complaint.status, `Priority updated to ${priority.toUpperCase()}.`);
  }

  const updated = toPlain(db.prepare('SELECT * FROM complaints WHERE id = ?').get(id));
  return res.json({ complaint: updated });
});

// GET /api/admin/analytics/summary
router.get('/analytics/summary', (_req, res) => {
  const db = getDb();
  const total = toPlain(db.prepare('SELECT COUNT(*) AS count FROM complaints').get()).count;
  const studentCount = toPlain(db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'student'").get()).count;

  const byStatusRaw = toPlainAll(db.prepare('SELECT status, COUNT(*) AS count FROM complaints GROUP BY status').all());
  const byStatus = { submitted: 0, under_review: 0, in_progress: 0, resolved: 0, rejected: 0 };
  for (const r of byStatusRaw) byStatus[r.status] = r.count;

  const byPriorityRaw = toPlainAll(db.prepare('SELECT priority, COUNT(*) AS count FROM complaints GROUP BY priority').all());
  const byPriority = { low: 0, medium: 0, high: 0, urgent: 0 };
  for (const r of byPriorityRaw) byPriority[r.priority] = r.count;

  const byDepartment = toPlainAll(
    db
      .prepare(
        `SELECT d.name, COUNT(c.id) AS count
         FROM departments d
         LEFT JOIN categories cat ON cat.department_id = d.id
         LEFT JOIN complaints c ON c.category_id = cat.id
         GROUP BY d.id
         ORDER BY count DESC, d.name ASC`
      )
      .all()
  );

  const avgRatingRow = toPlain(db.prepare('SELECT ROUND(AVG(rating), 2) AS avg_rating, COUNT(*) AS count FROM feedback').get());

  res.json({
    total_complaints: total,
    student_count: studentCount,
    by_status: byStatus,
    by_priority: byPriority,
    by_department: byDepartment,
    feedback_avg: avgRatingRow ? avgRatingRow.avg_rating : null,
    feedback_count: avgRatingRow ? avgRatingRow.count : 0
  });
});

// GET /api/admin/users — never exposes password_hash
router.get('/users', (_req, res) => {
  const db = getDb();
  const users = toPlainAll(
    db
      .prepare(
        `SELECT id, full_name, email, role, student_id_or_roll, phone, is_active, created_at
         FROM users ORDER BY role ASC, id DESC`
      )
      .all()
  );
  res.json({ users });
});

function csvCell(value) {
  let str = String(value ?? '');
  // Prevent CSV formula injection when opened in Excel/Sheets
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

// GET /api/admin/complaints/export/csv — download filtered report as CSV
router.get('/complaints/export/csv', (req, res) => {
  const status = String(req.query.status || '').trim();
  const priority = String(req.query.priority || '').trim();
  const departmentId = Number(req.query.department_id || 0);

  const where = ['1=1'];
  const params = [];
  if (status && config.allowedStatuses.includes(status)) {
    where.push('c.status = ?');
    params.push(status);
  }
  if (priority && config.allowedPriorities.includes(priority)) {
    where.push('c.priority = ?');
    params.push(priority);
  }
  if (Number.isInteger(departmentId) && departmentId > 0) {
    where.push('cat.department_id = ?');
    params.push(departmentId);
  }

  const db = getDb();
  const rows = toPlainAll(
    db
      .prepare(
        `SELECT c.ticket_code, c.title, c.location_building, c.location_room,
                cat.name AS category_name, d.name AS department_name,
                c.priority, c.status, c.is_anonymous,
                u.full_name AS student_name, u.student_id_or_roll AS student_roll,
                c.created_at, c.resolved_at
         FROM complaints c
         JOIN categories cat ON cat.id = c.category_id
         JOIN departments d ON d.id = cat.department_id
         JOIN users u ON u.id = c.student_id
         WHERE ${where.join(' AND ')}
         ORDER BY c.id DESC`
      )
      .all(...params)
  );

  const header = [
    'Ticket Code',
    'Title',
    'Department',
    'Category',
    'Building',
    'Room',
    'Reporter',
    'Roll ID',
    'Priority',
    'Status',
    'Created At',
    'Resolved At'
  ]
    .map(csvCell)
    .join(',');

  const lines = rows.map((r) =>
    [
      r.ticket_code,
      r.title,
      r.department_name,
      r.category_name,
      r.location_building,
      r.location_room || '',
      r.is_anonymous ? 'Anonymous Student' : r.student_name,
      r.is_anonymous ? 'Hidden' : r.student_roll || '',
      r.priority,
      r.status,
      r.created_at,
      r.resolved_at || ''
    ]
      .map(csvCell)
      .join(',')
  );

  const csv = [header, ...lines].join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="campusfix-report.csv"');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.send(csv);
});

// GET /api/admin/complaints/:id/ai-insights
router.get('/complaints/:id/ai-insights', (req, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const insight = toPlain(
    db.prepare('SELECT * FROM ai_analyses WHERE complaint_id = ? ORDER BY id DESC LIMIT 1').get(id)
  );
  res.json({ ai_insight: insight || null });
});

module.exports = router;
