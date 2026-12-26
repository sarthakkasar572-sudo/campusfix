const bcrypt = require('bcryptjs');
const config = require('../config');
const { getDb, toPlain, generateTicketCode, createNotification } = require('./database');

const DEPARTMENTS = [
  { name: 'Electrical', description: 'Lights, fans, power sockets, generators, and wiring.', contact_email: 'electrical@campusfix.edu' },
  { name: 'IT & Wi-Fi', description: 'Campus Wi-Fi, projectors, lab computers, and network ports.', contact_email: 'ithelp@campusfix.edu' },
  { name: 'Plumbing & Water', description: 'Water coolers, restrooms, leakages, and drainage.', contact_email: 'plumbing@campusfix.edu' },
  { name: 'Sanitation & Cleanliness', description: 'Garbage bins, housekeeping, and hygiene issues.', contact_email: 'clean@campusfix.edu' },
  { name: 'Hostel & Furniture', description: 'Hostel rooms, desks, chairs, doors, and locks.', contact_email: 'hostel@campusfix.edu' },
  { name: 'Safety & Security', description: 'Broken railings, dark walkways, fire safety, and CCTV.', contact_email: 'security@campusfix.edu' }
];

const CATEGORIES = [
  { name: 'Broken Fan / Light', department: 'Electrical', default_priority: 'medium' },
  { name: 'Power Socket / Outage', department: 'Electrical', default_priority: 'high' },
  { name: 'Wi-Fi / Internet Down', department: 'IT & Wi-Fi', default_priority: 'high' },
  { name: 'Projector / Lab PC Issue', department: 'IT & Wi-Fi', default_priority: 'medium' },
  { name: 'Water Leakage', department: 'Plumbing & Water', default_priority: 'high' },
  { name: 'Drinking Water Cooler', department: 'Plumbing & Water', default_priority: 'high' },
  { name: 'Cleanliness / Waste', department: 'Sanitation & Cleanliness', default_priority: 'medium' },
  { name: 'Damaged Desk / Door', department: 'Hostel & Furniture', default_priority: 'low' },
  { name: 'Safety Hazard', department: 'Safety & Security', default_priority: 'urgent' },
  { name: 'Other Campus Issue', department: 'Hostel & Furniture', default_priority: 'low' }
];

function seedDatabase() {
  const db = getDb();

  // 1. Seed departments (safe to re-run)
  const insertDept = db.prepare(
    'INSERT OR IGNORE INTO departments (name, description, contact_email) VALUES (?, ?, ?)'
  );
  for (const dept of DEPARTMENTS) {
    insertDept.run(dept.name, dept.description, dept.contact_email);
  }

  const getDeptId = (name) => {
    const row = toPlain(db.prepare('SELECT id FROM departments WHERE name = ?').get(name));
    return row ? row.id : null;
  };

  // 2. Seed categories (safe to re-run)
  const insertCat = db.prepare(
    'INSERT OR IGNORE INTO categories (name, department_id, default_priority) VALUES (?, ?, ?)'
  );
  for (const cat of CATEGORIES) {
    const deptId = getDeptId(cat.department);
    if (deptId) {
      insertCat.run(cat.name, deptId, cat.default_priority);
    }
  }

  const getCatId = (name) => {
    const row = toPlain(db.prepare('SELECT id FROM categories WHERE name = ?').get(name));
    return row ? row.id : null;
  };

  // 3. Seed default admin account if missing
  let admin = toPlain(db.prepare('SELECT * FROM users WHERE email = ?').get(config.seedAdmin.email));
  if (!admin) {
    const hash = bcrypt.hashSync(config.seedAdmin.password, 10);
    const info = db
      .prepare(
        `INSERT INTO users (full_name, email, password_hash, role, student_id_or_roll)
         VALUES (?, ?, ?, 'admin', 'STAFF-001')`
      )
      .run(config.seedAdmin.name, config.seedAdmin.email, hash);
    admin = { id: Number(info.lastInsertRowid), email: config.seedAdmin.email };
    console.log(`[seed] Created default admin account: ${config.seedAdmin.email}`);
  }

  // 4. Optional demo student + realistic sample complaints for hackathon demo
  if (!config.seedDemoData) return;

  let student = toPlain(db.prepare('SELECT * FROM users WHERE email = ?').get(config.seedStudent.email));
  if (!student) {
    const hash = bcrypt.hashSync(config.seedStudent.password, 10);
    const info = db
      .prepare(
        `INSERT INTO users (full_name, email, password_hash, role, student_id_or_roll, phone)
         VALUES (?, ?, ?, 'student', ?, ?)`
      )
      .run(config.seedStudent.name, config.seedStudent.email, hash, config.seedStudent.studentId, '9876543210');
    student = { id: Number(info.lastInsertRowid), email: config.seedStudent.email };
    console.log(`[seed] Created demo student account: ${config.seedStudent.email}`);
  }

  const existingCount = toPlain(db.prepare('SELECT COUNT(*) AS count FROM complaints').get()).count;
  if (existingCount > 0) return;

  const sampleTickets = [
    {
      category: 'Wi-Fi / Internet Down',
      title: 'Wi-Fi keeps dropping in Central Library',
      description: 'Students on the 2nd floor reading zone cannot stay connected for more than 2 minutes during afternoon study hours.',
      building: 'Central Library',
      room: '2nd Floor East Wing',
      priority: 'high',
      status: 'in_progress',
      isAnonymous: 0,
      updates: [
        { status: 'submitted', by: student.id, note: 'Complaint submitted by student.' },
        { status: 'under_review', by: admin.id, note: 'IT team alerted to check access point AP-LIB-04.' },
        { status: 'in_progress', by: admin.id, note: 'Technician is replacing the faulty router cable today.' }
      ],
      comment: { by: admin.id, message: 'We have temporarily boosted signal from the adjacent wing while repairs finish.' }
    },
    {
      category: 'Drinking Water Cooler',
      title: 'Water cooler near Block B staircase leaking',
      description: 'Water is pooling on the floor next to the ground-floor cooler, creating a slipping hazard for students.',
      building: 'Academic Block B',
      room: 'Ground Floor Corridor',
      priority: 'urgent',
      status: 'resolved',
      isAnonymous: 0,
      updates: [
        { status: 'submitted', by: student.id, note: 'Complaint submitted by student.' },
        { status: 'under_review', by: admin.id, note: 'Marked urgent due to slip hazard.' },
        { status: 'in_progress', by: admin.id, note: 'Plumber shut off valve and replaced drain pipe.' },
        { status: 'resolved', by: admin.id, note: 'Leak fixed, area dried and sanitized. Tested for 30 minutes.' }
      ],
      feedback: { rating: 5, comment: 'Fixed super quickly! Thank you to the maintenance team.' }
    },
    {
      category: 'Safety Hazard',
      title: 'Dark walkway behind Hostel Block C at night',
      description: 'Three consecutive street lamps along the back path stop working after 7 PM, making it unsafe to walk back from the lab.',
      building: 'Hostel Block C',
      room: 'Rear Walkway',
      priority: 'urgent',
      status: 'under_review',
      isAnonymous: 1,
      updates: [
        { status: 'submitted', by: student.id, note: 'Submitted anonymously.' },
        { status: 'under_review', by: admin.id, note: 'Security and electrical teams scheduled an evening inspection.' }
      ]
    },
    {
      category: 'Broken Fan / Light',
      title: 'Two ceiling fans wobbling in Room 304',
      description: 'The middle row ceiling fans make a loud rattling noise and vibrate noticeably at medium and high speeds.',
      building: 'Engineering Block A',
      room: 'Room 304',
      priority: 'medium',
      status: 'submitted',
      isAnonymous: 0,
      updates: [
        { status: 'submitted', by: student.id, note: 'Complaint submitted by student.' }
      ]
    }
  ];

  for (const item of sampleTickets) {
    const categoryId = getCatId(item.category);
    if (!categoryId) continue;

    const ticketCode = generateTicketCode(db);
    const resolvedAt = item.status === 'resolved' ? new Date().toISOString() : null;
    const assignedAdminId = item.status !== 'submitted' ? admin.id : null;

    const info = db
      .prepare(
        `INSERT INTO complaints (
          ticket_code, student_id, category_id, assigned_admin_id,
          title, description, location_building, location_room,
          priority, status, is_anonymous, resolved_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        ticketCode,
        student.id,
        categoryId,
        assignedAdminId,
        item.title,
        item.description,
        item.building,
        item.room,
        item.priority,
        item.status,
        item.isAnonymous,
        resolvedAt
      );

    const complaintId = Number(info.lastInsertRowid);

    let prev = null;
    for (const upd of item.updates) {
      db.prepare(
        `INSERT INTO complaint_updates (complaint_id, updated_by, old_status, new_status, note)
         VALUES (?, ?, ?, ?, ?)`
      ).run(complaintId, upd.by, prev, upd.status, upd.note);
      prev = upd.status;
    }

    if (item.comment) {
      db.prepare(
        'INSERT INTO comments (complaint_id, user_id, message, is_internal) VALUES (?, ?, ?, 0)'
      ).run(complaintId, item.comment.by, item.comment.message);
    }

    if (item.feedback) {
      db.prepare(
        'INSERT INTO feedback (complaint_id, student_id, rating, comment) VALUES (?, ?, ?, ?)'
      ).run(complaintId, student.id, item.feedback.rating, item.feedback.comment);
    }

    if (item.status === 'resolved' || item.status === 'in_progress') {
      createNotification(db, {
        userId: student.id,
        complaintId,
        title: `Update on ${ticketCode}`,
        message: `Your complaint "${item.title}" is now ${item.status.replace('_', ' ')}.`
      });
    }
  }

  console.log('[seed] Created sample complaints for hackathon demo.');
}

if (require.main === module) {
  seedDatabase();
  console.log('[seed] Done.');
}

module.exports = { seedDatabase };
