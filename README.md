# CampusFix – Smart Campus Problem Solver

A full-stack hackathon project built with **HTML, CSS, JavaScript**, **Node.js (Express)**, **SQLite (`node:sqlite`)**, and a clean **REST API** — ready for future **Python AI** integration.

## Folder Structure

```text
campusfix/
├── package.json
├── .env.example                 # Copy to .env for custom settings
├── data/                        # SQLite database file (created automatically)
├── uploads/                     # Uploaded complaint photos (protected via API)
├── ai-service/
│   └── README.md                # JSON contract for plugging in Python AI later
├── server/
│   ├── server.js                # Entry point (Express, security headers, routes)
│   ├── config.js                # Environment & storage configuration
│   ├── db/
│   │   ├── database.js          # SQLite schema & helpers
│   │   └── seed.js              # Seeds departments, categories, demo accounts & tickets
│   ├── middleware/
│   │   ├── auth.js              # HttpOnly JWT cookie auth + RBAC middleware
│   │   └── upload.js            # Safe image upload (JPG/PNG/WEBP, 5 MB max)
│   ├── services/
│   │   └── aiClient.js          # Python AI client with safe local fallback
│   └── routes/                  # Modular REST API endpoints
└── public/                      # Frontend HTML, CSS, and Vanilla JS
    ├── index.html               # Landing page with live public stats
    ├── login.html               # Student & Admin login
    ├── register.html            # Student signup
    ├── student-dashboard.html   # Student KPIs, tickets & notifications
    ├── submit-complaint.html    # Report form + photo upload + anonymous + AI suggest
    ├── complaint-detail.html    # Status timeline, comments, internal notes & star rating
    └── admin-dashboard.html     # Admin KPIs, department/priority charts & triage table
```

## Quick Start (Local Demo)

1. Make sure you have **Node.js v22.5+** (tested on v24).
2. Inside the `campusfix` folder, install packages:
   ```bash
   npm install
   ```
3. Start the server:
   ```bash
   npm start
   ```
   (Use `npm run dev` to auto-restart when editing server files.)
4. Open **http://localhost:3000** in your browser.

On first launch, CampusFix automatically creates `data/campusfix.db`, sets up all 10 relational tables, and seeds departments, categories, demo accounts, and 4 realistic sample complaints.

## Demo Login Accounts

| Role | Email | Password |
| :--- | :--- | :--- |
| **Student** | `student@campusfix.edu` | `Student@123` |
| **Admin** | `admin@campusfix.edu` | `Admin@123` |

*(Change these via environment variables before deploying to production!)*

## Key Features Included

- **Student Portal**: Sign up, log in, submit complaints with optional photo proof and anonymous mode, track unique ticket codes (`CF-2026-0001`), receive in-app notifications, post comments, withdraw unreviewed complaints, and give 1–5 star feedback once resolved.
- **Admin Console**: Role-protected dashboard, filter/search across all tickets, priority & status updates with timeline notes, private internal staff notes, anonymous student identity masking, department & priority bar charts, and AI insight cards.
- **Security Basics**: `bcryptjs` password hashing, `HttpOnly` + `SameSite=Lax` JWT cookies, backend RBAC + ownership checks, protected attachment serving (`GET /api/attachments/:id`), parameterized SQLite queries, `helmet` security headers, rate limiting on auth routes, safe DOM rendering (`textContent`), and MIME/size validation on uploads.
- **Future Python AI Slot**: Click **Smart Suggest** on the complaint form to test the integration today using the local rule-based preview. Later, start a Python service following `ai-service/README.md` and set `AI_SERVICE_URL` in `.env`.

## Deploying to Render / Railway (Later)

1. Set `NODE_ENV=production` and a long random `JWT_SECRET`.
2. Mount a **persistent disk/volume** and point `DB_PATH` and `UPLOAD_DIR` to it so SQLite data and photos survive restarts.
3. Set `FRONTEND_ORIGIN` to your live HTTPS URL (e.g., `https://campusfix.onrender.com`).
4. Set `SEED_DEMO_DATA=false` if you don't want sample tickets in production.
5. Change `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` before first boot.
