const path = require('node:path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');

const config = require('./config');
const { getDb, closeDb } = require('./db/database');
const { seedDatabase } = require('./db/seed');

const authRoutes = require('./routes/auth.routes');
const metaRoutes = require('./routes/meta.routes');
const complaintsRoutes = require('./routes/complaints.routes');
const adminRoutes = require('./routes/admin.routes');
const notificationsRoutes = require('./routes/notifications.routes');
const aiRoutes = require('./routes/ai.routes');

// Initialize SQLite schema & safe seed data on startup
getDb();
seedDatabase();

const app = express();

// Required when deployed behind Render / Railway HTTPS reverse proxies
// so Secure cookies and rate limiting see the real client IP & protocol.
if (config.isProduction) {
  app.set('trust proxy', 1);
}

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"]
      }
    },
    crossOriginResourcePolicy: { policy: 'same-origin' }
  })
);

app.use(
  cors({
    origin: config.frontendOrigin,
    credentials: true
  })
);

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Lightweight structured logger for API calls
app.use('/api', (req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    if (req.path === '/health' && res.statusCode === 200) return;
    const ms = Date.now() - start;
    console.log(`[api] ${req.method} /api${req.path} ${res.statusCode} ${ms}ms`);
  });
  next();
});

// API routes
app.use('/api/auth', authRoutes);
app.use('/api', metaRoutes);
app.use('/api', complaintsRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/notifications', notificationsRoutes);
app.use('/api/ai', aiRoutes);

// 404 for unknown API routes
app.use('/api/*', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// Serve static frontend (HTML, CSS, JS)
const publicDir = path.join(config.ROOT_DIR, 'public');
app.use(express.static(publicDir, { maxAge: config.isProduction ? '1d' : 0 }));

// Clean fallback to landing page
app.get('*', (_req, res) => {
  res.sendFile(path.join(publicDir, 'index.html'));
});

// Global error handler — keeps errors friendly (never leaks stack traces)
app.use((err, _req, res, _next) => {
  console.error('[server] Unexpected error:', err);
  res.status(500).json({ error: 'Something went wrong on the server.' });
});

const httpServer = app.listen(config.port, () => {
  console.log(`\nCampusFix running at http://localhost:${config.port}`);
  console.log(`Environment: ${config.isProduction ? 'production' : 'development'}`);
  console.log(`Database file: ${config.dbPath}`);
  console.log(`Uploads folder: ${config.uploadDir}`);
  console.log(`AI mode: ${config.aiServiceUrl ? 'Python AI (' + config.aiServiceUrl + ')' : 'Rule-based preview (ready for Python AI)'}\n`);
});

// Graceful shutdown for Render / Railway / Docker restarts
function shutdown(signal) {
  console.log(`\n[server] Received ${signal}. Shutting down gracefully...`);
  httpServer.close(() => {
    closeDb();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 8000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
