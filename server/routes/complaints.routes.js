const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const config = require('../config');
const { getDb, toPlain, toPlainAll, generateTicketCode, createNotification } = require('../db/database');
const { requireAuth } = require('../middleware/auth');
const { uploadPhoto } = require('../middleware/upload');
const { analyzeComplaint } = require('../services/aiClient');

const router = express.Router();

function formatComplaintRow(row, viewerRole) {
  if (!row) return null;
  const isAnon = Boolean(row.is_anonymous);
  const hideIdentity = isAnon && viewerRole === 'admin';
  return {
    id: row.id,
    ticket_code: row.ticket_code,
    student_id: hideIdentity ? null : row.student_id,
    student_name: hideIdentity ? 'Anonymous Student' : row.student_name,
    student_email: hideIdentity ? 'hidden@privacy' : row.student_email,
    student_roll: hideIdentity ? 'Hidden' : row.student_roll,
    category_id: row.category_id,
    category_name: row.category_name,
    department_id: row.department_id,
    department_name: row.department_name,
    assigned_admin_id: row.assigned_admin_id,
    assigned_admin_name: row.assigned_admin_name || null,
    title: row.title,
    description: row.description,
    location_building: row.location_building,
    location_room: row.location_room || '',
    priority: row.priority,
    status: row.status,
    is_anonymous: isAnon,
    created_at: row.created_at,
    updated_at: row.updated_at,
    resolved_at: row.resolved_at,
    attachment_count: row.attachment_count || 0
  };
}

function getFullComplaintPayload(db, complaintId, viewer) {
  const row = toPlain(
    db
      .prepare(
        `SELECT c.*,
                cat.name AS category_name,
                d.id AS department_id,
                d.name AS department_name,
                u.full_name AS student_name,
                u.email AS student_email,
                u.student_id_or_roll AS student_roll,
                a.full_name AS assigned_admin_name,
                (SELECT COUNT(*) FROM complaint_attachments att WHERE att.complaint_id = c.id) AS attachment_count
         FROM complaints c
         JOIN categories cat ON cat.id = c.category_id
         JOIN departments d ON d.id = cat.department_id
         JOIN users u ON u.id = c.student_id
         LEFT JOIN users a ON a.id = c.assigned_admin_id
         WHERE c.id = ?`
      )
      .get(complaintId)
  );

  if (!row) return null;

  const isOwner = row.student_id === viewer.id;
  const isAdmin = viewer.role === 'admin';
  if (!isOwner && !isAdmin) return 'FORBIDDEN';

  const attachments = toPlainAll(
    db
      .prepare(
        'SELECT id, original_name, mime_type, file_size_bytes, uploaded_at FROM complaint_attachments WHERE complaint_id = ? ORDER BY id ASC'
      )
      .all(complaintId)
  ).map((att) => ({ ...att, url: `/api/attachments/${att.id}` }));

  const updates = toPlainAll(
    db
      .prepare(
        `SELECT cu.id, cu.old_status, cu.new_status, cu.note, cu.created_at,
                u.full_name AS updated_by_name, u.role AS updated_by_role
         FROM complaint_updates cu
         LEFT JOIN users u ON u.id = cu.updated_by
         WHERE cu.complaint_id = ?
         ORDER BY cu.id ASC`
      )
      .all(complaintId)
  ).map((upd) => ({
    ...upd,
    updated_by_name:
      row.is_anonymous && isAdmin && upd.updated_by_role === 'student'
        ? 'Anonymous Student'
        : upd.updated_by_name || 'System'
  }));

  const commentQuery = isAdmin
    ? `SELECT cm.id, cm.message, cm.is_internal, cm.created_at, u.full_name AS author_name, u.role AS author_role
       FROM comments cm JOIN users u ON u.id = cm.user_id
       WHERE cm.complaint_id = ? ORDER BY cm.id ASC`
    : `SELECT cm.id, cm.message, cm.is_internal, cm.created_at, u.full_name AS author_name, u.role AS author_role
       FROM comments cm JOIN users u ON u.id = cm.user_id
       WHERE cm.complaint_id = ? AND cm.is_internal = 0 ORDER BY cm.id ASC`;

  const comments = toPlainAll(db.prepare(commentQuery).all(complaintId)).map((cm) => ({
    ...cm,
    is_internal: Boolean(cm.is_internal),
    author_name:
      row.is_anonymous && isAdmin && cm.author_role === 'student' ? 'Anonymous Student' : cm.author_name
  }));

  const feedback = toPlain(
    db
      .prepare('SELECT id, rating, comment, created_at FROM feedback WHERE complaint_id = ?')
      .get(complaintId)
  );

  const aiInsight = isAdmin
    ? toPlain(
        db
          .prepare('SELECT * FROM ai_analyses WHERE complaint_id = ? ORDER BY id DESC LIMIT 1')
          .get(complaintId)
      )
    : null;

  return {
    complaint: formatComplaintRow(row, viewer.role),
    attachments,
    updates,
    comments,
    feedback,
    ai_insight: aiInsight
  };
}

// POST /api/complaints — submit a new complaint with optional photo upload
router.post('/complaints', requireAuth, (req, res, next) => {
  uploadPhoto.single('photo')(req, res, (err) => {
    if (err) {
      return res.status(400).json({ error: err.message || 'Invalid photo upload.' });
    }
    next();
  });
}, async (req, res) => {
  const removeUploadedFile = () => {
    if (req.file && req.file.path && fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }
  };

  try {
    const title = String(req.body.title || '').trim();
    const description = String(req.body.description || '').trim();
    const locationBuilding = String(req.body.location_building || '').trim();
    const locationRoom = String(req.body.location_room || '').trim();
    const categoryId = Number(req.body.category_id);
    const requestedPriority = String(req.body.priority || '').trim().toLowerCase();
    const isAnonymous = req.body.is_anonymous === 'true' || req.body.is_anonymous === '1' || req.body.is_anonymous === true ? 1 : 0;

    if (title.length < 5 || title.length > 140) {
      removeUploadedFile();
      return res.status(400).json({ error: 'Title must be between 5 and 140 characters.' });
    }
    if (description.length < 10 || description.length > 2500) {
      removeUploadedFile();
      return res.status(400).json({ error: 'Description must be between 10 and 2500 characters.' });
    }
    if (locationBuilding.length < 2 || locationBuilding.length > 120) {
      removeUploadedFile();
      return res.status(400).json({ error: 'Building / Campus location is required.' });
    }
    if (!Number.isInteger(categoryId) || categoryId <= 0) {
      removeUploadedFile();
      return res.status(400).json({ error: 'Please select a valid category.' });
    }

    const db = getDb();
    const category = toPlain(db.prepare('SELECT * FROM categories WHERE id = ?').get(categoryId));
    if (!category) {
      removeUploadedFile();
      return res.status(404).json({ error: 'Selected category was not found.' });
    }

    const priority = config.allowedPriorities.includes(requestedPriority)
      ? requestedPriority
      : category.default_priority;

    const ticketCode = generateTicketCode(db);

    const info = db
      .prepare(
        `INSERT INTO complaints (
          ticket_code, student_id, category_id, title, description,
          location_building, location_room, priority, status, is_anonymous
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'submitted', ?)`
      )
      .run(
        ticketCode,
        req.user.id,
        categoryId,
        title,
        description,
        locationBuilding,
        locationRoom.slice(0, 100),
        priority,
        isAnonymous
      );

    const complaintId = Number(info.lastInsertRowid);

    db.prepare(
      `INSERT INTO complaint_updates (complaint_id, updated_by, old_status, new_status, note)
       VALUES (?, ?, NULL, 'submitted', ?)`
    ).run(
      complaintId,
      req.user.id,
      isAnonymous ? 'Complaint submitted anonymously.' : 'Complaint submitted by student.'
    );

    if (req.file) {
      db.prepare(
        `INSERT INTO complaint_attachments (complaint_id, file_path, original_name, mime_type, file_size_bytes)
         VALUES (?, ?, ?, ?, ?)`
      ).run(
        complaintId,
        req.file.filename, // store filename only (safe against path traversal)
        path.basename(req.file.originalname).slice(0, 180),
        req.file.mimetype,
        req.file.size
      );
    }

    // Store optional AI analysis (never blocks complaint creation)
    try {
      const categories = toPlainAll(db.prepare('SELECT id, name FROM categories').all());
      const openTickets = toPlainAll(
        db
          .prepare(
            "SELECT ticket_code, title, location_building FROM complaints WHERE id != ? AND status IN ('submitted', 'under_review', 'in_progress') ORDER BY id DESC LIMIT 40"
          )
          .all(complaintId)
      );
      const aiResult = await analyzeComplaint({
        title,
        description,
        locationBuilding,
        categories,
        existingOpenTickets: openTickets
      });
      db.prepare(
        `INSERT INTO ai_analyses (
          complaint_id, predicted_category, predicted_priority, confidence_score,
          duplicate_of_ticket, summary_text, model_version
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(
        complaintId,
        aiResult.predicted_category,
        aiResult.predicted_priority,
        aiResult.confidence_score,
        aiResult.duplicate_of_ticket,
        aiResult.summary_text,
        aiResult.model_version
      );
    } catch (aiErr) {
      console.warn('[complaints] AI analysis skipped:', aiErr.message);
    }

    // Notify admins of new complaint
    const admins = toPlainAll(db.prepare("SELECT id FROM users WHERE role = 'admin' AND is_active = 1").all());
    for (const admin of admins) {
      createNotification(db, {
        userId: admin.id,
        complaintId,
        title: `New ${priority.toUpperCase()} complaint: ${ticketCode}`,
        message: `${title} (${locationBuilding})`
      });
    }

    const payload = getFullComplaintPayload(db, complaintId, req.user);
    return res.status(201).json(payload);
  } catch (err) {
    removeUploadedFile();
    console.error('[complaints] Create error:', err);
    return res.status(500).json({ error: 'Could not submit your complaint. Please try again.' });
  }
});

// GET /api/complaints/my — logged-in student's own complaints
router.get('/complaints/my', requireAuth, (req, res) => {
  const status = String(req.query.status || '').trim();
  const q = String(req.query.q || '').trim();
  const db = getDb();

  const where = ['c.student_id = ?'];
  const params = [req.user.id];

  if (status && config.allowedStatuses.includes(status)) {
    where.push('c.status = ?');
    params.push(status);
  }
  if (q) {
    where.push('(c.title LIKE ? OR c.ticket_code LIKE ? OR c.location_building LIKE ?)');
    const like = `%${q}%`;
    params.push(like, like, like);
  }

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
         ORDER BY c.id DESC`
      )
      .all(...params)
  );

  const summaryRows = toPlainAll(
    db
      .prepare('SELECT status, COUNT(*) AS count FROM complaints WHERE student_id = ? GROUP BY status')
      .all(req.user.id)
  );
  const summary = { total: 0, submitted: 0, under_review: 0, in_progress: 0, resolved: 0, rejected: 0 };
  for (const r of summaryRows) {
    summary[r.status] = r.count;
    summary.total += r.count;
  }

  return res.json({
    summary,
    complaints: rows.map((r) => formatComplaintRow(r, req.user.role))
  });
});

// GET /api/complaints/track/:ticketCode
router.get('/complaints/track/:ticketCode', requireAuth, (req, res) => {
  const ticketCode = String(req.params.ticketCode || '').trim().toUpperCase();
  const db = getDb();
  const row = toPlain(db.prepare('SELECT id FROM complaints WHERE ticket_code = ?').get(ticketCode));
  if (!row) return res.status(404).json({ error: 'Ticket code not found.' });

  const payload = getFullComplaintPayload(db, row.id, req.user);
  if (payload === 'FORBIDDEN') {
    return res.status(403).json({ error: 'You can only view your own complaints.' });
  }
  return res.json(payload);
});

// GET /api/complaints/:id
router.get('/complaints/:id', requireAuth, (req, res) => {
  const complaintId = Number(req.params.id);
  if (!Number.isInteger(complaintId) || complaintId <= 0) {
    return res.status(400).json({ error: 'Invalid complaint ID.' });
  }
  const db = getDb();
  const payload = getFullComplaintPayload(db, complaintId, req.user);
  if (!payload) return res.status(404).json({ error: 'Complaint not found.' });
  if (payload === 'FORBIDDEN') {
    return res.status(403).json({ error: 'You can only view your own complaints.' });
  }
  return res.json(payload);
});

// POST /api/complaints/:id/comments
router.post('/complaints/:id/comments', requireAuth, (req, res) => {
  const complaintId = Number(req.params.id);
  const message = String(req.body.message || '').trim();
  const requestedInternal = Boolean(req.body.is_internal);

  if (!Number.isInteger(complaintId) || complaintId <= 0) {
    return res.status(400).json({ error: 'Invalid complaint ID.' });
  }
  if (message.length < 2 || message.length > 1500) {
    return res.status(400).json({ error: 'Comment must be between 2 and 1500 characters.' });
  }

  const db = getDb();
  const complaint = toPlain(db.prepare('SELECT * FROM complaints WHERE id = ?').get(complaintId));
  if (!complaint) return res.status(404).json({ error: 'Complaint not found.' });

  const isOwner = complaint.student_id === req.user.id;
  const isAdmin = req.user.role === 'admin';
  if (!isOwner && !isAdmin) {
    return res.status(403).json({ error: 'You do not have permission to comment on this complaint.' });
  }

  // Only admins can mark a comment as internal
  const isInternal = isAdmin && requestedInternal ? 1 : 0;

  const info = db
    .prepare('INSERT INTO comments (complaint_id, user_id, message, is_internal) VALUES (?, ?, ?, ?)')
    .run(complaintId, req.user.id, message, isInternal);

  db.prepare("UPDATE complaints SET updated_at = datetime('now') WHERE id = ?").run(complaintId);

  if (isAdmin && !isInternal) {
    createNotification(db, {
      userId: complaint.student_id,
      complaintId,
      title: `New message on ${complaint.ticket_code}`,
      message: message.slice(0, 120)
    });
  } else if (!isAdmin && complaint.assigned_admin_id) {
    createNotification(db, {
      userId: complaint.assigned_admin_id,
      complaintId,
      title: `Student replied on ${complaint.ticket_code}`,
      message: message.slice(0, 120)
    });
  }

  const created = toPlain(
    db
      .prepare(
        `SELECT cm.id, cm.message, cm.is_internal, cm.created_at, u.full_name AS author_name, u.role AS author_role
         FROM comments cm JOIN users u ON u.id = cm.user_id WHERE cm.id = ?`
      )
      .get(Number(info.lastInsertRowid))
  );

  return res.status(201).json({
    comment: {
      ...created,
      is_internal: Boolean(created.is_internal)
    }
  });
});

// POST /api/complaints/:id/feedback — student rates a resolved complaint
router.post('/complaints/:id/feedback', requireAuth, (req, res) => {
  const complaintId = Number(req.params.id);
  const rating = Number(req.body.rating);
  const comment = String(req.body.comment || '').trim();

  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return res.status(400).json({ error: 'Rating must be a whole number between 1 and 5.' });
  }
  if (comment.length > 800) {
    return res.status(400).json({ error: 'Feedback comment must be 800 characters or less.' });
  }

  const db = getDb();
  const complaint = toPlain(db.prepare('SELECT * FROM complaints WHERE id = ?').get(complaintId));
  if (!complaint) return res.status(404).json({ error: 'Complaint not found.' });
  if (complaint.student_id !== req.user.id) {
    return res.status(403).json({ error: 'Only the student who submitted this complaint can give feedback.' });
  }
  if (complaint.status !== 'resolved') {
    return res.status(400).json({ error: 'Feedback can only be submitted after the complaint is resolved.' });
  }

  const existing = toPlain(db.prepare('SELECT id FROM feedback WHERE complaint_id = ?').get(complaintId));
  if (existing) {
    return res.status(409).json({ error: 'Feedback has already been submitted for this complaint.' });
  }

  const info = db
    .prepare('INSERT INTO feedback (complaint_id, student_id, rating, comment) VALUES (?, ?, ?, ?)')
    .run(complaintId, req.user.id, rating, comment);

  const created = toPlain(db.prepare('SELECT id, rating, comment, created_at FROM feedback WHERE id = ?').get(Number(info.lastInsertRowid)));
  return res.status(201).json({ feedback: created });
});

// DELETE /api/complaints/:id — owner can withdraw if still 'submitted'; admin can delete any
router.delete('/complaints/:id', requireAuth, (req, res) => {
  const complaintId = Number(req.params.id);
  const db = getDb();
  const complaint = toPlain(db.prepare('SELECT * FROM complaints WHERE id = ?').get(complaintId));
  if (!complaint) return res.status(404).json({ error: 'Complaint not found.' });

  const isOwner = complaint.student_id === req.user.id;
  const isAdmin = req.user.role === 'admin';
  if (!isOwner && !isAdmin) {
    return res.status(403).json({ error: 'You do not have permission to delete this complaint.' });
  }
  if (!isAdmin && complaint.status !== 'submitted') {
    return res.status(400).json({ error: 'You can only withdraw a complaint while its status is Submitted.' });
  }

  // Delete physical attachment files cleanly
  const files = toPlainAll(db.prepare('SELECT file_path FROM complaint_attachments WHERE complaint_id = ?').all(complaintId));
  for (const f of files) {
    const safePath = path.join(config.uploadDir, path.basename(f.file_path));
    if (fs.existsSync(safePath)) {
      fs.unlinkSync(safePath);
    }
  }

  db.prepare('DELETE FROM complaints WHERE id = ?').run(complaintId);
  return res.json({ message: 'Complaint removed.' });
});

// GET /api/attachments/:id — protected photo serving (only owner or admin!)
router.get('/attachments/:id', requireAuth, (req, res) => {
  const attId = Number(req.params.id);
  if (!Number.isInteger(attId) || attId <= 0) {
    return res.status(400).json({ error: 'Invalid attachment ID.' });
  }
  const db = getDb();
  const row = toPlain(
    db
      .prepare(
        `SELECT a.*, c.student_id
         FROM complaint_attachments a
         JOIN complaints c ON c.id = a.complaint_id
         WHERE a.id = ?`
      )
      .get(attId)
  );
  if (!row) return res.status(404).json({ error: 'Attachment not found.' });

  if (row.student_id !== req.user.id && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'You do not have permission to view this file.' });
  }

  const filePath = path.join(config.uploadDir, path.basename(row.file_path));
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'File not found on server.' });
  }

  res.setHeader('Content-Type', row.mime_type);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.sendFile(filePath);
});

module.exports = router;
