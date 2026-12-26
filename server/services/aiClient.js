const config = require('../config');

const KEYWORD_RULES = [
  {
    categoryName: 'Safety Hazard',
    priority: 'urgent',
    keywords: ['unsafe', 'spark', 'fire', 'dark', 'railing', 'shock', 'electrocute', 'danger', 'hazard', 'cctv', 'emergency', 'smoke']
  },
  {
    categoryName: 'Water Leakage',
    priority: 'high',
    keywords: ['leak', 'leaking', 'pipe', 'flood', 'overflow', 'drip', 'drain', 'seepage', 'bathroom', 'washroom', 'restroom']
  },
  {
    categoryName: 'Drinking Water Cooler',
    priority: 'high',
    keywords: ['cooler', 'drinking water', 'tap', 'filter', 'water dispenser', 'dirty water']
  },
  {
    categoryName: 'Wi-Fi / Internet Down',
    priority: 'high',
    keywords: ['wifi', 'wi-fi', 'internet', 'router', 'network', 'lan', 'slow connection', 'hotspot', 'no signal']
  },
  {
    categoryName: 'Projector / Lab PC Issue',
    priority: 'medium',
    keywords: ['projector', 'computer', 'pc', 'monitor', 'keyboard', 'mouse', 'smartboard', 'hdmi', 'lab', 'printer']
  },
  {
    categoryName: 'Power Socket / Outage',
    priority: 'high',
    keywords: ['power', 'socket', 'switchboard', 'blackout', 'outage', 'electricity', 'short circuit', 'ac ', 'air conditioner']
  },
  {
    categoryName: 'Broken Fan / Light',
    priority: 'medium',
    keywords: ['fan', 'light', 'bulb', 'tube light', 'tubelight', 'flicker', 'lamp', 'wobble', 'ceiling']
  },
  {
    categoryName: 'Cleanliness / Waste',
    priority: 'medium',
    keywords: ['dirty', 'trash', 'garbage', 'smell', 'clean', 'dustbin', 'bin', 'hygiene', 'stain', 'pest', 'mosquito']
  },
  {
    categoryName: 'Damaged Desk / Door',
    priority: 'low',
    keywords: ['desk', 'chair', 'bench', 'door', 'lock', 'window', 'hinge', 'glass', 'bed', 'cupboard', 'furniture']
  }
];

function runRuleBasedPreview(title = '', description = '', categories = [], existingOpenTickets = []) {
  const text = `${title} ${description}`.toLowerCase();
  let best = {
    predicted_category: 'Other Campus Issue',
    predicted_priority: 'medium',
    confidence_score: 0.42,
    hits: 0
  };

  for (const rule of KEYWORD_RULES) {
    let hits = 0;
    for (const kw of rule.keywords) {
      if (text.includes(kw)) hits += 1;
    }
    if (hits > best.hits) {
      best = {
        predicted_category: rule.categoryName,
        predicted_priority: rule.priority,
        confidence_score: Math.min(0.92, 0.55 + hits * 0.12),
        hits
      };
    }
  }

  // Upgrade priority if urgency words appear
  if (/(urgent|immediately|emergency|hazard|fire|shock|flood|danger)/.test(text)) {
    best.predicted_priority = 'urgent';
  }

  // Simple word-overlap duplicate hint
  const words = new Set(
    text
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4)
  );
  let duplicateTicket = null;
  let maxOverlap = 0;

  for (const ticket of existingOpenTickets) {
    const tWords = `${ticket.title} ${ticket.location_building}`.toLowerCase().split(/\s+/);
    let overlap = 0;
    for (const w of tWords) {
      if (w.length >= 4 && words.has(w)) overlap += 1;
    }
    if (overlap >= 3 && overlap > maxOverlap) {
      maxOverlap = overlap;
      duplicateTicket = ticket.ticket_code;
    }
  }

  const matchedCategory = categories.find(
    (c) => c.name.toLowerCase() === best.predicted_category.toLowerCase()
  );

  return {
    source: 'rule-based-preview',
    model_version: 'rule-based-preview-v1',
    predicted_category: matchedCategory ? matchedCategory.name : best.predicted_category,
    category_id: matchedCategory ? matchedCategory.id : null,
    predicted_priority: best.predicted_priority,
    confidence_score: Number(best.confidence_score.toFixed(2)),
    duplicate_of_ticket: duplicateTicket,
    summary_text: `Suggested ${best.predicted_category} (${best.predicted_priority} priority) using local keyword preview. Connect Python AI via AI_SERVICE_URL for ML predictions.`
  };
}

/**
 * Calls the optional Python AI microservice (e.g. FastAPI/Flask).
 * Always falls back cleanly if AI_SERVICE_URL is unset or unreachable.
 */
async function analyzeComplaint({ title, description, locationBuilding = '', categories = [], existingOpenTickets = [] }) {
  if (config.aiServiceUrl) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.aiTimeoutMs);
    try {
      const res = await fetch(`${config.aiServiceUrl}/predict`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          description,
          location_building: locationBuilding,
          categories: categories.map((c) => c.name)
        }),
        signal: controller.signal
      });
      if (res.ok) {
        const data = await res.json();
        const matched = categories.find(
          (c) => c.name.toLowerCase() === String(data.predicted_category || '').toLowerCase()
        );
        return {
          source: 'python-ai',
          model_version: String(data.model_version || 'python-ai-v1'),
          predicted_category: String(data.predicted_category || 'Other Campus Issue'),
          category_id: matched ? matched.id : null,
          predicted_priority: ['low', 'medium', 'high', 'urgent'].includes(data.predicted_priority)
            ? data.predicted_priority
            : 'medium',
          confidence_score: Number(data.confidence_score || 0.7),
          duplicate_of_ticket: data.duplicate_of_ticket || null,
          summary_text: String(data.summary_text || 'Predicted by Python AI service.')
        };
      }
    } catch (err) {
      console.warn('[aiClient] Python AI service unreachable, using preview fallback:', err.message);
    } finally {
      clearTimeout(timer);
    }
  }

  return runRuleBasedPreview(title, description, categories, existingOpenTickets);
}

module.exports = { analyzeComplaint };
