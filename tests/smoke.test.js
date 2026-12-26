const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

const PROJECT_DIR = path.resolve(__dirname, '..');
const PORT = 3998;
const BASE = `http://localhost:${PORT}`;
const TEMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'campusfix-test-'));
const TEST_DB = path.join(TEMP_DIR, 'campusfix.db');
const TEST_UPLOADS = path.join(TEMP_DIR, 'uploads');
fs.mkdirSync(TEST_UPLOADS, { recursive: true });

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

function getCookie(res) {
  const raw = res.headers.get('set-cookie');
  return raw ? raw.split(';')[0] : '';
}

async function req(urlPath, { method = 'GET', body, cookie, headers = {} } = {}) {
  const opts = { method, headers: { ...headers } };
  if (cookie) opts.headers['Cookie'] = cookie;
  if (body instanceof FormData) {
    opts.body = body;
  } else if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(`${BASE}${urlPath}`, opts);
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('application/json') ? await res.json() : await res.text();
  return { res, data, cookie: getCookie(res) };
}

async function waitReady() {
  for (let i = 0; i < 40; i++) {
    try {
      const { res } = await req('/api/health');
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Server did not start in time.');
}

async function main() {
  const server = spawn(process.execPath, ['server/server.js'], {
    cwd: PROJECT_DIR,
    env: {
      ...process.env,
      PORT: String(PORT),
      DB_PATH: TEST_DB,
      UPLOAD_DIR: TEST_UPLOADS,
      FRONTEND_ORIGIN: BASE
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  try {
    await waitReady();

    // 1. Health, public stats & departments
    const health = await req('/api/health');
    assert.equal(health.res.status, 200);
    const stats = await req('/api/stats/public');
    assert.equal(stats.data.total_complaints, 4);
    assert.equal(stats.data.departments_count, 6);
    const depts = await req('/api/departments');
    assert.equal(depts.data.departments.length, 6);

    // 2. All HTML pages serve 200
    for (const page of [
      '/index.html',
      '/login.html',
      '/register.html',
      '/student-dashboard.html',
      '/submit-complaint.html',
      '/complaint-detail.html',
      '/admin-dashboard.html'
    ]) {
      const r = await req(page);
      assert.equal(r.res.status, 200, `${page} failed`);
    }

    // 3. Auth & RBAC
    assert.equal((await req('/api/admin/complaints')).res.status, 401);
    const sLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { email: 'student@campusfix.edu', password: 'Student@123' }
    });
    assert.equal(sLogin.res.status, 200);
    assert.ok(sLogin.res.headers.get('set-cookie').includes('HttpOnly'));
    const studentCookie = sLogin.cookie;
    assert.equal((await req('/api/admin/complaints', { cookie: studentCookie })).res.status, 403);
    assert.equal((await req('/api/admin/complaints/export/csv', { cookie: studentCookie })).res.status, 403);

    // 4. AI Smart Suggest
    const ai = await req('/api/ai/suggest', {
      method: 'POST',
      cookie: studentCookie,
      body: { title: 'Wi-Fi down in Library', description: 'No internet signal on routers' }
    });
    assert.equal(ai.data.suggestion.predicted_category, 'Wi-Fi / Internet Down');

    // 5. Anonymous complaint + photo upload
    const cats = await req('/api/categories');
    const safetyCat = cats.data.categories.find((c) => c.name === 'Safety Hazard');
    assert.ok(safetyCat);

    const fd = new FormData();
    fd.append('title', '=SUM(A1:A2) Exposed wire near gate');
    fd.append('description', 'Sparking electric wire near the main campus entrance.');
    fd.append('category_id', String(safetyCat.id));
    fd.append('priority', 'urgent');
    fd.append('location_building', 'Main Gate');
    fd.append('is_anonymous', 'true');
    fd.append('photo', new Blob([TINY_PNG], { type: 'image/png' }), 'wire.png');

    const created = await req('/api/complaints', { method: 'POST', cookie: studentCookie, body: fd });
    assert.equal(created.res.status, 201);
    const ticketId = created.data.complaint.id;
    const attachmentUrl = created.data.attachments[0].url;

    // 6. Track by ticket code
    const tracked = await req(`/api/complaints/track/${created.data.complaint.ticket_code}`, { cookie: studentCookie });
    assert.equal(tracked.res.status, 200);

    // 7. Privilege escalation blocked & ownership isolated
    const reg2 = await req('/api/auth/register', {
      method: 'POST',
      body: { full_name: 'Second Student', email: 'second@campus.edu', password: 'Password@123', role: 'admin' }
    });
    assert.equal(reg2.data.user.role, 'student');
    assert.equal((await req(`/api/complaints/${ticketId}`, { cookie: reg2.cookie })).res.status, 403);
    assert.equal((await req(attachmentUrl, { cookie: reg2.cookie })).res.status, 403);

    // 8. Admin masking, internal notes, photo view & CSV formula-safe export
    const aLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { email: 'admin@campusfix.edu', password: 'Admin@123' }
    });
    const adminCookie = aLogin.cookie;
    const adminView = await req(`/api/complaints/${ticketId}`, { cookie: adminCookie });
    assert.equal(adminView.data.complaint.student_name, 'Anonymous Student');
    assert.equal((await req(attachmentUrl, { cookie: adminCookie })).res.status, 200);

    await req(`/api/complaints/${ticketId}/comments`, {
      method: 'POST',
      cookie: adminCookie,
      body: { message: 'Internal check note', is_internal: true }
    });
    assert.equal((await req(`/api/complaints/${ticketId}`, { cookie: studentCookie })).data.comments.length, 0);
    assert.equal((await req(`/api/complaints/${ticketId}`, { cookie: adminCookie })).data.comments.length, 1);

    const csvRes = await req('/api/admin/complaints/export/csv', { cookie: adminCookie });
    assert.equal(csvRes.res.status, 200);
    assert.ok(csvRes.res.headers.get('content-type').includes('text/csv'));
    assert.ok(csvRes.data.includes("'=SUM(A1:A2)"), 'Expected formula injection protection in CSV');
    assert.ok(csvRes.data.includes('"Anonymous Student"'));

    // 9. Resolve -> notify -> feedback -> analytics
    await req(`/api/admin/complaints/${ticketId}/status`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { status: 'resolved', note: 'Secured wire and inspected.' }
    });
    const notifs = await req('/api/notifications', { cookie: studentCookie });
    assert.ok(notifs.data.unread_count >= 1);
    const fb = await req(`/api/complaints/${ticketId}/feedback`, {
      method: 'POST',
      cookie: studentCookie,
      body: { rating: 5, comment: 'Fast response!' }
    });
    assert.equal(fb.res.status, 201);

    const analytics = await req('/api/admin/analytics/summary', { cookie: adminCookie });
    assert.equal(analytics.data.total_complaints, 5);
    assert.equal(analytics.data.by_status.resolved, 2);

    console.log('CampusFix smoke tests passed (9/9 suites, including CSV security & anonymous masking).');
  } finally {
    server.kill();
    await new Promise((r) => setTimeout(r, 250));
    fs.rmSync(TEMP_DIR, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
