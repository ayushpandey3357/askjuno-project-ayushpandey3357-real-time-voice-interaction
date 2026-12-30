# JUNO Three-Stage Journey — Complete Frontend UI

**Scope:** DISCOVER → EVALUATE → PLAN as one continuous product experience.
**Nature:** frontend only. No server changes, no Prisma changes, no endpoints, no payment or
entitlement logic, no webinar / CRM / booking / notification integrations, no external services,
no invented university or scholarship data, no Render configuration changes, no change to
`MONETIZATION_MODEL.md`.
**Branch:** `arena/b84eccce-askjuno-project-ayushpandey335` (working tree only — nothing committed,
pushed or deployed).

---

## 1. Screens and components implemented

### Journey shell

| Component | What it does |
| --- | --- |
| `JourneyNav` | Persistent "where am I" strip: **Journey overview · Discover → Evaluate → Plan**, each step showing its state (`Completed / In progress / Available / Locked`), `aria-current="step"` on the active stage, keyboard operable, scrolls the active stage into view on phones. Locked stages remain openable so a student can read what a stage includes. |
| `JourneyDashboard` | The overview: a "next step" hero, three stage cards (price, tagline, deliverables, progress, CTA), a "what each stage needs from you" panel, a proposed-price table and an explicit **"No payment is connected"** notice. Also exports `LockedStageNote`. |

### Stage 1 — DISCOVER (polished, not rebuilt)

| Piece | What it does |
| --- | --- |
| `StageOneReportIntro` | Existing indicative-report framing (live provider records, gaps left visible). |
| `StageOneOffer` *(new)* | The **₹9** Stage 1 offer: what the unlocked report contains, `PriceTag`, "Payment not connected" badge, and a clear **Unlock report — ₹9** CTA that opens an honest pending-integration dialog. Copy states plainly that the preview is already complete in this build and that in the released flow ₹9 releases the full report and the webinar seat. |
| `StageOneWebinar` *(new)* | Complimentary Country Guidance Webinar: what it is, "No cost" badge, **Reserve a webinar seat** CTA → pending dialog ("No seat is reserved and no email is sent"). |
| `StageOneNextSteps` *(rewritten)* | Now hands off to Stage 2 · Evaluate with its real ₹1,999 proposal and an **Open Stage 2** button (previously a "not built yet" placeholder). Falls back to "Not available in this build" and no price when the journey flag is off. |
| Existing counselling flow | Untouched: same questions, same answers, same results surface (`CounsellingResults`), same profile summary, same save/compare behaviour. |

### Stage 2 — EVALUATE

| Component | What it does |
| --- | --- |
| `StageTwoEvaluate` | Screen composition: header (₹1,999, state), "what this stage is", deliverables/coverage, price card with duration and a **How purchase will work** pending dialog, progress card, questionnaire, document checklist, assessment preview, 10-section report, and a Stage 3 hand-off. |
| `AssessmentQuestionnaire` | Sectioned questions (Test readiness · Experience & projects · Application readiness · Confidence). Conditional fields, profile prefill badge, inline errors with `role="alert"`, scroll-to-first-missing, progress measured against **required** answers only. |
| `AssessmentViews` | `AssessmentPreview` — only the facts the student supplied, plus a "missing information" card. `AssessmentReport` — 10 numbered sections where every reviewer output is labelled **Awaiting expert review** (sections 6–10 have no facts at all). No score, ranking or recommendation is generated anywhere. |
| `DocumentChecklist` | Six documents with `Required / Optional / Uploaded / Pending / Not available / Not checked` states. `uploaded` only when the real document library returns a matching record; a device-local pick shows as **"selected on this device — not uploaded"**. Upload interaction is UI-only and says so. |

### Stage 3 — PLAN

| Component | What it does |
| --- | --- |
| `StageThreePlan` | Header (₹2,999, state), what the session is / what the expert finalises, session + price card, preferences card, booking preferences (focus areas, who joins, free-text brief), demonstration slot picker, **Review request summary** pending dialog, and the Admission Strategy Summary layout. |
| Strategy summary layout | Seven labelled sections — priority universities, application timeline, funding & scholarship actions, required documents, action items, responsible person, target dates — each carrying an **Awaiting counsellor-generated content** placeholder and a footer stating no document has been created, stored or delivered. |

### Shared journey primitives (`primitives.tsx`)

`SectionCard`, `PageHeader`, `PriceTag`, `ProposedPriceNote`, `StatePill`, `ProgressBar` (with a
neutral tone so a saved draft in a locked stage never looks "done"), `TickList`, `InlineNote`,
`ChoiceGroup` (radio/checkbox chips, optional, two-column), `TextField`, `LocalFilePicker`,
`StateIcon`, `PendingActionDialog` (Esc / overlay close, focus on close button).

### Journey model (`src/lib/threeStageJourney.ts`)

Stage definitions and proposed prices, the Stage 2 field model with pathway conditionals and
profile prefill, checklist requirement rules and state resolution, device-local drafts, progress and
stage status, and demonstration slots. Pure data + functions, no network, no persistence beyond
`localStorage`.

---

## 2. Files changed

**New**

```
src/lib/threeStageJourney.ts                 950   journey model (stages, prices, fields, drafts, slots)
src/components/journey/primitives.tsx        553   shared journey UI blocks + pending dialog
src/components/journey/StageTwoEvaluate.tsx  248   Stage 2 screen
src/components/journey/AssessmentQuestionnaire.tsx 205  Stage 2 questions
src/components/journey/AssessmentViews.tsx   355   assessment preview + 10-section report
src/components/journey/DocumentChecklist.tsx 215   document checklist (UI-only upload)
src/components/journey/JourneyDashboard.tsx  312   journey overview dashboard
src/components/journey/JourneyNav.tsx        123   stage indicator / switcher
src/components/journey/StageThreePlan.tsx    416   Stage 3 screen
tests/three-stage-journey.test.ts            379   14 model tests
tests/journey-screens.test.ts                323   9 rendered-screen tests
```

**Modified**

```
src/components/ConversationalCounsellor.tsx   journey shell, tab state, drafts, document library read,
                                              pending dialog, Stage 1 offer/webinar/hand-off
src/components/StageOneReport.tsx (rewritten) ₹9 offer, webinar, Stage 2 hand-off (was a placeholder)
src/lib/journeyVariant.ts                     added VITE_THREE_STAGE_JOURNEY gate alongside Stage 1's
tests/counselling-components.test.ts           Stage 1 test updated to the new offer/hand-off copy
```

From the earlier Stage 1 work (already in this working tree, unchanged here):
`src/lib/stageOneFlow.ts`, `src/components/StageOneReport.tsx`, `src/lib/counsellingFlow.ts`,
`src/components/CounsellingAnswerPanel.tsx`, `tests/stage-one-flow.test.ts`.

---

## 3. Features completed

- **One continuous journey** — the nav strip appears above Discover, Evaluate, Plan and the overview,
  so the student always sees the current stage, what is complete, what comes next and its price.
- **Journey dashboard** — stage cards with states, deliverables, progress, prices, next-step hero,
  "what each stage needs from you", one proposed-price table, explicit no-payment notice.
- **Stage 1** — existing questionnaire/results preserved; added the ₹9 offer presentation, the
  complimentary webinar, and a working hand-off into Stage 2.
- **Stage 2** — full questionnaire with conditionals and reuse of existing profile answers, the
  document checklist, the assessment preview and the 10-section report layout.
- **Stage 3** — intro, booking preferences, demonstration slot picker, request-summary dialog and the
  written Admission Strategy Summary layout.
- **Navigation** — stage switching from the strip, dashboard cards, Stage 1 → Stage 2, Stage 2 → Stage 3,
  and back-links from locked states.
- **Drafts** — Stage 2 and Stage 3 answers persist to `juno:stage-two-draft` / `juno:stage-three-draft`
  only; `StudentProfile` is never written by Stage 2/3.
- **Accessibility** — labelled fieldsets and legends, `aria-current`, `role="progressbar"` with
  `aria-valuetext`, `role="alert"` errors, keyboard-operable chips/radios, focus-visible rings,
  `role="dialog"` with `aria-modal` and Esc close.
- **Responsive** — verified at 1440×1000 and 390×844 with no horizontal overflow on any stage.

---

## 4. UI-only placeholder states (deliberately not connected)

| Where | Label shown |
| --- | --- |
| ₹9 unlock CTA | "Payment is not connected" → dialog: nothing charged, nothing unlocked, no entitlement |
| Stage 2 price card | "How purchase will work" → dialog: no card charged, no entitlement, no order flow |
| Webinar CTA | "Webinar registration is not connected" → no seat reserved, no email sent |
| Document upload | "Uploads are not connected in this build" → file name recorded on this device only |
| Document library | "Could not check" / "Document library not checked" (guest or API unavailable) |
| Assessment report | Ten sections, each "Awaiting expert review"; nothing scored or generated |
| Stage 3 price card | "No booking, hold or payment happens in this build" |
| Slot picker | "These times are examples" — demonstration slots only, never real availability |
| Request session | "Booking and payment are not connected" → no session requested, held or confirmed |
| Strategy summary | Seven "Awaiting counsellor-generated content" blocks + "No strategy document has been created, stored or delivered" |
| Prices everywhere | "Proposed" badges + "Proposed price — not approved and not charged. No payment gateway is connected" |

Stage status wording is order-of-work, never entitlement: `journeyStatuses` locks a stage only because
the previous stage is unfinished.

---

## 5. Test results

| Check | Command | Result |
| --- | --- | --- |
| Unit + component tests | `npm test` | **487 / 487 pass** (464 before this phase + 14 model + 9 screen tests) |
| TypeScript | `npx tsc -b` | clean, no errors |
| Lint | `npx oxlint` | **0 errors**, 72 warnings (71 pre-existing + 1 `set-state-in-effect` of the same class as the 31 already in the codebase) |
| Production build | `npm run build` | ✓ built in 587 ms |
| Browser walk — desktop 1440×1000 | Playwright (`/tmp/browser/three-stage-verify.mjs`) | passes |
| Browser walk — mobile 390×844 | same script | passes, no horizontal overflow |
| Feature-flag parity | `VITE_THREE_STAGE_JOURNEY=off` build (`/tmp/browser/three-stage-flagoff.mjs`) | passes |

### What the browser walk asserts

Fresh guest → journey nav shows Discover *in progress*, Evaluate/Plan *locked*; locked previews show
₹1,999 and ₹2,999 with "Finish Stage 1/2 first" guidance. Completing Stage 1 renders the report intro,
the ₹9 offer, the webinar card and the Stage 2 hand-off, and the unlock/webinar dialogs open and close
without a charge claim. Stage 2 opens via the real CTA, the questionnaire accepts answers and reveals
conditional fields, the checklist shows honest states, the report shows 10 sections awaiting review,
the purchase dialog states the position; Stage 3 accepts preferences and a demonstration slot and the
request dialog says no session was confirmed; the overview shows all three prices and routing works.
Both `juno:stage-two-draft` and `juno:stage-three-draft` persist while nothing payment-related is
stored. Zero runtime page errors on desktop and mobile.

### False-claim audit

Every screenshot is text-audited for affirmative claims (`payment successful`, `already paid`,
`booking confirmed`, `session is confirmed`, `slot is held`, `uploaded successfully`,
`report has been generated`, `your score is`) after removing negated sentences — all clean on
Stage 1, Stage 2 (locked and unlocked), Stage 3 (locked and unlocked), the overview and both dialogs.

---

## 6. Remaining UI limitations

1. **No real payment.** The ₹9 / ₹1,999 / ₹2,999 figures are presentation only; every CTA explains
   this. Nothing can be bought, unlocked or refunded.
2. **No entitlement model.** Stage access is derived from completing previous stages in this browser
   session, not from a purchase, and it is not enforced anywhere server-side.
3. **No real uploads from Stage 2.** The file picker records name and size in `localStorage`; the real
   upload path (`src/components/Documents.tsx` → `api.documents.upload`) is untouched and is the only
   source of an `uploaded` state.
4. **No expert review, scoring or generation.** The Stage 2 report and the Stage 3 strategy summary are
   layouts with labelled placeholders; no content is produced, stored or delivered.
5. **No counsellor calendar.** Slot times are generated demonstration times (weekdays, 10:00 / 15:00 /
   18:30 IST) and never read a real calendar or hold a slot.
6. **No webinar, CRM or notification integration.** Registration buttons open explanatory dialogs only.
7. **Stage 2/3 answers are device-local.** Clearing browser storage loses them; they are not attached to
   the account profile and are not visible to any counsellor.
8. **Progress is self-reported.** Stage 2 progress counts required questions answered, not quality, and
   the "confidence" question is the student's own read — it changes nothing.
9. **Prefill depends on what Stage 1 collected.** A student entering at Stage 2 with an empty profile sees
   more blank fields and a prefill note explaining why.
10. **Guest vs account document states differ by design** — guests always see "Document library not
    checked"; only a signed-in, successfully-read library can produce `Uploaded`.
11. **Placement is feature-flagged.** With `VITE_THREE_STAGE_JOURNEY=off` the journey UI disappears and
    counselling behaves exactly as before (verified). Default is on.
12. **No automated visual regression.** Responsive and dialog behaviour were verified with Playwright
    screenshots, not a snapshot suite.

---

### Reproducing the verification

```bash
npm test                      # 487 tests
npx tsc -b                    # type check
npx oxlint                    # lint
npm run build                 # production build

# browser walk (Playwright harness outside the repo)
cd /tmp/browser
node three-stage-verify.mjs   # 1440×1000 + 390×844 walkthrough, claim audit
node three-stage-flagoff.mjs  # flag-off parity against the preview on :5176
```
