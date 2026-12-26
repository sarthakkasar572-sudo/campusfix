const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });

const ROOT_DIR = path.resolve(__dirname, '..');
const isProduction = process.env.NODE_ENV === 'production';

// Generate a temporary secret in dev if none is provided so beginners can run immediately.
// In production, JWT_SECRET MUST be set as an environment variable.
let jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret || jwtSecret === 'change-this-to-a-long-random-secret-before-deploying') {
  if (isProduction) {
    throw new Error('JWT_SECRET must be set to a strong random value in production.');
  }
  const devSecretPath = path.join(ROOT_DIR, 'data', '.dev-jwt-secret');
  fs.mkdirSync(path.dirname(devSecretPath), { recursive: true });
  if (fs.existsSync(devSecretPath)) {
    jwtSecret = fs.readFileSync(devSecretPath, 'utf8').trim();
  } else {
    jwtSecret = crypto.randomBytes(48).toString('hex');
    fs.writeFileSync(devSecretPath, jwtSecret, 'utf8');
  }
}

const port = Number(process.env.PORT || 3000);
const dbPath = path.resolve(ROOT_DIR, process.env.DB_PATH || './data/campusfix.db');
const uploadDir = path.resolve(ROOT_DIR, process.env.UPLOAD_DIR || './uploads');

fs.mkdirSync(path.dirname(dbPath), { recursive: true });
fs.mkdirSync(uploadDir, { recursive: true });

module.exports = {
  ROOT_DIR,
  isProduction,
  port,
  frontendOrigin: process.env.FRONTEND_ORIGIN || `http://localhost:${port}`,
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  cookieName: 'campusfix_token',
  dbPath,
  uploadDir,
  maxUploadBytes: 5 * 1024 * 1024, // 5 MB
  allowedPriorities: ['low', 'medium', 'high', 'urgent'],
  allowedStatuses: ['submitted', 'under_review', 'in_progress', 'resolved', 'rejected'],
  seedAdmin: {
    name: process.env.SEED_ADMIN_NAME || 'Campus Administrator',
    email: (process.env.SEED_ADMIN_EMAIL || 'admin@campusfix.edu').toLowerCase(),
    password: process.env.SEED_ADMIN_PASSWORD || 'Admin@123'
  },
  seedDemoData: (process.env.SEED_DEMO_DATA || 'true').toLowerCase() !== 'false',
  seedStudent: {
    name: 'Aarav Sharma',
    email: (process.env.SEED_STUDENT_EMAIL || 'student@campusfix.edu').toLowerCase(),
    password: process.env.SEED_STUDENT_PASSWORD || 'Student@123',
    studentId: 'CS-2026-104'
  },
  aiServiceUrl: (process.env.AI_SERVICE_URL || '').trim().replace(/\/$/, ''),
  aiTimeoutMs: Number(process.env.AI_TIMEOUT_MS || 4000)
};
