# Recommendation expansion — university and scholarship limits

Branch: `arena/b84eccce-askjuno-project-ayushpandey335`

This change expands the two active recommendation surfaces without adding a
provider, hardcoded records, mock recommendations, schema changes, or
migrations:

- the counselling results page (`ConversationalCounsellor` →
  `CounsellingResults`), which combines MeetUniversity universities and
  Scholarship Engine awards;
- the authenticated **My Colleges → Recommended** list and the full
  **Scholarships** screen.

## 1. Limits found before implementation

### Backend

| Surface | Limit | Effect |
| --- | --- | --- |
| Global MeetUniversity discovery | `MEETUNIVERSITY_DISCOVERY_MAX_PAGES` default **10**, hard maximum 40; 200 courses/page | At most 2,000 course rows per level/subject query before this change. A provider-wide 11,245-record catalogue could never be read completely. |
| Normal (non-global) MeetUniversity reads | `MAX_PAGES = 5`; 200 courses/page | Legacy filtered/guest routes retain 1,000-row reads. |
| `/api/colleges/recommendations` | `recs.slice(0, 12)` for persistence and response | My Colleges could never show more than 12 recommendations; `count` reported the uncapped total, so the response contradicted itself. |
| `recommend()` server filter | Hard location/region filter | A preferred country or city hid every university outside it, contradicting the “preferred country ranks, never restricts” rule. |
| Course details per card | `COURSE_DETAILS_PER_CARD = 12` | Display subset only; the selected programme is ranked first. Not a university-result cap. |
| FindScholarship paging | `FINDSCHOLARSHIP_MAX_PAGES` default **20**, hard maximum 40; 50 awards/page | At most 1,000 awards were read even when the provider reported more. |
| Scholarship Engine fallback | 250 destination-country endpoints | Existing provider boundary; retained. |
| Email report | `recommendations.slice(0, 5)` in the text/HTML body | Digest preview only; the CSV already uses all rows. |

### Frontend

| Surface | Limit | Effect |
| --- | --- | --- |
| Counselling result sections | preview **6** + “Show all” toggles | Preferred/global university lists and scholarships initially hid most matches. |
| Counselling best matches | `UNIVERSITY_BEST_MATCH_LIMIT = 8` (or half the catalogue) | Fixed highlight size. |
| My Colleges | none in the component, but the server supplied 12 | No way to explore beyond the server cap. |
| Scholarships screen | none, but it rendered every matched card at once | No pagination; a large catalogue produced a very large DOM. |
| University results table | rows per page 10 / 20 | Server supports 50, but the UI did not offer it. |
| Card helpers | 3 relevant courses, 3 reasons, 2 reasons in My Colleges | Display summaries, not result caps. |

## 2. Changes implemented

1. **Global MeetUniversity discovery default raised from 10 to 40 pages**
   (`server/portal.js`), still capped at 40 pages × 200 courses. The client
   already requests the global scope and deduplicates by university id.
2. **FindScholarship default raised from 20 to 40 pages**
   (`server/scholarships.js`), still capped at 40 pages × 50 awards. Missing
   pages remain explicit in `dataset.complete`, `reportedPages`,
   `fetchedPages`, `maxPages`, and `pageErrors`.
3. **My Colleges recommendations now read the global catalogue**
   (`/api/colleges/recommendations` passes `globalDiscovery: true`) and no
   longer slice results at 12. The server `recommend()` function no longer
   treats location/preferred country as a hard filter; it remains a score
   signal. The response now includes the portal `dataset` completeness block.
4. **Progressive disclosure instead of preview caps**
   - Counselling best matches, preferred-country matches, global options and
     scholarships each show **12** records initially and expose **Load more**
     until every matched record is rendered.
   - My Colleges recommendations: **12** initially + Load more.
   - Scholarships screen: **24** initially + Load more.
   - University results table: rows-per-page options now include **50**.
5. **Inactive awards excluded from counselling matches**
   - `closed` is now a first-class deadline state. Text such as “Applications
     are closed”, “No longer accepting”, “withdrawn”, “suspended” or “deadline
     has passed” is not treated as unknown.
   - Expired and closed awards are excluded by default and are not brought back
     by the near-miss relaxation options.
   - Awards whose published minimum mark is above the student’s score are
     marked `confirmedIneligible` and excluded rather than shown as a possible
     match. A leading “Not eligible”/“Ineligible” provider statement is treated
     the same way. Conditional wording (“below 60% are not eligible”) is not
     treated as a blanket exclusion.
6. **Completeness is visible** in the counselling result, the full scholarship
   screen and My Colleges. When the provider reports an incomplete page window
   or failed pages, the UI says the list covers only the loaded records and
   never labels it “worldwide” or complete.

## 3. Verification

### Fixture/API-boundary verification (not live)

| Check | Fetched | Matched | Displayed | Pagination | Completeness |
| --- | ---: | ---: | ---: | --- | --- |
| Global university discovery, 2,500 provider rows, default cap | 2,500 course rows | 2,500 unique universities | 50 per table page | 13 provider pages read; 50 result pages | `complete: true` |
| FindScholarship, 41 reported pages × 50 awards, default cap | 2,000 award rows | 2,000 Abroad awards survive profile matching | 24 cards initially + Load more | 40 provider pages read; 1 page unfetched | `complete: false`, `reportedPages: 41` |
| Counselling scholarship ranking | catalogue rows | 1 of 3 test awards retained after filtering inactive/confirmed-ineligible records | 12 initially + Load more | client-side Load more | inactive/confirmed-ineligible records removed |

The first two rows are asserted by
`tests/university-discovery-default-cap.test.ts` and
`tests/scholarship-default-cap.test.ts`. The scholarship ranking row is from
`tests/counselling-results.test.ts`.

### Gates

- `npm test`: **373 passing** (includes the two default-cap tests).
- `npx tsc -b`: clean.
- `npm run lint`: **0 errors, 71 warnings** (pre-existing warning count).
- `npm run build`: successful; only the existing Vite chunk-size warning.

### Live verification

**Not performed.** This branch has no staging backend URL or live credentials
available to the agent. The Vercel Preview is protected by Vercel SSO, and the
sandbox cannot reach `cp.meetuniversity.com`. No live record counts are claimed,
and no fixture result is presented as live verification.

## 4. Remaining boundaries (reported, not hidden)

1. **40-page hard cap remains.** MeetUniversity global discovery reads at most
   40 × 200 = **8,000 course rows** per query. A provider-wide total of 11,245
   course records needs 57 pages, so `complete:false` is still possible and is
   shown to the student.
2. **FindScholarship reads at most 40 × 50 = 2,000 awards.** If the provider
   reports page 41, the UI reports a partial catalogue.
3. **Normal non-global portal routes still use 5 × 200 = 1,000 rows.** These are
   legacy filtered/search reads, not the global recommendation discovery path.
4. **Course details stay capped at 12 per card** and relevant-course summaries
   at 3. These are display subsets, not university-result caps.
5. **Email recommendation body stays a 5-row digest**; its CSV uses all rows.
6. **Scholarship Engine fallback stays at 250 country endpoints.**
7. **The standalone Scholarships screen still offers an explicit “Not Eligible”
   category and “All match categories” filter.** Those awards are labelled
   `Not Eligible` / `Closed` and are not presented as active counselling
   matches; the counselling ranking excludes them.
8. **No staging/live completeness proof** until the user-created staging
   backend and API credentials are available.
