const express = require('express');
const { getDb, toPlain, toPlainAll } = require('../db/database');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

router.use(requireAuth);

// GET /api/notifications
router.get('/', (req, res) => {
  const db = getDb();
  const notifications = toPlainAll(
    db
      .prepare(
        'SELECT id, complaint_id, title, message, is_read, created_at FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 30'
      )
      .all(req.user.id)
  ).map((n) => ({ ...n, is_read: Boolean(n.is_read) }));

  const unreadCount = toPlain(
    db.prepare('SELECT COUNT(*) AS count FROM notifications WHERE user_id = ? AND is_read = 0').get(req.user.id)
  ).count;

  res.json({ notifications, unread_count: unreadCount });
});

// PATCH /api/notifications/:id/read
router.patch('/:id/read', (req, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(id, req.user.id);
  res.json({ ok: true });
});

// PATCH /api/notifications/read-all
router.patch('/read-all', (req, res) => {
  const db = getDb();
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user.id);
  res.json({ ok: true });
});

module.exports = router;
