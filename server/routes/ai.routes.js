const express = require('express');
const { getDb, toPlainAll } = require('../db/database');
const { requireAuth } = require('../middleware/auth');
const { analyzeComplaint } = require('../services/aiClient');

const router = express.Router();

// POST /api/ai/suggest — smart category & priority suggestion (Python AI or preview fallback)
router.post('/suggest', requireAuth, async (req, res) => {
  const title = String(req.body.title || '').trim();
  const description = String(req.body.description || '').trim();
  const locationBuilding = String(req.body.location_building || '').trim();

  if (title.length < 3 && description.length < 5) {
    return res.status(400).json({ error: 'Type a brief title or description first so we can analyze it.' });
  }

  const db = getDb();
  const categories = toPlainAll(db.prepare('SELECT id, name FROM categories').all());
  const openTickets = toPlainAll(
    db
      .prepare(
        "SELECT ticket_code, title, location_building FROM complaints WHERE status IN ('submitted', 'under_review', 'in_progress') ORDER BY id DESC LIMIT 40"
      )
      .all()
  );

  const suggestion = await analyzeComplaint({
    title,
    description,
    locationBuilding,
    categories,
    existingOpenTickets: openTickets
  });

  res.json({ suggestion });
});

module.exports = router;
