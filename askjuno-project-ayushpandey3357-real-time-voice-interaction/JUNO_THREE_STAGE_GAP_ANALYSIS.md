# Ask Juno — Three-Stage Paid Journey: Implementation Gap Analysis

**Type:** read-only audit. No code, schema, configuration, commit, push or deployment was made.
**Branch:** `arena/b84eccce-askjuno-project-ayushpandey335` · **HEAD:** `cf82c25` · **Production:** `dpl_99h92yfhNBxFCNYMLLXUpA2UZGg6` (`https://askjuno.vercel.app`)
**Inputs:** the JUNO Three-Stage Paid Student Journey playbook (₹9 / ₹1,999 / ₹2,999) and the repository as it stands.
**Constraint reminder:** `MONETIZATION_MODEL.md` was read only, never modified. It describes a *different* price model (₹99 Merit Pass / ₹499 Premium) and is marked "not implemented yet" — see Decision D-1.

---

## 0. Architecture as it exists today

| Layer | Reality in the repo |
|---|---|
| Frontend | React 19 + Vite 8 + TypeScript 7 + Tailwind v4 SPA (`src/`). `react-router-dom` is a dependency but navigation is a `view` state machine in `src/App.tsx`. Deployed as static assets on Vercel. |
| Backend | Express 5 in `server/` (`server/index.js`, 2,243 lines; ~65 routes). **Not** a separate repo and **not** Supabase — see §5. |
| Database | PostgreSQL (Neon) through Prisma 6 + `@prisma/adapter-pg` (`server/db.js`), 13 models, 3 committed migrations (`server/prisma/migrations`). |
| Auth | Own JWT (7-day, `jsonwebtoken`) + `bcryptjs`, email verification / password reset via `AuthToken`, role field used for scholarship admin. |
| Hosting | Vercel serves `dist/` and rewrites `/api/:path*` → `https://askjuno-api.onrender.com/api/:path*` (`vercel.json`). Render free plan: sleeps after 15 min idle, **ephemeral disk — uploads and the email outbox live in `/tmp` and are lost on restart** (`DEPLOY_RENDER.md` §7). |
| Provider integrations (server-side only) | MeetUniversity (`server/portal.js`), FindScholarship.org + Scholarship Engine (`server/scholarships.js`, `server/services/scholarshipEngine.js`), FX (`server/fx.js`), optional OpenAI wording layer (`server/ai.js`), Resend/mock email (`server/mailer.js`). |
| Frontend API client | `src/lib/api.ts` (690 lines) — one typed surface over all `/api` routes; base URL from `src/lib/apiBase.ts` (`VITE_API_BASE_URL` or same-origin `/api`). |
| Tests / gates | `npm test` = 451 tests (frontend `tests/*.test.ts` + 4 server suites), `npx tsc -b`, `npm run lint` (oxlint, 0 errors / 71 warnings), `npm run build`. |

---

## A. Existing functionality (verified in code)

### A1. Counselling questionnaire and components
- **Active journey component:** `src/components/ConversationalCounsellor.tsx` (1,213 lines) — used for both guests (`mode="guest"`, rendered by `App.tsx`) and accounts (`mode="account"`). Two-column page: left "Your plan so far" summary, right counselling transcript + answer panel + voice assistant.
- **Supporting components:** `CounsellingAnswerPanel.tsx` (chips / multi-select / text / number input), `CounsellingResults.tsx` (results + scholarships), `VoiceAssistant.tsx` (browser `SpeechRecognition` + `speechSynthesis`, no server STT/TTS), shared `ui.tsx` primitives.
- **Flow engine:** `src/lib/counsellingFlow.ts` (1,328 lines) — 15 primary steps in phases `about`, `destination`, `study`, `funding`, `details`: student/parent name, destination, countries, level, degree, course, specialisation, tuition budget, total budget, accommodation, intake, scholarship need, priorities. Each step owns `isAnswered`, `apply`, `answerText`, optional chips and currency handling.
- **Conditional academic bank:** `src/lib/onboardingEngine.ts` (1,180 lines) with tracks `bachelor | master | mba | diploma | phd | generic` (`onboardingTrack`, `usesConditionalOnboarding`) and per-answer branching (e.g. Class 12 vs Diploma vs pursuing-Bachelor's; `entranceExam === 'Other entrance exam'` adds a name question; leadership detail only if leadership = Yes). Steps: `qualification`, `profile-fit-work`, `profile-fit-english`.
- **Progress + plan:** `buildCounsellingPlan`, `getCounsellingProgress`, `counsellingProgressDisplay` (heading / "N% complete · X answered" / `aria-valuetext`), `counsellingSummary` (the seven left-panel sections).
- **Legacy, currently unreachable from `App.tsx`:** `ChatCounsellor.tsx` (≈3.9k lines), `ChatCards.tsx`, `ChatSidePanels.tsx`, `Counsellor.tsx`, `GuestCounsellor.tsx`, `GuestExplore.tsx`, `QuestionnaireFlow.tsx`, `UniversityResultsPage.tsx`, `StudentDashboard.tsx`, `CollegeDiscovery.tsx`, `Scholarships.tsx`. They still compile, are still covered indirectly, and contain reusable pieces (consultation request form, country-fit screen, profile-fit report card).

### A2. Student profile and answer persistence
- **Account mode:** debounced (800 ms) `PUT /api/account/state` storing `stateJson` per user (`AccountState` model) with a strict field whitelist (`server/account-state.js` `PROFILE_FIELDS`) covering all 49 profile fields incl. `onboardingAnswers`, `academicDetails`, `consultationBooking`; plus mirrors `POST /api/journey/save`, `PUT /api/profile`, `PUT /api/preferences`, `PUT /api/account/compared-colleges`, `POST /api/account/state/merge`.
- **Guest mode:** 400 ms debounce to `localStorage` (`askjuno_guest_data`, `askjuno_guest_conversation`, `askjuno_pending_counselling`, `askjuno_report_history`, `askjuno_role`), plus a server-side `GuestSession` row (27 columns, expiry) and `POST /api/guest/signup` / `/merge` to carry a guest into a real account.
- **Guest quota:** `GuestSearchUsage` (3 free searches) enforced server-side by `guestSearchGuard`.
- **Access gating:** `src/lib/counsellingAccess.ts` — guests complete counselling freely; an account is requested only for account-required actions (`onSignupReady`). This is signup gating, **not** payment gating.

### A3. MeetUniversity integration (server-side only)
- `server/portal.js` (2,183 lines): OAuth-style client-credentials + refresh-token handling, 15 s timeout, 5-minute response cache (`MEETUNIVERSITY_CACHE_TTL_MS`), course mapping (`mapPortalCourses`), country filter mapping, India/global split, ranking parse, IELTS/tuition/intake normalisers.
- Routes: `/api/portal/colleges`, `/search`, `/suggest`, `/university-results` (discovery; page size 200, up to 40 pages = ~8,000 course records), `/programme-requirements`, `/universities`, `/universities/:id`, `/courses/:id`, `/lookups/:type`; plus `/api/colleges/recommendations`, `/saved`, `/compare`, `/retry`.
- Credentials never reach the browser (`MEETUNIVERSITY_CLIENT_ID/SECRET` are server env only).

### A4. Scholarship integration
- `server/scholarships.js` (584 lines): two live sources — FindScholarship.org (public catalogue, or documented `/api/v1` with `FINDSCHOLARSHIP_API_KEY`, 24 h cache) and the Scholarship Engine (own login, 6 h cache, country list/detail).
- Routes: `/api/scholarships`, `/tracked`, `/track`, `/:id/status`, `/status`, `/countries`, `/countries/:slug`, `/engine/track`, `/reports`, `/admin/*`.
- Frontend matching: `src/lib/scholarshipMatching.ts`, `scholarshipFilters.ts`, `scholarshipService.ts` (tier / deadline / level / destination fit with explicit reasons).

### A5. Authentication
- `server/auth.js` + `/api/auth/*`: register, login, logout, me, verify-email, forgot-password, reset-password. JWT 7 days, bcrypt hashing, per-user data isolation, email delivery via Resend or mock outbox. **No Supabase anywhere in the application code** — the only mention of the word is a comment that the third-party Scholarship Engine has *its own* Supabase JWT login, which Ask Juno performs server-side (`server/services/scholarshipEngine.js` line 6).

### A6. Matching and recommendation logic
- `src/lib/recommender.ts` — `scoreCollege`, `categoriseRisk`, `evaluateCollegeEligibility`, `financialAssessment`, course/level/specialisation relevance, English-requirement parsing.
- `src/lib/counsellingResults.ts` — `buildUniversityCard(s)`, `rankUniversityRecommendations`, preferred-country vs worldwide split, scholarship signals per university.
- `src/lib/universityRanking.ts` — "better university rankings" priority and `sortByUniversityRanking`.
- `src/lib/universityDiscovery.ts` — paged MeetUniversity discovery with in-memory cache and page caps.
- `src/lib/fx.ts`, `destinationCost.ts`, `funding.ts`, `countryRecommendation.ts` — budget and country cost context.
- Server also persists recommendation rows (`CollegeRecommendation`) when authenticated.

### A7. Payment gateways
- **None.** No Razorpay/Stripe/PayU/Cashfree dependency, no `order`, `payment`, `webhook`, `entitlement`, `purchase` or `plan` code in `src/` or `server/`. Grep across the repo returns matches only inside `MONETIZATION_MODEL.md`.

### A8. Report generation
- **Client-side builders:** `src/lib/report.ts` — `buildReportCSV` (3 sections: student information incl. profile-fit snapshot, college recommendations, scholarship information) and `buildReportPDF`; `src/lib/conversationPdf.ts` — `buildConversationPDF`; downloads via Blob in the browser.
- **Server endpoints:** `POST /api/reports/generate` (auth; rebuilds the CSV from DB + MeetUniversity, emails it via Resend, returns `csv` + `filename`), `GET /api/reports/history` (derived from the mock outbox only), `POST /api/conversation/pdf` (emails a client-built PDF ≤ 4 MB), legacy unauthenticated `POST /api/email`.
- **No stored report artefacts:** reports are generated on demand and never persisted as a document with an id, version or link.

### A9. Document upload
- `multer` disk storage → `UPLOAD_DIR` (defaults to `server/uploads`, i.e. `/tmp` on Render), **5 MB limit**, MIME allow-list `application/pdf | image/png | image/jpeg | image/jpg`.
- `AcademicDocument` model (`documentName`, `documentType` = MIME, `storagePath`, `createdAt`), routes `GET /api/documents`, `POST /api/documents/upload`, `DELETE /api/documents/:id`, `GET /api/documents/:id/file`.
- UI: `Documents.tsx` (list, upload, delete, "Generate CSV report") and an academic scorecard upload in `Profile.tsx`; both accept `.pdf,.png,.jpg,.jpeg`. No per-file download button is wired (the endpoint exists; `api.ts` exposes no `documents.file`).
- **No document taxonomy** (a CV, an SOP and a marksheet are indistinguishable — only the MIME type is stored), no versioning, no review/approval state.

### A10. Booking, calendar, notifications
- **No slot or calendar system.** The only booking artefact is `ConsultationBooking` (`type`, `name`, `phone`, `email`, **free-text `preferredTime`**, `destinationCourse`, `consent`, `submittedAt`) in `src/types.ts`, produced by an inline consultation form in the **legacy** `ChatCounsellor.tsx` (reachable only from orphaned components) and displayed read-only in `Dashboard.tsx` / `DashboardDrawer.tsx`.
- **Notifications:** email only — `deliverReportEmail`, `deliverConversationPdf`, `deliverAuthEmail` (`server/mailer.js`) through Resend or a mock outbox. No SMS, WhatsApp, push, in-app centre or calendar invites.

### A11. Analytics and CRM
- **None.** No GA4/gtag, Segment, Mixpanel, PostHog or Sentry in the code; no event bus beyond internal React state and two bespoke `window` events (`askjuno:guest-search-updated`, `askjuno:guest-search-limit`). Vercel Web Analytics / Speed Insights IDs exist at project level but no client SDK is shipped (`webAnalytics: false`).

### A12. Frontend / backend responsibilities
- **Frontend (Vercel):** all UI, the entire counselling plan/summary/progress computation (`counsellingFlow`, `onboardingEngine`, `counsellingResults`, `recommender`), recommendation scoring and ranking, report CSV/PDF construction, guest localStorage persistence, voice via browser APIs.
- **Backend (Render + Neon):** auth, account-state persistence, provider proxying (MeetUniversity, scholarships), FX, AI wording, uploads, email delivery, guest sessions/quota, report email dispatch.
- **Boundary facts that matter for the paid journey:** the browser currently computes everything (scoring, report text) and the server stores state; there is no server-side entitlement check, price authority or report store — exactly what the playbook requires before money changes hands.

---

## B. Missing functionality

| # | Requirement | Status | Evidence / gap |
|---|---|---|---|
| B-1 | Stage 1 "**short** discovery questionnaire" | **Missing** | The active journey is 15 primary steps **plus** a conditional academic bank (bachelor Class-12 path ≈ 11 more questions, master/PG ≈ 10+, PhD ≈ 11). Nothing selects a shortened subset; no "quick scan" mode exists. |
| B-2 | Stage 1 payment (₹9) | **Missing** | No gateway, order, checkout, webhook, receipt or entitlement code anywhere. |
| B-3 | Stage 1 webinar registration | **Missing** | No webinar/event/registration concept, no webinar platform, no attendee model. |
| B-4 | Stage 1 "Initial University Match Report" as a *deliverable* | **Partial** | The results view and CSV/PDF builders exist, but the report is not gated, not branded as a paid artefact, not stored or shareable by link, and has no report id. |
| B-5 | Stage 2 "Detailed Profile Strength Assessment" | **Partial** | Only a 5-question clarity snapshot (`PROFILE_FIT_QUESTIONS`, `evaluateProfileFit` → `{specific}/5` + label) and per-university eligibility cards. No multi-dimension scored assessment, no weaknesses/strengths matrix, no assessment report. |
| B-6 | Stage 2 English/tests capture | **Exists** | IELTS/TOEFL/PTE/Duolingo + score, GRE/GMAT follow-ups, destination-aware entrance exams. |
| B-7 | Stage 2 projects/internships/work experience/achievements | **Partial** | Single "main" project question + free-text detail (master), MBA work/leadership block, PhD research/publications. No achievements, awards, volunteering, certifications, or a repeatable list of experiences. |
| B-8 | Stage 2 CV / SOP / document uploads | **Partial** | Generic 5 MB PDF/PNG/JPEG upload only; no document types, no CV/SOP slots, no prompt/guidance, no status (submitted / under review / accepted), and files are lost on Render restart. |
| B-9 | Stage 2 assessment report | **Partial** | The generic CSV/PDF report exists; there is no assessment-specific artefact, no server-side generation, no PDF from the server. |
| B-10 | Stage 2 "limited expert guidance session" | **Missing (only as legacy artefact)** | An inline consultation *request* exists in orphaned `ChatCounsellor.tsx`, with free-text `preferredTime`; nothing is scheduled, paid or confirmed. |
| B-11 | Stage 3 one-to-one strategy session | **Missing** | No session product, no counsellor roster, no assignment. |
| B-12 | Stage 3 available counsellor slots | **Missing** | No availability model, no timezone handling, no calendar integration. |
| B-13 | Stage 3 booking + payment | **Missing** | No booking entity or endpoint; no payment. |
| B-14 | Stage 3 written Admission Strategy Summary | **Missing** | No template, no storage, no delivery/share mechanism. |
| B-15 | Stage/entitlement enforcement | **Missing** | Nothing distinguishes a ₹9 buyer from a free guest; all paid features are currently visible to everyone (see B-16). |
| B-16 | Server-side price authority / receipt records | **Missing** | `MONETIZATION_MODEL.md` §6 explicitly requires server-side order creation and idempotent webhooks — none of that exists yet. |
| B-17 | Analytics/funnel instrumentation | **Missing** | No stage-aware event tracking (see §11). |
| B-18 | Counsellor/admin role & tooling | **Missing** | No counsellor role, no session queue, no document review workspace, no notes. |

---

## C. Existing components that can be reused

**Directly reusable, no redesign**
- `ConversationalCounsellor.tsx` — the whole counselling surface, including the permanent left summary panel with seven independent accordions (About you / Study plans / Academics / English proficiency / Budget and funding / Priorities / How matching works), the Student/Parent switch, progress card, voice assistant and autosave indicator. It already accepts `mode`, `role`, `onSignupReady`.
- `CounsellingAnswerPanel.tsx` — chips, multi-select, numeric input, "Skip for now", custom answers.
- `CounsellingResults.tsx` — Best Matches in preferred countries (+ ranking variant), More Universities in preferred countries, Worldwide options, scholarship recommendations, data-provenance notes.
- `counsellingFlow.ts` / `onboardingEngine.ts` — the question bank and conditional UG/PG branching (the raw material for a "short discovery" subset), plus `counsellingSummary` and progress helpers.
- `recommender.ts`, `counsellingResults.ts`, `universityRanking.ts`, `universityDiscovery.ts`, `fx.ts`, `destinationCost.ts`, `funding.ts` — scoring/ranking/reporting engines.
- `report.ts` (`buildReportCSV` / `buildReportPDF`), `conversationPdf.ts` — Stage 1 report and Stage 3 summary can start from these builders.
- `Documents.tsx`, `Profile.tsx` upload widgets, `api.documents.*` and `server` upload route — base for the Stage 2 document workflow.
- `Dashboard.tsx` / `DashboardDrawer.tsx` journey progress, free-benefit cards and `ConsultationBooking` read-out — the natural home for a "your stages" strip.
- `ui.tsx` (`Card`, `Button`, `EmptyState`, `LoadingState`, badges) and `VoiceAssistant.tsx`.
- `auth.tsx`, `AuthScreen.tsx`, `SignupScreen.tsx`, `counsellingAccess.ts`, `pendingSearch.ts` — identity, guest→account handover, and the existing "sign up to continue" gate pattern that a "pay to continue" gate can mirror.
- `AccountState` + `PROFILE_FIELDS` whitelist — the cheapest place to persist new stage fields **once the senior approves them**.
- Orphaned but reusable UI: the consultation request form and `CountryFitScreen` in `ChatCounsellor.tsx` / `CountryFitScreen.tsx`, the profile-fit report card (`buildProfileFitReportCard` in `valueFirst.ts`).

**Reusable API surface (already live):** `api.auth.*`, `api.account.*`, `api.profile.*`, `api.journey.*`, `api.portal.*`, `api.scholarships.*`, `api.documents.*`, `api.reports.generate/history/sendConversationPdf`, `api.applications.*`, `api.guest.*`.

---

## D. New frontend components required

Presented as proposals; names are suggestions, not decisions.

**Journey shell**
1. `StageProgressBar` / `JourneyStages` — Discover → Evaluate → Plan, with locked/paid/complete states read from an entitlement payload (D-2).
2. `StageGate` — wraps a paid region; renders the paywall when the entitlement is absent, and never renders paid content into the DOM for unentitled users.
3. `PaywallCard` + `PriceSummary` — stage name, price **from the server**, inclusions, GST line, refund link, pay button.
4. `CheckoutPanel` / `PaymentStatus` — launches the provider SDK from a server-created order; handles success / pending / failed / cancelled and idempotent retry.
5. `EntitlementBadge` — "Paid · Stage 1 · 30 Dec" style receipt strip.

**Stage 1 — Discover**
6. `DiscoverShortForm` — a deliberately shortened question subset (reuses `CounsellingAnswerPanel` + flow step objects) with an estimated time and progress.
7. `UniversityMatchReport` — wrapper around `CounsellingResults` with report header, stage branding, `Download CSV` / `Download PDF` / `Email me this report`, and a shareable report id (needs D-5).
8. `WebinarRegistrationCard` — session details, add-to-calendar, register/cancel states, "your seat" confirmation (needs D-4).

**Stage 2 — Evaluate**
9. `ProfileStrengthAssessment` — dimensioned scorecards (academics, tests, experience, documents, clarity) fed by an assessment payload (needs D-6), with strengths / gaps / next actions.
10. `ExperienceEditor` — repeatable projects / internships / work / achievements / certifications entries.
11. `DocumentChecklist` + `DocumentUploadSlot` — typed slots (CV, SOP, marksheets, test scorecards, LORs) with status chips; extends the existing upload widget.
12. `AssessmentReportView` — itemised assessment + recommendations + action plan, downloadable.
13. `GuidanceSessionRequest` — the "limited expert guidance session" request form (revives the legacy consultation form) with slot hints once D-7 lands.

**Stage 3 — Plan**
14. `CounsellorSlotPicker` — date strip + slot grid + timezone label, keyboard accessible, no double booking.
15. `BookingCheckout` — session + payment combined flow and confirmation.
16. `BookingConfirmation` — booking id, time, counsellor, calendar file, reschedule/cancel rules.
17. `AdmissionStrategySummary` — the written deliverable view with download/share.

**Cross-cutting**
18. `analytics.ts` — a thin, provider-agnostic `track(event, props)` facade (wire to nothing until D-9 approves a destination).
19. `useEntitlements()` hook + typed `Entitlement` model.
20. `ApiErrorBoundary` / `StageUnavailableNotice` — graceful behaviour when a stage API is not yet live (must keep production behaviour intact while stages ship one by one).

---

## E. Existing APIs that can support the journey

| Journey need | Existing endpoint(s) | Notes |
|---|---|---|
| Identity, guest→account | `/api/auth/register|login|me|logout|verify-email|forgot-password|reset-password`, `/api/guest/session`, `/api/guest/signup`, `/api/guest/merge` | Ready; no changes needed for stage gating. |
| Save questionnaire answers | `PUT /api/account/state`, `POST /api/journey/save`, `PUT /api/profile`, `PUT /api/preferences` | New stage fields need adding to `PROFILE_FIELDS` only after approval (server change). |
| University data / match report | `/api/portal/university-results`, `/api/portal/colleges`, `/api/portal/programme-requirements`, `/api/portal/lookups/:type`, `/api/colleges/recommendations` | Live; discovery is the source for both the free preview and the paid report. |
| Scholarship data | `/api/scholarships`, `/api/scholarships/countries`, `/api/scholarships/engine/track`, `/api/scholarships/track(ed)` | Live. |
| Report artefact + email delivery | `POST /api/reports/generate`, `POST /api/conversation/pdf`, `POST /api/email` | Email channel is proven in production (`mode: resend`); generation is CSV-only and not stored. |
| Document upload | `GET/POST /api/documents*`, `GET /api/documents/:id/file` | Works, but storage is ephemeral and untyped. |
| Progress / journey display | `GET /api/journey`, `/api/colleges/recommendations`, `/api/scholarships/status` | Feeds the dashboard strips. |
| FX / cost context | `GET /api/fx/rates`, `GET /api/country-fit/data` | Ready. |
| AI wording (optional) | `POST /api/ai/budget-advice` | Rate-limited; useful for assessment narrative, not for decisions. |

**APIs that do not exist and cannot be substituted:** anything payment, entitlement, webinar, slot/booking, assessment-persistence or notification-status related.

---

## F. Backend APIs or decisions required from the senior

Each item is a **request to the senior**, not a decision taken here. Shapes are proposals for discussion.

### F-1 Payment (blocking for all three stages)
- `POST /api/payments/orders` → body `{ stage: 'discover' | 'evaluate' | 'plan', currency: 'INR' }` → response `{ orderId, amount (server-computed), currency, providerKeyId, stage, receiptRef }`. **The client must never send an amount.**
- `POST /api/payments/verify` → `{ orderId, providerPaymentId, signature }` → `{ success, entitlement }` (idempotent).
- `POST /api/payments/webhook` → provider-signed, replay-safe, server-only.
- `GET /api/entitlements` → `{ stages: [{ stage, status, purchasedAt, expiresAt?, searchId? }] }`.
- Decision needed: provider (Razorpay is only *recommended*, never approved), GST-inclusive pricing vs add-on, invoice/receipt format, refund & failure rules, and whether Stage 3's ₹2,999 is approved at all.

### F-2 Entitlement data model (blocking)
- Server-side plan/purchase/unlock records + enforcement on every paid response; the browser must not be able to grant a stage (consistent with `MONETIZATION_MODEL.md` §3).
- Requires a **database migration and explicit approval** — explicitly out of scope for frontend work.

### F-3 Stage 1 report as a server artefact
- `POST /api/reports/match` → `{ reportId, generatedAt, url|payload }`; `GET /api/reports/:id`; `GET /api/reports/:id.pdf`.
- Decision: does the report become a stored, shareable artefact (needed for "delivered value" and Stage 2/3 continuity), or stay client-generated?

### F-4 Webinar
- `GET /api/webinars` → upcoming sessions `{ id, title, startsAt, timezone, joinUrl?, seatsLeft }`.
- `POST /api/webinars/:id/registrations` → `{ registrationId, confirmed, calendarUrl }`; `DELETE` to cancel; `GET /api/webinars/registrations/me`.
- Decisions: which platform (Zoom/Meet/other), whether registration is open to guests, capacity/recording policy, and whether the seat is bundled with the ₹9 purchase or granted independently.

### F-5 Assessment (Stage 2)
- `POST /api/assessments` → submits the extended profile payload → `{ assessmentId, scores: {...}, dimensions: [...], summary }`.
- `GET /api/assessments/:id/report` → the assessment artefact.
- Decision: is the scoring rubric deterministic on the server, an AI narrative, or a senior-provided formula? What dimensions and weights? Which scores are student-visible?

### F-6 Document types + durable storage (Stage 2)
- Extend `AcademicDocument` with `documentType` enum (`cv | sop | marksheet | test_scorecard | lor | other`), status, reviewer, notes.
- `PUT /api/documents/:id` (type/status), `GET /api/documents/:id/download-url` (signed URL).
- **Storage decision required:** Render's free disk is ephemeral, so CVs/SOPs will disappear on restart. A durable object store (S3/R2/Supabase Storage) or a paid Render disk needs approval — this is infrastructure, not frontend.
- Decision: allowed file types/sizes for CV/SOP (PDF-only?), retention period, PII policy, virus-scan requirement.

### F-7 Counsellor availability and booking (Stage 3)
- `GET /api/counsellor/slots?from&to&stage` → `[{ slotId, startsAt, endsAt, timezone, counsellorName, mode: 'video'|'phone' }]`.
- `POST /api/bookings` → `{ bookingId, status, slot, counsellor, meetingUrl?, icsUrl? }`; `POST /api/bookings/:id/cancel`; `GET /api/bookings/me`.
- Decisions: who maintains availability, timezone source, buffer/blackout rules, cancellation window, meeting platform, whether the booking is created before or after payment, and how the "limited" Stage 2 session differs from the Stage 3 session.

### F-8 Notifications
- Status/queue endpoint, e.g. `GET /api/notifications/me`, and transactional templates for: purchase receipt, webinar confirmation, assessment ready, document received/approved, session booked/rescheduled/cancelled, strategy summary published.
- Decisions: email only (Resend already live) vs SMS/WhatsApp later — each is an external service requiring approval.

### F-9 Analytics / CRM
- Decision: which system (GA4, PostHog, Segment, CRM webhook), which events, consent handling, and whether events go through the backend.
- Proposed minimal event set: `stage_viewed`, `stage_cta_clicked`, `checkout_started`, `payment_succeeded/failed`, `questionnaire_completed`, `report_downloaded`, `webinar_registered`, `document_uploaded`, `slot_selected`, `booking_confirmed`.

### F-10 Product/operating decisions (must be explicit before build)
1. **D-1** Does the three-stage playbook **replace** the ₹99/₹499 model in `MONETIZATION_MODEL.md`, or run alongside it? (I will not edit that file either way.)
2. Is the ₹2,999 Stage 3 price approved? The playbook says "proposed".
3. Is Stage 1's ₹9 a one-off for the *first* search only, and does the existing 3-free-search guest quota stay?
4. Do existing users get grandfathering (the doc proposes 90 days)?
5. Is the "short" questionnaire a fixed subset (which questions?) or a time-boxed variant?
6. What exactly does the ₹1,999 "limited expert guidance session" include (duration, channel, SLA)?
7. Does the Stage 3 session require Stage 2 completion first, or can it be bought standalone?

---

## G. Payment, webinar, document-upload and booking dependencies

| Dependency | Current state | What is needed | Owner |
|---|---|---|---|
| **Payments** | Nothing | Provider account + keys (server-only), order API, webhook endpoint with signature verification + idempotency, entitlement records, receipts, refund/cancellation policy, GST treatment. Provider choice unapproved. | Senior/backend + product |
| **Webinar** | Nothing (email channel exists) | Platform choice (Zoom/Meet/other), session schedule feed, registration API, calendar invite, reminder emails. | Senior + marketing |
| **Document upload** | Working but ephemeral (`/tmp`), 5 MB, PDF/PNG/JPEG, no types | Durable storage (object store or paid disk), type taxonomy, status workflow, per-file permission checks, retention/PII policy. | Backend + infra approval |
| **Booking/slots** | Free-text `preferredTime` in a legacy component only | Availability source, slots API, booking records, conflict handling, timezone, meeting link, calendar file, reschedule/cancel, notifications. | Senior/counsellor ops + backend |
| **Notifications** | Resend email (live), mock outbox locally | Templates for each paid-journey event; later optional SMS/WhatsApp (approval required). | Backend |
| **Analytics/CRM** | Nothing | Destination + event schema + consent. | Product |
| **Report storage** | On-demand, unpersisted | Report ids/links if reports are a paid deliverable. | Backend |
| **Render constraints** | Free plan: 15-min sleep, ephemeral disk | Payment webhooks need a reliably awake, publicly reachable endpoint — a sleeping free service risks missed webhooks. This must be decided before payments go live (may mean a paid instance or a queued retry design). | Senior/infra |

---

## H. Recommended implementation order

**Phase 0 — contracts and guardrails (no UI change)**
Freeze the API contracts from §F (at least F-1, F-2, F-4, F-6, F-7), approve prices, and agree the entitlement shape. Add the `analytics.track` facade with a no-op sink. Add typed client stubs in `src/lib/api.ts` for the agreed endpoints **returning 501 until the server exists** (behind a build-time flag so production behaviour is unchanged).

**Phase 1 — Stage 1 frontend on existing capability (mostly frontend-only)**
Short discovery question set (reusing `counsellingFlow`/`onboardingEngine` step objects and `CounsellingAnswerPanel`) → `UniversityMatchReport` wrapper around `CounsellingResults` with CSV/PDF/email actions that already work → stage-progress shell + `StageGate` rendering only after entitlements exist. This delivers visible value without touching the backend.

**Phase 2 — Stage 1 payments + webinar (needs F-1, F-2, F-4)**
Checkout panel against server-created orders, entitlement display, receipt strip, webinar registration card. Must include negative tests: price tampering, unentitled access, webhook replay.

**Phase 3 — Stage 2 data capture (needs F-5, F-6)**
Experience editor, typed document slots, English/test consolidation (data already captured), then the Profile Strength Assessment view once the rubric is defined. Document durability must land before students upload CVs/SOPs.

**Phase 4 — Stage 2 report + limited session**
Assessment report view (server artefact or client build, per F-5), guidance-session request reusing the legacy consultation form, notification emails.

**Phase 5 — Stage 3 slots, booking, payment (needs F-7)**
Slot picker → booking checkout → confirmation + calendar file → written strategy summary view.

**Phase 6 — instrument, harden, clean up**
Full funnel events, accessibility pass, responsive re-verification at 1440/1024/834/390, removal (or explicit quarantine) of the orphaned legacy screens, regression tests for entitlement bypass and locked-content leakage.

Rationale: each phase is shippable and reversible; nothing in Phases 1 and the UI halves of 2–5 requires university/scholarship datasets, and no phase requires touching Render configuration until explicitly approved.

---

## I. Risks and dependencies

1. **Pricing model conflict (high).** `MONETIZATION_MODEL.md` (₹99/₹499, one-search entitlement) and the playbook (₹9/₹1,999/₹2,999, three stages) are different commercial products. Building the wrong one wastes the entire Stage 1 phase. Needs D-1 before any code.
2. **No server-side enforcement today (high).** All paid value is currently computed and rendered in the browser; without entitlements, any "paywall" is cosmetic and trivially bypassed (`MONETIZATION_MODEL.md` §3 says browser-side hiding is not acceptable).
3. **Payment webhooks vs Render free plan (high).** A service that sleeps after 15 minutes can miss provider callbacks; the design must not depend on a webhook arriving exactly once at an awake server.
4. **Ephemeral upload storage (high).** CVs/SOPs stored in `/tmp` disappear on restart — unacceptable once students pay for document review.
5. **Questionnaire length vs a ₹9 product (medium).** The current journey is long and thorough; a cheap Stage 1 needs an explicitly shorter path, and shortening it must not break `buildCounsellingPlan`, progress maths or the 451 existing tests.
6. **Two counselling codebases (medium).** `ConversationalCounsellor` (live) vs `ChatCounsellor` and friends (orphaned). Reusing pieces from dead code risks resurrecting inconsistent copy or duplicated logic; anything reused must be re-verified against production behaviour.
7. **No counsellor/admin role or console (medium).** Stage 2 and 3 deliverables are human work; without a queue, a session cannot be fulfilled even if it is sold.
8. **Secrets and PII (medium).** Payment keys, webinar keys and any storage credentials must stay server-side; CV/SOP/phone data raises consent, retention and access-control questions.
9. **Production behaviour preservation (medium).** The live site at `https://askjuno.vercel.app` must keep working: guests, 3-free-search quota, autosave, voice assistant, scholarships and reports. Any stage work must be additive and flag-gated.
10. **No analytics today (low/medium).** Without instrumentation the funnel cannot be measured or priced; adding a third-party script requires approval and a CSP/consent decision.
11. **Specification gaps (low).** "Limited expert guidance session", webinar cadence, availability rules, refund policy and GST are undefined; guessing them would create rework.
12. **Vercel root-directory/subdir layout (low).** The app lives in a nested directory with the Vercel project's `rootDirectory` set to it; new build-time flags must be set in the right scope.

---

## J. Features implementable independently on the frontend

These need **no** backend change and no external service — they can start as soon as they are wanted (all behind flags so production is untouched):

1. Stage shell and navigation: `JourneyStages`, `StageProgressBar`, stage landing pages with locked/coming-soon states.
2. Short discovery questionnaire flow (subset selection + progress + resume) reusing existing step objects and `CounsellingAnswerPanel`.
3. University Match Report presentation: header, stage branding, print layout, plus working **CSV/PDF download** (`buildReportCSV`, `buildReportPDF`) and **email this report** (existing `/api/reports/generate`).
4. Stage 2 profile data capture beyond uploads: experience/achievements/certification editors stored in the **existing** account state (`onboardingAnswers`/`academicDetails` are already whitelisted) — as long as no new server field is invented without approval; fallback is UI-only until F-5.
5. Document checklist + typed slots UI, driving the existing upload endpoint (types held in client state) while durability is pending; graceful copy that files are temporary until F-6 lands.
6. Slot picker and booking UI against a **mock adapter** (pure presentation, no invented endpoint calls), so the interface can be reviewed before the API exists.
7. Assessment presentation layer: dimension cards, strengths/gaps layout, radar/bar visuals — fed by a local rubric that is clearly marked provisional until F-5 approves the real one.
8. Entitlement-aware UI scaffold: `useEntitlements()` returning "unknown/absent" today, with `StageGate` rendering the paywall only when the API exists.
9. `analytics.track()` facade with a no-op sink and a typed event catalogue.
10. Dead-code quarantine: move the unreachable legacy screens behind an explicit `legacy/` boundary (presentation-only refactor) to stop accidental reuse.
11. Accessibility and responsive hardening of the new stage screens (reuse the established 1440/1024/834/390 checks).

**Explicitly not frontend-only:** payments, entitlements, persisted reports, webinar registration, assessment scoring authority, document durability/types, slots, bookings, notifications, analytics destination.

---

## Appendix — verified inventory (spot-check list)

- Routes: 65 Express handlers in `server/index.js` (health, auth, account, profile, journey, portal, fx, country-fit, ai, colleges, scholarships, applications, documents, email/reports, guest).
- Prisma models: `User`, `AccountState`, `StudentProfile`, `AdmissionPreferences`, `AcademicDocument`, `SavedCollege`, `CollegeRecommendation`, `Scholarship`, `StudentScholarship`, `AdmissionProgress`, `Application`, `GuestSession`, `GuestSearchUsage`, `AuthToken` — **no plan, purchase, entitlement, payment, webinar, slot or booking models.**
- Client API surface: `src/lib/api.ts` namespaces `auth`, `account`, `profile`, `journey`, `colleges`, `countryFit`, `fx`, `portal`, `scholarships`, `applications`, `documents`, `guest`, `reports`.
- Live-ish pages wired in `App.tsx`: dashboard, counsellor, profile, colleges, compare, scholarships, applications, documents, settings (+ landing, guest counselling, signup, auth).
- Payments audit: `grep -i` for razorpay/stripe/paypal/payu/cashfree/phonepe across `src/` + `server/` → **zero code hits** (only `MONETIZATION_MODEL.md`).
- Analytics audit: gtag/posthog/mixpanel/segment/sentry → **zero hits**.
- Calendar/booking audit: calendly/cal.com/zoom/slot/booking → only the legacy `ConsultationBooking` type and its read-only display.
- Supabase audit: **not used by Ask Juno**; one comment about the third-party Scholarship Engine's own Supabase login.
- Ground truth for "works today": `npm test` 451/451, `tsc -b` clean, lint 0 errors, production build OK, and the live site serves `index-Byg7WCWL.js` / `index-BEMv-7Ps.css` from `dpl_99h92yfhNBxFCNYMLLXUpA2UZGg6`.
