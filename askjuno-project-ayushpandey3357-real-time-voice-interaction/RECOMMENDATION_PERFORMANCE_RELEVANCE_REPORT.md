# University & Scholarship Loading / Recommendation Relevance — Root-Cause Report

**Branch:** `arena/b84eccce-askjuno-project-ayushpandey335`
**Reference profile:** destination Abroad, target level Master's, previous qualification B.Tech, field Computer Science, specialisation AI.
**Report originally written before code changes.** The fixes in §4 are now implemented on this branch; see §6 for post-fix verification. Live MeetUniversity (`cp.meetuniversity.com`) is unreachable from this sandbox, so API evidence below comes from the repository's mocked provider fixtures and recorded request shapes, not a production capture. That limitation is called out wherever it matters.

---

## 1. Reference profile: what is actually sent

Building the profile through the real questionnaire engine produces the expected target/previous split:

```
level: "Master's"
course: "Computer Science"
specialization: "AI"
academicQualification: "B.Tech"
academicDetails.degreeName: "B.Tech"
academicDetails.specialization: "Computer Science"   // previous degree field
```

The discovery request built from that profile is:

```
GET /api/portal/university-results
  ?destination=Abroad
  &location=Open+to+suggestions
  &level=Master%27s
  &course=Computer+Science
  &page=1
  &pageSize=50
  &scope=global
```

**The `specialization` value is not sent.** `src/lib/universityDiscovery.ts:89-98` only forwards destination, location, level, course, page, pageSize and scope. The same omission exists in `src/components/UniversityResultsPage.tsx:255-272`. The server route (`server/index.js:930-936`) therefore builds a profile without `specialization`, even though its scoring helper (`server/portal.js:876-888`) has a specialisation term that can never fire.

**Root cause for first symptom:** the target level and previous qualification are stored correctly, but the specialisation that distinguishes “AI within Computer Science” never reaches the ranking/filtering code. A Master's CS listing with no AI content is indistinguishable from an AI one.

---

## 2. Issue 1 — slow university loading

### 2.1 The results screen waits for the whole discovery walk

`src/components/CounsellingResults.tsx:366-405` calls `loadUniversityDiscovery()` and sets the view only in `.then()` after the promise resolves. `src/lib/universityDiscovery.ts:101-138` fetches page 1, then every remaining page (up to 40) with concurrency 4, and returns only after **all** requests finish. The skeleton (`CounsellingResults.tsx:619-620`) therefore remains until the complete 40-page cycle is done. There is no progressive render of the records already received.

At the current page size of 50 (`src/lib/universityDiscovery.ts:18`), the browser makes:

```
1 + min(totalPages, 40) - 1  =  up to 40 requests
```

for a large catalogue. Only 2,000 records can be reached (40 × 50), even when the server reports a larger catalogue, so the page is simultaneously slow and incomplete. `pagesRequested` is also calculated as `1 + (pagesLoaded - 1) + pageErrors.length` (`universityDiscovery.ts:164`), which double-counts failed pages.

### 2.2 Every page request repeats the same server-side work

`server/portal.js:1253-1336` re-runs the whole pipeline for **each** page:

1. `loadPortalColleges()` returns the cached filtered catalogue.
2. Filter by country/programme/tuition.
3. `[...rows].sort(...)` over every matching university (`portal.js:1310-1322`).
4. `limitCourseDetails(rows, ...)` over every university (`portal.js:1326`).

A 8,000-row fixture therefore sorts and maps the same 8,000 records 40 times for one 40-page discovery. The detail cap is applied to all rows before slicing even though only 50 rows are returned.

### 2.3 The first table page reads the complete upstream catalogue

`server/index.js:945` maps `scope=global` to `globalDiscovery: true`. `loadPortalColleges()` then calls `fetchCoursesRawWithMeta` with `DISCOVERY_MAX_PAGES=40` (`portal.js:1048`), which reads up to 40 × 200 = 8,000 provider course rows at concurrency 4 (`portal.js:695-757`) before the UI can display its first 10 rows. The table's pagination is therefore only presentation pagination; the first byte of a cold page waits for the entire catalogue walk.

Local fixture measurement (8,000 courses, 8,000 universities, mocked provider, no network latency):

```
cold first page (including 40 provider pages): 277 ms
39 subsequent page calls (same process):       25 ms total, max 2 ms per page
client discovery request budget:               40 browser -> API requests
```

The local CPU figure is not a production latency prediction; it isolates the repeated work. In production the 40 browser→API requests and the cold 40-provider-page walk dominate, and on a serverless host each request can land on a separate instance with no warm catalogue cache.

### 2.4 Scholarship loading blocks on the provider crawl

`server/index.js:1368-1378` awaits `syncLiveScholarships()` before querying the catalogue. On a cold cache, `server/scholarships.js:313-362` reads up to 40 FindScholarship pages (50 rows each, concurrency 4), maps up to 2,000 records, then `server/index.js:1309-1364` performs bulk database reads/writes before the response is sent. The browser sees a skeleton for the whole crawl. `src/components/CounsellingResults.tsx:407-412` also forces a client refresh on mount, so returning to the screen bypasses the client cache even when fresh data exists.

The dataset is deliberately capped at 2,000 awards (`server/scholarships.js:53-56`); the report keeps that cap explicit rather than pretending the catalogue is complete.

---

## 3. Issue 2 — incorrect / unrelated university recommendations

### 3.1 `relevantCourses()` falls back to every programme at the level

`src/lib/counsellingResults.ts:93-99`:

```ts
const levelPool = details.filter(course => courseMatchesLevel(course, profile.level));
const fieldPool = (levelPool.length ? levelPool : details)
  .filter(course => courseMatchesField(course, profile));
const pool = fieldPool.length > 0 ? fieldPool : levelPool.length > 0 ? levelPool : details;
return pool.slice(0, 3);
```

If no programme matches the field, the card shows the **level pool** — i.e. any postgraduate programme, including an unrelated MSc Mechanical Engineering. This is the direct source of “unrelated postgraduate programme presented as a match”.

`courseMatchesField()` (`counsellingResults.ts:69-77`) also filters tokens with `token.length > 2`. The reference specialisation is **AI**, so it is discarded. The query “Computer Science AI” is effectively just “computer science”; AI is never a ranking signal.

### 3.2 An empty programme level is treated as Master's eligibility

`src/lib/recommender.ts:108-124`:

```ts
if (level === "Master's") {
  if (/MBA/.test(name)) return false;
  return !courseLevel || /master|pg diploma/i.test(String(courseLevel));
}
```

A provider row with `level: ""` and name `B.Tech Computer Science` returns **true** for Master's. The same helper is mirrored in `src/lib/counsellingResults.ts:50-67` and `src/components/UniversityResultsPage.tsx:78-91`; the copies differ slightly, which is why the card’s displayed courses and the eligibility reason can disagree.

### 3.3 `evaluateCollegeEligibility()` falls back to `details[0]`

`src/lib/recommender.ts:327-338` evaluates `details[0]` when no detail matches the level. `scoreCollege()` then awards the full +30 programme score for **any** result whose status is not `not_eligible` (`recommender.ts:434-441`). There is no field/specialisation term in `scoreCollege()` at all.

Fixture reproduction (same Master's CS/AI profile) using a college with one B.Tech CS row whose level is missing and one MSc Mechanical Engineering row:

```
Card courses:        MSc Mechanical Engineering
Card reason:         Listed programme: B.Tech Computer Science.  ← previous qualification
Eligibility:         missing_eligibility_information
Score:               48
Eligibility results: B.Tech Computer Science (Master's match)
                     MSc Mechanical Engineering (Master's match)
```

This is the clearest reproduction of the senior report: the card presents an unrelated postgraduate programme, cites the student's **previous B.Tech** as the matching programme, and gives the college the course-match points.

### 3.4 The server protects the well-formed path, but only by trusting `course.level`

With a fixture where every row has an explicit `level: "PG"`/`"UG"`, `fetchPortalUniversityResults()` correctly reduced a mixed catalogue to the two Master's Computer Science universities:

```
GET /api/courses?country=Canada%2CUnited+States&level=PG&subject=Computer+Science
response items: 2
  AI University          -> MSc Artificial Intelligence [Master's]
  General CS University  -> MSc Computer Science [Master's]
excluded: Mechanical University (MSc Mechanical), Undergrad University (B.Tech)
```

That protection depends on `course.level` being present and on `courseMatchesSelection()` (`server/portal.js:904-932`) requiring exactly `"Master's"`. When the level is absent, `mapPortalCourses` defaults the university to `levels: ["Bachelor's"]` (`portal.js:611`), and the client helpers above can still surface the row through saved-college or unfiltered `/api/colleges` paths.

The server's `courseSelectionScore()` (`portal.js:876-888`) already has a specialisation +100 term, but it only affects the ordering of the **12 displayed** details, not inclusion or ranking. Since `specialization` is missing from the route profile, that term is dead in production.

---

## 4. Fix plan (no schema, provider or production-config changes)

1. **Progressive discovery**: emit the first page (and each completed page) to the caller; render cards while remaining pages load. Keep all pages, completeness metadata and Load-more behaviour.
2. **Reduce request count**: raise the discovery page size to the existing server maximum (200) and raise the server response cap from 50 to 200; 2,000 rows then need 10 browser requests instead of 40, and 8,000 rows fit within the existing 40-page cap.
3. **Cache prepared server results**: cache the filtered/sorted row set, not just the raw catalogue; slice and cap only the requested page. Repeated page requests stop re-sorting every row.
4. **Stale-while-revalidate scholarships**: when the database already has rows, serve them immediately and refresh the provider crawl in the background; dedupe the refresh. Remove the forced client refresh on mount.
5. **Send and use `specialization`** end-to-end (client request → route profile → cache key → detail ranking). Add word-boundary/alias matching so “AI” matches AI/Artificial Intelligence/Machine Learning but not arbitrary substrings.
6. **Strict level evaluation**: never treat an empty level as Master's; infer only from an explicit level or an unambiguous programme name; keep unknown levels as unknown, not confirmed eligible.
7. **Field-safe cards**: when a course is selected, never fall back to the level-only pool; exact specialisation first, course-related second, unrelated programmes not shown. Ensure score reasons cite the programme actually displayed.
8. **Stop awarding course-match points to unrelated programmes**: add a field/specialisation relevance gate to `scoreCollege()` and stop the `details[0]` fallback from being counted as a verified match.

---

## 5. Evidence limitations

- No live MeetUniversity or Scholarship Engine credentials are available in this sandbox; the request/response evidence above is from mocked provider fixtures and the repository's code paths.
- No production Vercel/backend deployment is available for this branch, so before/after timings will be fixture measurements unless a staging target becomes available.
- The Scholarship provider catalogue remains explicitly capped at 2,000 awards at the default 40 pages; this report does not claim otherwise.

---

## 6. Post-fix verification (implemented on this branch)

The eight items in §4 are implemented without schema, provider or production-config changes. Measurements below are local mocked-provider fixtures, not a production latency claim.

### 6.1 What changed

| Item | Implementation |
| --- | --- |
| Progressive discovery | `src/lib/universityDiscovery.ts` emits page 1 immediately, then coalesces later repaints (150 ms) while the remaining pages finish; `CounsellingResults.tsx` paints a bounded preview (600 cards) and shows a loading banner until the final ranked set replaces it. |
| Fewer, larger requests | Discovery requests `pageSize=200` (was 50); the server route caps `pageSize` at 200. A 2,000-row catalogue now takes 10 browser requests instead of 40, and the old 2,000-row ceiling is gone. |
| Prepared server results | `server/portal.js` caches the filtered/sorted row set for 60 s, keyed by profile + filter + FX, and applies the 12-detail display cap only to the returned page. It is cleared by `resetPortalStateForTests()`. |
| Scholarship stale-while-revalidate | `/api/scholarships` serves existing rows first, coalesces refreshes, waits at most 75 ms for a warm provider and lets a slow crawl continue in the background. `CounsellingResults` uses the module cache on mount instead of forcing a refresh. |
| Specialisation end-to-end | The browser sends `specialization`; the route forwards it to the portal profile/cache key; `courseSelectionScore` ranks matching details first; `AI`/`A.I.`/`Artificial Intelligence`/`Machine Learning`/`ML` use word-boundary aliases. |
| Strict levels | Empty levels are unknown, not Master's. Only explicit levels or unambiguous names (MSc/MTech/MCA/Master, B.Tech/BSc/BCA/BBA/BA/Bachelor, PhD, PG Diploma, Diploma) are inferred. MBA remains a separate pathway. |
| Field-safe cards | `relevantCourses()` no longer falls back to the level-only pool when a field is selected. Exact specialisation is shown first, then other field-related programmes, then nothing. Score reasons cite the displayed programme. |
| No unmatched programme points | `scoreCollege()` gates the +30 course points and +8 specialisation points on a field/level-relevant evaluated programme. Tuition and card fees also stop falling back to an unrelated programme's fee when programme rows exist. |

### 6.2 Measured fixture results

| Fixture | Before | After |
| --- | --- | --- |
| 8,000 universities, cold first page | 277 ms | 260 ms (effectively unchanged: the server still walks the provider catalogue before its first byte) |
| 8,000 universities, 39 warm page calls | 25 ms | 9 ms (prepared results cache) |
| Browser discovery requests, 2,000-row catalogue | 40 (2,000-row ceiling) | 10 (all 2,000 reachable) |
| Browser discovery requests, 8,000-row catalogue | 40 (only 2,000 reachable) | 40 (all 8,000 reachable; `truncated` remains honest at the 40-page cap) |
| `MSc Mechanical Engineering` card for Master's CS/AI | shown as a match; score included +30 | zero relevant courses, `not_eligible`, score 18, reason says no CS Master's programme was returned |
| `MSc Computer Science` + `MSc Artificial Intelligence` card | specialisation could be dropped by the old token filter | AI listed first, reason `Listed specialisation match: MSc Artificial Intelligence`, +38 course points |

### 6.3 Gates

```
npx tsc -b                     exit 0
npm test                       382/382 pass (was 373; 9 new relevance/discovery tests)
npm run build                  exit 0 (vite build; existing >500 kB chunk warning)
npm run lint                   0 errors, 71 warnings (all pre-existing)
```

### 6.4 Remaining boundaries

- The cold first server response still waits for the provider catalogue walk; only subsequent pages benefit from the prepared-results cache. Streaming/partial server responses are not implemented.
- The client still renders a capped preview (600 cards) while discovery is in flight; the full ranked set appears when the walk finishes.
- Production Vercel/backend verification is still unavailable (`SSL_ERROR_SYSCALL` / SSO), so these timings are local fixtures. The 8,000-row case remains capped at 40 pages and is labelled incomplete rather than presented as complete.
- The scholarship provider catalogue remains explicitly capped at 2,000 awards.
