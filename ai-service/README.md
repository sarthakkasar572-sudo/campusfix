# Future Python AI Microservice Contract

CampusFix is designed so a Python ML/AI service (for example **FastAPI** or **Flask**) can plug into Node.js without changing any frontend pages or database tables.

## How Node.js Connects
Set this in your `.env` file:
```env
AI_SERVICE_URL=http://localhost:8000
AI_TIMEOUT_MS=4000
```

When `AI_SERVICE_URL` is unset or unreachable, CampusFix automatically falls back to its built-in rule-based preview (`server/services/aiClient.js`), so the main app never breaks.

## Endpoint Expected by Node.js
**`POST /predict`**

### Request JSON (sent by Node.js)
```json
{
  "title": "Water cooler leaking on ground floor",
  "description": "Puddle near stairs creating a slip hazard",
  "location_building": "Academic Block B",
  "categories": ["Broken Fan / Light", "Drinking Water Cooler", "Water Leakage", "Safety Hazard"]
}
```

### Response JSON (returned by Python)
```json
{
  "predicted_category": "Drinking Water Cooler",
  "predicted_priority": "urgent",
  "confidence_score": 0.91,
  "duplicate_of_ticket": null,
  "summary_text": "Leak near stairs flagged as urgent safety hazard.",
  "model_version": "campusfix-python-v1"
}
```
Allowed `predicted_priority` values: `"low"`, `"medium"`, `"high"`, `"urgent"`.
