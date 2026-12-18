# CareSync Server (`caresync-backend`)

Express + Mongoose + MongoDB Atlas backend API for the **CareSync** doctor booking, telehealth, membership, and AI triage platform.

## Live Links
- **Backend API:** https://caresync-backend-one.vercel.app
- **Health Check:** https://caresync-backend-one.vercel.app/api/health
- **Frontend App:** https://caresync-liveside.vercel.app
- **Frontend Repo:** https://github.com/jonathanavibis/caresync-liveside

## Stack & Security
- **Express** + **Mongoose** (cached connection for Vercel serverless)
- **Custom JWT** stored in `httpOnly` cookies (`SameSite=None; Secure` in production), **bcryptjs** password hashing
- **Google ID Token** verification (`google-auth-library`) & **GitHub OAuth** state-verified callback
- **Stripe Hosted Checkout** (test mode) with server-computed amounts and membership discounts
- **@google/genai** (`GEMINI_MODEL` in env) for structured triage & fast moderated patient chat
- **ImgBB** server-side image hosting proxy for profile photos & medical license proofs
- Role-based access control (`patient`, `operator`, `admin`) securing `/api/appointments`, `/api/slots`, `/api/admin/*`, and `/api/users/*`

## Core API Route Groups
- `GET /api/health` — API & MongoDB connection status
- `/api/auth/*` — register (`patient`/`operator` only), login, google, github, logout, me
- `/api/users/*` — profile update, ImgBB upload, operator license application, wishlist toggle/list
- `/api/departments` — active medical departments with verified doctor counts
- `/api/doctors/*` — featured doctors, combined search/filter/sort/pagination, doctor details
- `/api/slots/*` — JWT-secured slot listing and verified-doctor `Asia/Dhaka` CRUD (past/overlap rejection + unique index)
- `/api/appointments/*` — price preview, atomic 15-min slot hold booking, cancel pending, receipt payload, operator queue, status transitions, prescriptions
- `/api/payments/*` — Stripe Checkout retry, server verification (idempotent + late-payment `RefundRequired` flagging), cancel & hold release, payment history
- `/api/memberships/*` — plans (`Basic`, `CareSync Plus` 15%, `Family Care` 25%), Stripe Checkout, server verification, expiry handling, cancel
- `/api/reviews/*` — completed-visit reviews with automatic doctor rating recalculation
- `/api/tickets/*` — Contact support ticket creation & user ticket lookup
- `/api/analytics/operator` — MongoDB `$match` → `$group` → `$project` pipelines (revenue, monthly volume, average rating)
- `/api/admin/*` — overview metrics, doctor verification/badges/suspension, user roles, departments CRUD, all bookings, payment audit, tickets
- `/api/ai/*` — rate-limited `/triage` and `/chat` powered by Gemini with safety/abuse moderation

## Environment Variables
Copy `.env.example` to `.env` and fill in your values (never commit `.env`):
- `PORT`, `NODE_ENV`
- `MONGODB_URI`, `MONGODB_DB_NAME`
- `CLIENT_URL`, `SERVER_URL`
- `JWT_SECRET`, `JWT_EXPIRES_IN`
- `GOOGLE_CLIENT_ID`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_CALLBACK_URL`
- `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`
- `STRIPE_SECRET_KEY`
- `IMGBB_API_KEY`
- `GEMINI_API_KEY`, `GEMINI_MODEL`

## Local Setup & Seeding
```bash
npm install
npm run seed   # Seeds admin, test patient, 6 departments, 6 verified doctors & 72 upcoming slots
npm run dev    # Starts local Express server on http://localhost:5000
```

## Seeded Test Credentials
- **Admin:** `admin@caresync.health` / `Admin@CareSync2026` (overridable via env)
- **Verified Doctor:** `dr.farhana@caresync.health` / `Doctor@2026`
- **Patient:** `patient@caresync.health` / `Patient@2026`
