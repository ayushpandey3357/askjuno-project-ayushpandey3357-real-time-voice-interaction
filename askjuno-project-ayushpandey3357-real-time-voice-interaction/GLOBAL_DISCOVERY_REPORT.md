# Global University and Scholarship Discovery — Verification Report

Date: 2026-12-28
Branch: `arena/b84eccce-askjuno-project-ayushpandey335`

## 1. What changed

### University discovery

- Added a `scope=global` mode to the existing `GET /api/portal/university-results`
  proxy. Global mode does **not** turn the student's preferred countries into a
  server-side country restriction. It sends the complete live supported-country
  list (MeetUniversity does not treat an omitted `country` as "every country"),
  reads the level/subject query across that list, then ranks preferences on the
  client.
- Replaced the sequential, fixed five-page course read with a paginated reader
  that:
  - reads page 1 to learn the provider's reported total,
  - requests only the pages needed to reach that total,
  - fetches pages concurrently (4 at a time, 200 rows per page),
  - keeps page order stable,
  - deduplicates by course id before building university cards,
  - returns `complete`, `partial`, `pageErrors`, `requestedPages` and
    `maxPages` metadata instead of silently truncating.
- Added a client loader (`src/lib/universityDiscovery.ts`) that follows every
  proxy page the server reports (50 universities per page, up to 40 pages /
  2,000 universities). It deduplicates by university id, caches results for
  five minutes, coalesces concurrent loads, supports forced retry, and keeps
  earlier pages when a later page fails.
- Removed the single-page/five-page recommendation UX. The counselling results
  screen now loads the complete catalogue the proxy reports and displays three
  disjoint sections:
  - **Best Matches Worldwide** — the highest-ranked records (up to 8, or half
    of a small catalogue so the grouped sections still have room).
  - **Universities in Your Preferred Countries** — preferred-country records
    not already in Best Matches. Preferred cards carry an explicit
    `Preferred country` badge in Best Matches; records already shown there are
    listed by name so the section is never an unexplained blank.
  - **More Global Options** — non-preferred records not already shown.
- The questionnaire conclusion table also requests `scope=global`. An explicit
  country filter narrows the global set; the preferred-country answer no longer
  hides other countries.
- Ranking uses published API fields only: programme/specialisation fit,
  published eligibility, budget/tuition, preferred countries, live scholarship
  signals naming the destination, and intake availability. The score is capped
  at 100 and is described as preference fit, not an admission probability.

### Scholarship discovery

- FindScholarship.org paging increased from 4×50 (200) to a configurable
  40×50 (2,000) records, with four pages fetched concurrently. The page cap is
  still explicit and configurable through `FINDSCHOLARSHIP_MAX_PAGES`.
- The Scholarship Engine fallback now reads up to 250 live destination-country
  endpoints instead of 60, still bounded and configurable through
  `SCHOLARSHIP_ENGINE_MAX_COUNTRIES`.
- FindScholarship responses now carry a paging dataset (`complete`,
  `reportedPages`, `fetchedPages`, `maxPages`, `pageErrors`). The API forwards it
  and the results screen shows a partial-catalogue notice when the provider
  reports more pages than the configured cap.
- The client ranks the entire live catalogue; preferred countries only affect
  ordering and explanatory copy. Awards are removed only for a definitive
  home/abroad mismatch, a definitive study-level mismatch, an expired deadline,
  a placeholder record, or an exact duplicate.
- Added academic-profile weighting when a listing publishes a percentage/marks
  minimum, plus destination, level, field, nationality, deadline and budget
  evidence already present.
- Catalogue deduplication now uses award name + provider (falling back to id),
  so duplicated feed rows cannot inflate recommendations.
- UI copy now states that preferred countries affect ranking, not inclusion.

### Constraints preserved

- Only the existing MeetUniversity proxy and Scholarship Engine/FindScholarship
  catalogue are used. No new provider was added.
- No university or scholarship records were hardcoded. Fixtures exist only in
  tests and in the ephemeral local demo harness.
- No database schema, migration, authentication or guest-flow changes.

## 2. Verification scenarios

### One preferred country / four preferred countries / no restriction

Covered by `tests/counselling-results.test.ts`:

- **One preferred country:** a 12-university catalogue produces a Best Matches
  section, a Canada-only preferred section, and global options; every preferred
  card is tagged `countryPreferred`.
- **Four preferred countries:** a 16-university catalogue across Canada,
  Germany, Australia and the United Kingdom produces 16 unique ranked records,
  4 represented countries, 8 Best Matches and 8 further preferred-country
  matches. The three sections are disjoint and together cover all 16.
- **No preferred-country restriction:** a 12-university catalogue with an empty
  preference list produces 0 preferred matches; all 12 appear either in Best
  Matches or More Global Options.
- **Ranking evidence:** the same university scores higher when its country is a
  stated preference, all other fields equal.

### Pagination, dedupe and truncation truthfulness

`tests/university-results.test.ts`:

| Fixture | Records fetched | Unique | Countries | Page behaviour |
|---|---:|---:|---:|---|
| Global scope, 30 universities | 30 | 30 | 5 | 1 proxy page at 50/page; `/courses` names every supported country, not only the preferred one |
| Global scope, 230 universities | 230 | 230 | 2 | Provider reported 5 proxy pages; read `/courses` offsets 0 and 200; first page 50, last page 30 |
| Global scope, 250 rows but provider reports 2,500 | 250 | 250 | 2 | `complete:false`; `upstreamTotal:2500`; `maxPages:10`; no claim of a complete catalogue |

`tests/portal-cache.test.ts` verifies one global cache entry is shared when the
preferred location changes from Canada to the United States, and that the
global result still contains both countries.

`tests/university-discovery.test.ts` verifies:

- three proxy pages are all requested,
- a duplicate university spanning pages is removed,
- the second load is served from the five-minute module cache with no new API
  call,
- `force` bypasses the cache,
- a failed middle page keeps the other pages, reports `partial:true` and exposes
  the page error.

### Scholarship catalogue

`tests/scholarship-pagination.test.ts` uses a mocked FindScholarship feed
reporting three pages and verifies all three page numbers are requested and all
four awards are returned (including India-eligible verification and the
unknown-destination caveat).

`tests/counselling-results.test.ts` additionally verifies:

- awards outside the preferred countries are still ranked,
- a published 60% minimum is acknowledged for a 78% profile,
- a published 85% minimum is explained when the profile has 78%,
- duplicate catalogue rows collapse to one recommendation.

### Local end-to-end demo (sample harness, not production)

With the ephemeral demo API on port 3001 and Vite's proxy:

```json
{
  "fetched": 8,
  "unique": 8,
  "total": 8,
  "totalPages": 1,
  "pagesLoaded": 1,
  "partial": false,
  "countries": ["Australia", "Canada", "Germany", "Ireland", "New Zealand", "Singapore", "United Kingdom", "United States"],
  "ranked": 8,
  "best": 4,
  "preferred": 0,
  "global": 4,
  "requiredPref": ["canada"]
}
```

The single Canadian record ranked into Best Matches and is listed by name in
the preferred-country section; the remaining four countries appear in More
Global Options. This harness is sample data only and is not presented as
production coverage.

## 3. API limitations (reported, not hidden)

1. **MeetUniversity page cap.** Global discovery reads at most
   `MEETUNIVERSITY_DISCOVERY_MAX_PAGES` (default 40) × 200 = **8,000 course
   rows** for one level/subject query. The hard ceiling is 40 pages = 8,000
   rows. If the provider reports more, `dataset.complete` is `false`, the UI
   says the catalogue is partial, and the report never claims all universities
   worldwide.
2. **Normal (non-global) views still use 5×200 = 1,000 rows**, so the existing
   filtered endpoints retain their established limit.
3. **University enrichment is capped.** City/ranking enrichment reads
   `/universities` 12×200 = 2,400 records. It does not add or remove courses;
   missing enrichment leaves the course row intact.
4. **India is read per university id.** The general `/courses` list is
   page-capped, so India is fetched through `university_id` queries (5×200 per
   university, concurrency 4). The India university list itself is read 4×200 =
   800 ids. A country with more than 800 listed universities could be
   under-represented.
5. **Country availability is live and explicit.** The supported-country lookup
   is used for both filtered and global views. Global discovery sends every
   supported country, because an omitted `country` is provider-scoped rather
   than worldwide. No country list is hardcoded, and a failed lookup is reported
   as an error instead of an empty recommendation set.
6. **Scholarships.** FindScholarship returns 50 rows/page and is read up to 40
   pages = **2,000 open awards with a deadline in the next 365 days**. The
   Scholarship Engine fallback reads at most 250 destination-country endpoints.
   Neither is "every award ever published". When the provider reports more
   pages than the cap, the API returns `dataset.complete:false` and the UI
   displays a partial-catalogue notice instead of silently truncating.
7. **Scholarship destination metadata is sparse.** The live catalogue observed
   in this session returns `countrySlug:null` for its rows. The app therefore
   uses `forAbroad` plus eligibility text and shows explicit uncertainty; it
   does not invent destination countries. Consequently, per-university
   scholarship signals are mostly limited to awards that explicitly name the
   destination or are India-only.
8. **Tuition filters require live FX.** Existing `503 fx_unavailable` behaviour
   is unchanged. Ranking without FX still uses listed fees and hides INR
   estimates.
9. **Live production counts were not obtained.** MeetUniversity credentials are
   not available in this workspace and the production portal endpoint could not
   be reached from the sandbox. The counts above come from deterministic
   fixtures and the clearly labelled local demo. No live global-coverage number
   is claimed.

## 4. Test, type, lint and build results

| Gate | Result |
|---|---|
| `npm test` | **353 / 353 passing** (baseline 341 + 12 new) |
| `npx tsc -b` | clean |
| `npm run lint` | 0 errors, 71 warnings (unchanged baseline warning count) |
| `npm run build` | success; only the pre-existing >500 kB chunk-size advisory |

Targeted suites:

- `tests/university-results.test.ts` — 24 passing
- `tests/portal-cache.test.ts` — 5 passing
- `tests/university-discovery.test.ts` — 2 passing
- `tests/counselling-results.test.ts` — 12 passing
- `tests/scholarship-pagination.test.ts` — 1 passing
- `tests/counselling-components.test.ts` — 4 passing

## 5. Files

- `server/portal.js` — global scope, concurrent bounded paging, partial metadata,
  cache key isolation, explicit supported-country list for global queries.
- `server/index.js` — forwards `scope=global`.
- `server/scholarships.js` — wider FindScholarship paging and full country sweep.
- `src/lib/universityDiscovery.ts` — all-page client loader, cache, dedupe,
  retry/partial state.
- `src/lib/counsellingResults.ts` — global ranking, three sections, preferred
  badges, scholarship academic/dedupe logic.
- `src/lib/recommender.ts` — eligibility, preferred-country, intake and
  scholarship signals in the 0–100 score.
- `src/components/CounsellingResults.tsx` — three-section results UX, loading /
  retry / partial / empty states, completeness footnote.
- `src/components/UniversityResultsPage.tsx` — global discovery table with
  explicit-country filtering.
- `src/lib/api.ts`, `src/types.ts` — `scope` and dataset metadata types.
- Tests listed above.
- `server/portal-global-country.test.js` — regression coverage for the
  supported-country list in global discovery, including Master's + Engineering
  and other level/course pairs.
