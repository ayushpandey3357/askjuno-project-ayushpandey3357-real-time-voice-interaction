# Stage 1 — Discover (frontend implementation notes)

Phase 1 of the three-stage journey, built against `JUNO_THREE_STAGE_GAP_ANALYSIS.md`.
Frontend only: no `server/`, Prisma, deployment or payment changes.

## What Stage 1 is

A short discovery conversation (11 core questions, 10–12 depending on the pathway)
that ends in an **indicative** university/scholarship match report built from the
existing live provider data. It is the same counselling machinery as today — a
shorter plan, not a second counselling system.

## Files

| File | Purpose |
| --- | --- |
| `src/lib/stageOneFlow.ts` | Composes the discovery plan from the existing step factories, the Stage 1 academic allow-list, the "Other" level option, the "result awaited" marks handling and the Stage 1 wording for budget/assistance. |
| `src/lib/journeyVariant.ts` | Build-time flag (`VITE_STAGE_ONE_JOURNEY`) plus the stored journey preference. |
| `src/components/StageOneReport.tsx` | Frames the existing results surface: what the indicative report is (and is not), and an honest Stage 2 preview with the payment position. |
| `src/lib/counsellingFlow.ts` | Additive only: `counsellingStepFactories` export, optional `plan` argument on `getCounsellingProgress`/`counsellingSummary`, optional plan builder on `applyCounsellingEdit`, `skipLabel` on `CounsellingStep`, `CounsellingPlanBuilder` type. |
| `src/components/ConversationalCounsellor.tsx` | Journey state + switch, plan-aware plan/progress/summary/next-step resolution, Stage 1 results framing. |
| `src/components/CounsellingAnswerPanel.tsx` | Uses `step.skipLabel` when a step provides one. |
| `tests/stage-one-flow.test.ts` | 11 tests pinning the Stage 1 plan, the exclusions, pending results, journey switching and the unchanged full plan. |
| `tests/counselling-components.test.ts` | +2 tests: a signed-in account opens Stage 1 with the switch, and a completed Stage 1 plan renders the report framing with no paid/unlocked claim. |

## Flag and switch

* `VITE_STAGE_ONE_JOURNEY` unset → Stage 1 is the default journey and the header
  switch ("Stage 1 · Discovery" / "Full plan") is available.
* `VITE_STAGE_ONE_JOURNEY=off` (also `false`, `0`, `no`, `disabled`) → the switch is
  removed and the app behaves exactly as before this change.
* The switch choice is stored under `juno:counselling-journey`; it is a preference,
  not an entitlement, and it is per browser.

## Question set

| # | Playbook item | Step |
| --- | --- | --- |
| 1 | Student name | `flow:student-name` (plus parent name/relationship for the parent view) |
| 2 | Destination: Abroad / India / Both | `flow:destination` |
| 3 | Programme level (incl. **Other / not sure yet**) | `flow:level` |
| 4 | Course or field of study | `flow:course` |
| 5 | Preferred countries (incl. **Open to suggestions**) | `flow:countries` — abroad pathways only |
| 6 | Current qualification | `flow:onboarding:currentQualification` / `highestQualification` / `currentQualificationOther` / `bachelorDegree` / `masterDegree` |
| 7 | Subject/field studied | `class12Subjects`, `bachelorField`, `masterField`, `diplomaSpecialisation`, `relevantSubjects` |
| 8 | Board/university + marks or CGPA (**result awaited** allowed) | `class12Board`, `qualificationBoardInstitution`, `diplomaInstitution`, `bachelorUniversity`/`masterUniversity`, and the marks questions |
| 9 | Intended intake | `flow:intake` |
| 10 | Approximate total budget (**Not sure** allowed) | `flow:total-budget` |
| 11 | Financial assistance requirement | `flow:scholarship` |

Conditional behaviour comes from the existing onboarding engine
(`getActiveQuestions`): UG asks the Class 12 questions, PG asks Bachelor's details,
Diploma/Other ask the qualification/subjects block, PhD asks the Master's block.
Nothing forces a country and no field is pre-filled with a guess.

**Excluded on purpose:** work experience, English/entrance tests, accommodation,
priorities, the per-year tuition estimate, the degree-name and specialisation
questions, and any document upload. Those answers stay in the full plan and are
simply unset on a Stage 1 profile.

## Report framing

* Reuses `CounsellingResults` unchanged: live MeetUniversity records, live
  Scholarship Engine awards, the permanent seven-section summary panel, "unavailable"
  instead of estimates for unpublished fields, and the existing provenance note.
* Two Stage 1 cards are added around it: report confidence labels ("indicative",
  "not an admission guarantee", gaps shown as gaps) and a Stage 2 preview.
* No university or scholarship record is created, cached or hardcoded here.

## Payment boundary

No gateway, no payment endpoint, no simulated payment, no entitlement check, no
price. The Stage 2 card states that Stage 2 is not built and that no payment gateway
is connected; later stages will need backend-verified access and an approved price.

## Verification (this branch)

* `npm test` — 464 tests pass (451 existing + 13 new).
* `npx tsc -b` — clean.
* `npx oxlint` — 0 errors, 71 warnings (unchanged baseline).
* `npm run build` — succeeds.
* Browser pass (Playwright, branch harness on `:5173`): Stage 1 default, 12/12
  completion, "Result awaited" accepted and never shown as a generic skip, report +
  Stage 2 cards rendered, journey switch keeps every answer in both directions
  (13 of 23 in the full plan), Enter/Space keyboard activation, mobile 390 px with no
  horizontal overflow, zero page errors.
* Flag-off build (`VITE_STAGE_ONE_JOURNEY=off`): no switch, no Stage 1 copy, full plan
  asks `flow:degree` as before.

## Limitations / pending backend work

1. **No entitlement or report artefact storage.** Nothing is claimed as paid, stored
   or unlocked; there is no server-side report record or download service.
2. **No downloadable Stage 1 report.** `src/lib/report.ts` (CSV/PDF) needs the loaded
   recommendation records, which live inside `CounsellingResults`; a Stage 1 export
   would need those records lifted out or a backend PDF service.
3. **Stage 2/3 have no backend.** No application, document, counsellor-slot or
   payment APIs exist, so the Stage 2 CTA is deliberately disabled.
4. **Price is not in the frontend.** No price, offer or tax logic was added; the
   operating model still needs approval and server-side price authority.
5. **"Other" level** maps onto the engine's existing `Other` → generic track. It is
   not a new level, and it is offered only in the Stage 1 journey.
6. **PG students are asked for Bachelor's field but no university** — the academic
   engine has no Bachelor's-university question on the Master's track, and inventing
   one is out of scope. Documented rather than faked.
7. **Guest search quota** (3 free searches) is unchanged; Stage 1 does not adjust or
   bypass it.
8. Fixture data from the branch harness was used only for UI verification in this
   sandbox; no fixture record was added to the repository.
