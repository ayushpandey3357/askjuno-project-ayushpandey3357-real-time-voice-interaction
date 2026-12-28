# Ask Juno — AI-Powered Student Admission Platform

A modern, personalised, full-stack student admission platform with a **guest-first
onboarding flow**: students complete their entire admission assessment as a
guest, explore real college recommendations, then sign up to save everything
permanently. Built by upgrading the original modular Ask Juno app — preserving
all existing features, database integrations, API connections and the
conversational workflow.

## Guest-First Conversational Journey

```
Landing → Juno conversation (guest) → Live university + scholarship results
        → Signup / Login → Dashboard
```

Students do **not** need to sign up or log in before starting. One clean,
adaptive conversation (`ConversationalCounsellor`) replaces the former separate
Study Information, Study Preferences and Further Details questionnaire pages.
Juno asks **one question at a time**, chooses the next question from the previous
answer, and keeps every earlier answer editable in the side panel.

The conversation collects, in a dynamically determined order:

1. Whether a student or parent is exploring (and the parent/student names)
2. Study destination (India / abroad / both) and preferred countries
3. Programme level, course and specialisation
4. Qualification, boards, academic scores and graduation/completion year
5. English proficiency and entrance examinations where the programme needs them
6. Annual tuition and overall budget (with live currency conversion)
7. Accommodation preference, preferred intake and scholarship needs
8. Priorities (affordability, rankings, placements, research, and so on)

Every answer is persisted for guests in browser storage and for signed-in
students in `AccountState`, so a refresh or navigation never loses progress and
no question is asked twice. When the plan is complete Juno shows a requirement
summary, then live **MeetUniversity** university cards and **Scholarship Engine**
awards, matched against destination, level, course, scores and budget. Cards
have loading, empty and error states and mark fields the APIs do not publish as
`Not available`.

Guests can open university details, save colleges, compare up to 3, and sign up
only **after** seeing recommendations. Signup migrates the guest profile,
conversation, saved colleges and comparisons into the new account.

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React 19 + TypeScript + Vite + Tailwind CSS 4 + lucide-react + React Router state |
| Backend | Node.js + Express 5 (ESM) |
| Database | **PostgreSQL** via Prisma ORM — a free Neon database works for both development and the hosted API. |
| ORM | Prisma 6 |
| Auth | bcryptjs (password hashing) + JWT (sessions) |
| Email | Resend / SMTP / mock (dry-run to `server/outbox`) |

> **Database choice:** PostgreSQL via Prisma. The API now runs on Render's free
> plan, which cannot attach a disk, so the data lives in a free hosted database
> (Neon) instead of a SQLite file. Put its address in `DATABASE_URL`; the same
> address works for local development. The old SQLite migrations stay in
> `server/prisma/migrations-sqlite` for history only.

## Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Environment
cp .env.example .env        # then edit secrets if needed

# 3. Generate Prisma Client
npx prisma generate --schema server/prisma/schema.prisma

# 4. Apply the checked-in database migrations without resetting existing data
npx prisma migrate deploy --schema server/prisma/schema.prisma

# 5. Seed scholarships
npm run db:seed

# 6. Start the backend API (port 3001)
npm run server

# 7. Start the frontend (port 5173) — in another terminal
npm run dev
```

The Vite dev server proxies `/api` → `localhost:3001` (configured in
`vite.config.ts`).

## Accounts and saved progress

Sign-up and sign-in use the Express API, bcrypt-hashed passwords, and the
PostgreSQL database in `DATABASE_URL`. Guest preferences, role, conversation, saved and
compared colleges, generated report history, and document metadata are
migrated into a per-user account snapshot at registration. Existing normalized
profile, college, and document records remain in their current tables. Sign-in
restores the account snapshot; logging out removes the browser session token,
not the account data.

Set `JWT_SECRET` in `.env` to a unique random value before using accounts
persistently (for example, generate one with
`node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`).
The server loads `.env`; in development, if no secret is configured it uses a
temporary random key and requires sign-in again after a server restart.
Production startup refuses to run without `JWT_SECRET`. Do not use the example
placeholder as a production secret.

For local checks, run `npm test`, `npm run build`, and `npm run lint`. Use
`npx prisma migrate deploy --schema server/prisma/schema.prisma` to apply
pending additive migrations; do not use `npm run db:reset` for existing data.
The database is remote, so the same data is used on your machine and on the
hosted API. A free Neon database sleeps after some idle time; the first query
then takes a few seconds.

## Architecture

### Backend (`server/`)

| File | Purpose |
|------|---------|
| `index.js` | Express API server — auth, profile, journey, colleges, scholarships, applications, documents, reports |
| `services/scholarshipEngine.js` | Server-only Scholarship Engine client: token login, timeout/retry, cache, country/report/admin calls and field normalisation |
| `db.js` | Prisma client singleton |
| `catalog.js` | College + scholarship catalogue and server-side recommendation engine |
| `mailer.js` | CSV report builder + email delivery (Resend/SMTP/mock) |
| `auth.js` | Password hashing, JWT, auth middleware |
| `seed.js` | Populates the scholarships table |
| `prisma/schema.prisma` | Relational schema (13 tables) |
| `prisma/migrations/` | SQL migrations (never edit tables manually) |

### Database Schema (13 tables)

- **User** — student or parent accounts (unique email, bcrypt-hashed password)
- **AccountState** — per-account conversational profile, role, history, comparisons, reports, and document metadata
- **StudentProfile** — personal + academic (1:1 with User)
- **AdmissionPreferences** — destination, budget, accommodation (1:1)
- **AcademicDocument** — uploaded scorecards/documents
- **SavedCollege** — saved colleges (unique per user+college)
- **CollegeRecommendation** — persisted recommendations
- **Scholarship** — scholarship catalogue
- **StudentScholarship** — tracked scholarships (unique per user+scholarship)
- **AdmissionProgress** — journey progress (current step, completed steps)
- **Application** — application tracker (unique per user+college)
- **AuthToken** — email verification + password reset tokens
- **GuestSession** — legacy server-side guest assessment data (expires after 7
  days). The current guest-first UI keeps exploration on the device until the
  user signs up or signs in and explicitly migrates or discards it.

All tables have primary keys, foreign keys (with cascade delete), unique
constraints, indexes, and created/updated timestamps.

### Frontend (`src/`)

| Component | Screen |
|-----------|--------|
| `Sidebar.tsx` | Sidebar navigation (9 items) |
| `AuthScreen.tsx` | Login / register / forgot / reset password |
| `Dashboard.tsx` | Overview — welcome, stats, journey, recs, activity |
| `ConversationalCounsellor.tsx` | One-question-at-a-time counselling chat for guests and signed-in students |
| `CounsellingAnswerPanel.tsx` | Chips, multi-select, text and budget controls for the active question |
| `CounsellingResults.tsx` | Requirement summary, MeetUniversity university cards, scholarship cards, details and compare |
| `Counsellor.tsx` | Legacy AI counsellor chat (no longer wired into the app shell) |
| `Profile.tsx` | Edit personal, academic, preferences, financial, accommodation |
| `MyColleges.tsx` | Saved + recommended colleges |
| `Compare.tsx` | College comparison (up to 3) |
| `ScholarshipsScreen.tsx` | Country scholarship discovery, profile-based matching, filters, reporting and tracking |
| `ScholarshipAdmin.tsx` | Admin-only scholarship summary and report management (shown only when the server confirms admin access) |
| `Applications.tsx` | Application tracker |
| `Documents.tsx` | Document uploads + CSV report generation |
| `Settings.tsx` | Account & security info |

The database is the **single source of truth** for signed-in students. The
counselling chat persists its profile, conversation and shortlist to
`AccountState` (plus the normalized profile/preferences/journey tables) after
every change; on re-login the student resumes at the last unanswered question
without re-answering. Guest progress stays on the device until signup or login
merges it into the account.

### Voice Conversations

The shared counsellor chat supports browser speech recognition and speech
synthesis when available. Voice answers and typed answers use the same chat
handlers and admission journey state; no voice backend, external voice SDK, or
additional browser storage is introduced. Students can continue by text when
their browser or microphone does not support voice input.

## Security & Privacy

- Passwords hashed with **bcryptjs** (10 rounds)
- **JWT** sessions (7-day expiry), verified on every protected endpoint
- **Auth middleware** (`requireAuth`) on all student-data routes
- **User-level data isolation** — every query is scoped to `req.user.id`
- **File upload validation** — PDF/PNG/JPEG only, 5 MB max (multer)
- **Secrets in env vars** — `JWT_SECRET`, `RESEND_API_KEY`, SMTP credentials
- Passwords, API keys and private documents are never exposed to the client

## Email & CSV Reports

- `POST /api/reports/generate` (auth-protected) — builds a CSV summary of the
  student's profile, recommendations and scholarships, delivers it by email, and
  returns the CSV for download.
- `POST /api/email` (backward-compatible) — preserves the Phase 8 ChatCounsellor
  email flow.
- Email provider is selected via `EMAIL_MODE`: `mock` (default, writes to
  `server/outbox/`), `resend`, or `smtp`.

## Testing

```bash
# API tests (Python, no dependencies)
python3 server/test-api.py
python3 server/test-e2e.py      # logged-in flow: 25 checks
python3 server/test-guest.py    # guest-first flow: 36 checks (Scenarios A–D)
node --experimental-strip-types --test tests/voice.test.ts
```

- **test-e2e.py** — logged-in flow: register → login → complete journey →
  academic details → ₹2,00,000 budget → accommodation → recommendations → save 3
  colleges → logout → login → verify persistence → update budget → recs refresh →
  **two-account isolation** → security checks. All 25 checks pass.
- **test-guest.py** — guest-first flow covering all required scenarios:
  - **A. New Student** — guest completes journey without signup → receives
    recommendations → signs up → verifies all guest data migrated → dashboard
  - **B. Existing Student** — guest completes assessment → logs in instead →
    merge offered → existing data NOT overwritten → guest colleges merged
  - **C. Registration Failure** — invalid signups rejected → guest data
    preserved → successful retry
  - **D. Returning Student** — logout → login → dashboard retrieves all saved
    data → no duplicate account
  All 36 checks pass.

## MuCommissionSearchPortal Integration

Ask Juno can read its college/course data from the MuCommissionSearchPortal API
instead of the offline sample catalogue. The integration is server-side only:
the browser calls `GET /api/portal/colleges`, and `server/portal.js` authenticates
with `grant_type: client_credentials`, caches the token and the mapped results,
and normalises portal courses into Ask Juno colleges (one per university).

Configure in `.env`:

```bash
PORTAL_API_URL=http://localhost:3002   # portal origin (not Ask Juno's PORT)
PORTAL_CLIENT_ID=cli_xxxxxxxx
PORTAL_CLIENT_SECRET=sec_xxxxxxxx
PORTAL_TIMEOUT_MS=4000
PORTAL_CACHE_TTL_MS=300000
```

No frontend toggle exists: the server enables the portal only when all three
`PORTAL_*` credential variables are set.

Behaviour:

- Used by discovery, recommendations, comparison, and the counsellor flow
  (all of them go through `getColleges` / `recommend`).
- `/api/colleges/recommendations`, save, saved and compare resolve
  `portal-<universityId>` ids against the portal, so portal colleges can be
  saved and compared like catalogue colleges.
- Commission figures are **never** mapped into the app: they are internal
  partner data in the portal.
- If the portal is unconfigured, unreachable, or has no match for the student's
  destination/course, Ask Juno silently falls back to the offline catalogue.
- `/api/health` reports `portal: "configured" | "disabled"`.

## Scholarship Engine

Ask Juno reads country scholarships from the external Scholarship Engine through
server-only routes. The browser never receives the engine token or credentials.
The existing scholarship tracking tables are preserved: each engine record is
linked to a local `Scholarship` row by a unique `externalRecordId`.

Configure on the API host (not in Vercel frontend variables):

```bash
SCHOLARSHIP_ENGINE_BASE_URL=http://localhost:8787
SCHOLARSHIP_ENGINE_EMAIL=
SCHOLARSHIP_ENGINE_PASSWORD=
# Optional: Ask Juno account emails allowed to use the scholarship admin panel.
SCHOLARSHIP_ADMIN_EMAILS=
```

Apply the additive database migration once before using tracking on this
version:

```bash
npx prisma migrate deploy --schema server/prisma/schema.prisma
```

The integration adds these authenticated Ask Juno routes:

- `GET /api/scholarships/countries` and `GET /api/scholarships/countries/:slug`
- `POST /api/scholarships/engine/track` (saves an engine record and tracks it)
- `POST /api/scholarships/reports` (forwards a report to the engine)
- `GET /api/scholarships/admin/summary`, `GET /api/scholarships/admin/reports`, `DELETE /api/scholarships/admin/reports/:id`
- `GET /api/scholarships/status` (UI capability check for the admin panel)

## Remaining Configuration / Notes

- **Email**: Real email delivery (Resend/SMTP) is implemented but only tested in
  mock mode. Set `EMAIL_MODE=resend` + `RESEND_API_KEY` (or SMTP vars) for live
  sending.
- **Scorecard extraction**: Currently filename-based (best-effort). Production
  would use OCR/PDF parsing.
- **College data**: Uses a verified offline catalogue (17 colleges). The live
  IPEDS + College Scorecard APIs remain wired in `src/lib/collegeService.ts` for
  the frontend discovery screen.
- **PostgreSQL**: Switch provider + `DATABASE_URL` for production; run
  `npx prisma migrate deploy`.
#   a s k j u n o - p r o j e c t 
 
 