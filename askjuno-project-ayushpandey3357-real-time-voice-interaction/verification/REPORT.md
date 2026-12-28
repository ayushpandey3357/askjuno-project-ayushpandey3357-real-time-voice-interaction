# Global discovery — end-to-end verification

**Date:** 2026-12-28  
**Branch:** `arena/b84eccce-askjuno-project-ayushpandey335`  
**Base implementation:** `331bc7e`  
**Verification fixes:** `1edfcd3` (`fix: surface provider discovery page failures and page-cap details`)

## Verdict first

| Question | Result |
|---|---|
| Does the branch UI complete the counselling journey and render three disjoint university sections? | **Yes — verified end-to-end in Chromium** against the real branch frontend and the real `server/portal.js` loader. |
| Does it follow multiple pages and aggregate/deduplicate records? | **Yes — 3 client pages, 50 + 50 + 12 records, 112 unique universities, 8 countries.** |
| Do the three sections overlap? | **No — 8 + 34 + 70 = 112 cards, 112 unique names, 0 duplicates.** |
| Are scholarships paginated/ranked/matched? | **Verified with a 12-award fixture catalogue:** 12 returned, 11 matched, 6 previewed, all first six in preferred countries; eligibility reasons and partial-catalogue notice shown. |
| Loading / retry / empty / partial / truncation states? | **All exercised and screenshotted.** Two real UI defects were found and fixed during this verification. |
| Was MeetUniversity itself tested live **on this branch**? | **No.** No provider credentials or database exist in this workspace, the sandbox blocks browser/app HTTPS egress, and the deployed site is built from `main`, not this branch. Every branch E2E screenshot below is **fixture-provider backed**, and is labelled that way. |

> **Important distinction:** section 1 contains direct, live production API responses. Sections 2–8 contain a browser E2E run of the branch code against a **local fixture MeetUniversity provider** and a **fixture scholarship catalogue**. Fixture results are not presented as proof of live provider behaviour.

---

## 1. Verified live: deployed production API (not this branch)

The deployed site `https://askjuno.vercel.app` is currently built from `main`, not from this branch. Its API was queried directly at **2026-12-28T15:34Z** (unauthenticated GET, no credentials involved).

| Live query | `total` universities | `dataset.upstreamTotal` courses | `dataset.fetchedCourses` | `dataset.maxPages` | `dataset.complete` |
|---|---:|---:|---:|---:|---|
| `destination=Abroad&level=Master's&course=Computer Science&page=1&pageSize=1` | **298** | **9,245** | **1,000** | 5 | **false** |
| `destination=Abroad&level=MBA&course=Management&page=1&pageSize=1` | **36** | **13,608** | **1,000** | 5 | **false** |
| `destination=Abroad&level=Master's&course=Computer Science&scope=global&page=1...` | **298** | **9,245** | **1,000** | 5 | **false** |

- `source` was `MeetUniversity`, `enabled:true`, `available:true`, `updatedAt` `2026-12-28T15:34:22Z` / `15:34:30Z`.
- The `scope=global` response is byte-for-byte equivalent in counts to the normal response and its `dataset` has no `globalDiscovery` flag. That confirms the deployed build **predates this branch** and cannot demonstrate the branch's 10-page global loader.
- Production is demonstrably truncating: MeetUniversity reports 9,245 matching course rows, but the deployed 5 × 200 page cap loads 1,000. This is live evidence that the provider catalogue exceeds the proxy cap.
- Live country lookup returned **57 rows**, of which **54 are distinct real countries** after excluding `Deadline Passed`, `Search and Selection (Non-Tie-up)` and the duplicate `Netherland`. **16** real countries list at least 24 universities (US 617, UK 353, Canada 178, France 131, Australia 129, Germany 81, UAE 62, NZ 61, Ireland 44, Spain 42, Malaysia 41, India 35, Switzerland 30, Italy 26, Malta 26, Singapore 24).
- Full snapshot: [`live-production-api.json`](live-production-api.json).
- Live `/api/scholarships?destination=Abroad` reported `providerConfigured:true`, `providerAvailable:true`, `degraded:false` and returned a large unpaginated catalogue (13 response chunks); it does not publish a total count, so no exact live scholarship count is claimed.

**What this live evidence does and does not prove:** it proves the live provider is reachable, returns far more courses than the deployed proxy reads, and that production truncation is real. It does **not** prove this branch's 10-page discovery, three-section UI, or scholarship ranking.

> The production API was intermittent during this session: nine consecutive requests failed with `Failed to fetch page`, then it recovered and returned the responses above. The homepage remained reachable throughout.

---

## 2. Branch E2E setup (fixture provider — clearly labelled)

Because the workspace has no `.env`, no `MEETUNIVERSITY_*` credentials and no database, the branch was exercised as follows:

- **Frontend:** the branch's Vite app (`src/`, port 5173), Chromium via `puppeteer-core`.
- **Backend logic under test:** the real branch module `server/portal.js`, imported by a small local harness and pointed at an HTTP fixture provider. This exercises the real global-scope code: bounded concurrent upstream paging, `dataset` metadata, completeness flags, deduplication, country/level/course filtering and caching.
- **Provider fixture:** 126 universities (14 each in 9 countries), 630 courses, advertises 900 course rows to simulate a provider cap. **Fixture data, not live.**
- **Scholarships:** 12 fixture awards across Canada, Germany, UK, US, Australia, India and country-neutral providers. **Fixture data, not live.**
- **Database/account endpoints:** fixture 401 responses. The journey is guest-only and persists to `localStorage`.

No production configuration was changed and no credential was printed.

---

## 3. Complete counselling journey

The guest journey was completed through **25 questions**: name → abroad → Canada/Germany/UK → Master's → Computer Science → skip specialisation → B.Tech → Computer Science → Delhi Technological University → completed 2024 → 75% → GRE not required → skip subjects → internship → skip details → no work experience → ₹30,00,000 annual tuition → skip total budget → skip accommodation → IELTS 7.5 → next academic year → scholarships needed → affordability + employment priorities.

Screenshots:

| State | Screenshot |
|---|---|
| Landing | [`screenshots/01-landing.png`](screenshots/01-landing.png) |
| Counselling start | [`screenshots/02-counselling-start.png`](screenshots/02-counselling-start.png) |
| Country multi-select | [`screenshots/03-countries.png`](screenshots/03-countries.png) |
| Budget question | [`screenshots/04-budget.png`](screenshots/04-budget.png) |
| Full results page | [`screenshots/05-results-overview.png`](screenshots/05-results-overview.png) |

After completion the page rendered:

> **Live MeetUniversity records for Master's · Computer Science · 112 unique across 8 countries**

---

## 4. Multi-page global discovery and actual counts

Browser network capture (`verification/captures/api-calls.json`) shows three client requests, each with `scope=global` and `pageSize=50`:

| Client page | Items returned | `total` | `totalPages` |
|---|---:|---:|---:|
| 1 | 50 | 112 | 3 |
| 2 | 50 | 112 | 3 |
| 3 | 12 | 112 | 3 |
| **Combined** | **150 raw → 112 unique** | **112** | **3** |

Server `dataset` returned with every page:

```json
{
  "source": "MeetUniversity",
  "complete": false,
  "upstreamTotal": 900,
  "fetchedCourses": 630,
  "maxPages": 10,
  "pageLimit": 200,
  "globalDiscovery": true,
  "partial": false,
  "pageErrors": [],
  "requestedPages": 5
}
```

- **112 unique universities** after deduplication.
- **8 countries:** Canada, Germany, United Kingdom, United States, Australia, Ireland, New Zealand, Singapore.
- **3 UI pages fetched** by the client; **5 upstream page requests** by `server/portal.js`.
- **630 course rows fetched** against a fixture-reported 900, so `complete:false` and the truncation notice are active.

The browser capture is in [`captures/api-calls.json`](captures/api-calls.json); the final rendered text is in [`captures/results-page.txt`](captures/results-page.txt).

---

## 5. Three sections and overlap check

DOM metrics are in [`captures/dom-section-metrics.json`](captures/dom-section-metrics.json).

| Section | Cards after “Show all” |
|---|---:|
| Best Matches Worldwide | **8** |
| Universities in Your Preferred Countries | **34** |
| More Global Options | **70** |
| **Total** | **112** |
| **Unique names** | **112** |
| **Duplicates** | **0** |

The page also reported: *“Loaded 112 unique live records · 3 pages fetched.”*

Preferred-country matches were Canada, Germany and United Kingdom. Section screenshots:

| Section | Screenshot |
|---|---|
| Best Matches / top of university section | [`screenshots/10-truncation-and-best.png`](screenshots/10-truncation-and-best.png) |
| Preferred countries (34 matches) | [`screenshots/11-preferred-countries.png`](screenshots/11-preferred-countries.png) |
| More Global Options (70 options) | [`screenshots/12-more-global.png`](screenshots/12-more-global.png) |

No university name appeared in more than one section; names are also unique within the fixture dataset.

---

## 6. Scholarships: pagination metadata, eligibility and preferred-country ranking

The fixture catalogue returned **12 awards**; **11 matched** the abroad/Master's/Computer Science profile and open deadlines; **6 were previewed** with “Show all 11”.

- Partial-catalogue metadata was displayed: *“8 of 240 pages were read (page limit 20). Some awards may be missing…”* — the real branch `scholarshipService` formatting, driven by fixture `dataset`.
- Eligibility evidence was rendered per card, e.g. “Eligibility mentions Master's level applicants”, “Eligibility mentions Computer Science or a related field”, “Your 75% academic score meets the 60% minimum”.
- Ranking put **preferred-country awards first**: Berlin AI Talent (Germany), Chevening (UK), Maple Global Merit (Canada), Northbridge (UK), Northern Futures (Canada), Rheinland Data Science (Germany) — all “Strong fit”, all preferred.
- Country-neutral awards and India-only awards ranked below / were excluded appropriately.

Screenshot: [`screenshots/13-scholarships.png`](screenshots/13-scholarships.png) and the full-section view [`screenshots/09-scholarships.png`](screenshots/09-scholarships.png).

**This is fixture scholarship data.** The live production endpoint was separately confirmed available (section 1), but its awards were not rendered in the branch UI.

---

## 7. Loading, error, retry, partial, empty and truncation states

| State | What was exercised | Screenshot |
|---|---|---|
| Loading | University requests delayed 6s; four-card skeleton visible while scholarships already loaded. | [`screenshots/14-loading-skeleton.png`](screenshots/14-loading-skeleton.png) |
| Provider error | Provider forced down; UI showed “MeetUniversity is unavailable right now. Retry to load live university results.” + Retry. | [`screenshots/15-error-state.png`](screenshots/15-error-state.png) |
| Retry recovery | Provider restored; Retry reloaded and rendered the 112-university catalogue. | [`screenshots/16-retry-recovered.png`](screenshots/16-retry-recovered.png) |
| Partial result | Upstream page 3 forced to fail; API returned `fetchedCourses:430`, `partial:true`, `pageErrors:[{page:3}]`; UI showed the partial-result banner, the failed page number, and 72 unique universities across 6 countries. | [`screenshots/17-partial-results.png`](screenshots/17-partial-results.png) |
| Empty result | Provider returned zero rows; UI showed “No universities matched this profile yet” while scholarship recommendations remained usable. | [`screenshots/18-empty-state.png`](screenshots/18-empty-state.png) |
| Truncation / page cap | UI now states the upstream total, fetched count, page requests and configured cap. | [`screenshots/19-truncation-notice.png`](screenshots/19-truncation-notice.png) |

Partial-state capture: [`captures/partial-api-responses.json`](captures/partial-api-responses.json). Empty-state capture: [`captures/empty-api-responses.json`](captures/empty-api-responses.json).

The truncation notice now reads (fixture numbers):

> **MeetUniversity reported 900 course records, but 630 were fetched across 5 page requests (configured cap 10 pages × 200 courses). The provider catalogue is not complete for this query; counts and rankings cover only the loaded records. The proxy reported 112 matching universities; 112 unique records loaded.**

With the same component and live production numbers, it would state: **9,245 reported, 1,000 fetched across 5 page requests (5-page cap reached)**.

---

## 8. Defects found by E2E and fixed

1. **Provider page failures were discarded.** `loadUniversityDiscovery` replaced the server's `dataset.pageErrors` with the client's (usually empty) list, so a failed upstream page appeared only as a generic “catalogue not complete” note and the partial-result banner never appeared.
   - Fixed in `src/lib/universityDiscovery.ts` by merging server and client page errors, and treating server `partial:true` as partial.
2. **Duplicated partial-result sentence.** The banner already prepended “Some university pages could not be loaded.” while the loader error already contained the same sentence.
   - Fixed in `src/components/CounsellingResults.tsx`.
3. **Truncation notice hid the actual limit.** It said only “not complete”, without the provider total, fetched count or page cap.
   - Fixed: the note now shows upstream total, fetched courses, page requests and whether the configured cap was reached.

A regression test was added in `tests/university-discovery.test.ts` (“preserves provider-reported page failures alongside client page failures”).

### Gates after the fixes

- `npm test` — **354 / 354 passing**
- `npx tsc -b` — **clean**
- `npm run lint` — **0 errors, 71 pre-existing warnings**
- `npm run build` — **successful** (598.69 kB bundle, standard >500 kB warning)

---

## 9. What remains unverified, and why

1. **Live MeetUniversity discovery on this branch is not verified.** The branch is not deployed, and this sandbox has no provider credentials. The branch's paging/dedupe/section logic was verified with a fixture provider; the live provider's actual page contents were only sampled through the deployed `main` API.
2. **No live screenshot of the app could be captured.** The sandbox blocks outbound browser traffic to `askjuno.vercel.app`; only the `fetch_page` tool reaches it. All screenshots are of the local app.
3. **Live scholarship pagination/ranking was not rendered.** The live endpoint is available, but the UI run used a fixture catalogue. Scholarship paging is also covered by unit tests, not by this live run.
4. **Production runs a 5-page cap; the branch defaults to 10.** Production counts therefore prove truncation exists, but cannot prove this branch's deeper discovery.
5. **The fixture provider deliberately advertises 900 rows while serving 630.** That is a controlled simulation of a provider cap, not an observed live ratio. The observed live ratio is 9,245 reported vs 1,000 fetched.
6. **The live country list contains junk / duplicate rows** (`Deadline Passed`, `Search and Selection (Non-Tie-up)`, `Netherland`). The branch filters the two junk values; the fixture did not include them.
7. **`/api/scholarships` on production has no total-count metadata.** Exact live award counts cannot be quoted from the current endpoint.

## 10. Artifact index

- `verification/captures/api-calls.json` — every browser API request/response summary from the completed journey.
- `verification/captures/dom-section-metrics.json` — expanded section counts, unique-name count, duplicates.
- `verification/captures/results-page.txt` — rendered results text.
- `verification/captures/local-storage.json` — completed guest profile used to replay result states.
- `verification/captures/journey-steps.json` — 25 answered questions.
- `verification/captures/partial-api-responses.json`, `empty-api-responses.json` — state-specific API metadata.
- `verification/screenshots/` — 16 screenshots listed above.
