# Scholarship recommendations — diagnosis and fix

Date: 28 December 2026
Scope: Conversational Ask Juno → results → Scholarship recommendations

## 1. Was the Scholarship Engine actually empty?

No. The deployed catalogue (`https://askjuno.vercel.app/api/scholarships`, the
Vercel rewrite of the Render API) answered:

```json
{
  "success": true,
  "available": true,
  "providerConfigured": true,
  "providerAvailable": true,
  "degraded": false
}
```

It returned a multi-chunk catalogue (13 chunks when read as JSON). Filtered reads
of the same route returned 4 chunks for `q=engineering` and 7 chunks for
`q=master`. Real, open, master's-level engineering rows were present, for example:

| Field | Linde / MDSI Master’s Scholarship |
| --- | --- |
| provider | FindScholarship.org |
| eligibility | Master · AI in Biomedicine, AI in Society, Data Engineering and Analytics, Information Engineering, Mathematics in Data Science |
| amount | EUR 1,000 · per month |
| deadline | 31 Jan 2027 |
| forAbroad | true |
| countrySlug | **null** |
| application URL | https://www.tum.de/en/studies/fees-and-financial-aid/scholarships/tum-scholarships/linde-master-scholarship |

TU Graz (APG, ATCOLD, Cybersecurity), Politecnico di Milano, UCM and other
open 2027 awards were also present. The catalogue also contained expired
December 2026 cycles, bachelor-only awards, PhD awards and placeholder
`example.com` records.

**Conclusion:** the cards were missing because of client-side state and
filtering/parsing behaviour, not because the provider had no awards. The old
empty-state sentence (”the Scholarship Engine returned no award”) was not
supported by the API.

## 2. What removed the records

Several independent traps could produce a zero-card screen:

1. **Empty results were cached as truth.**
   - The browser cached an empty catalogue for five minutes; the first visit
     could therefore stay empty even after the provider woke up.
   - The server cached an empty live feed for six hours. An available provider
     that returned zero rows on a cold start was treated like a stable answer.
   - Fixed: empty client results are no longer cached, the results screen forces
     a fresh catalogue on open, and the server retries an empty available feed
     after one minute.

2. **An unanswered/unsure destination became “India only”.**
   `filterScholarshipsForDestination` used
   `destination === 'Abroad' ? abroad : !forAbroad`, so `Not Sure`, an empty
   destination, or a legacy value such as `USA` kept only home rows. The level
   filter then removed undergraduate home awards for a master's applicant,
   leaving zero. Fixed: only an explicit `Abroad` or `India` narrows the
   catalogue; anything else is left unrestricted.

3. **Destination country was always lost.**
   Every live row in the deployed response has `countrySlug: null` (including
   the seeded Fulbright and India rows). The engine's country-detail rows often
   omitted their country, so `mapEngineRecords` defaulted them to abroad and
   discarded the country; `syncLiveScholarships` never persisted a country at
   all. Fixed: the country-detail endpoint slug is carried onto its rows,
   mapping emits `countrySlug`, Prisma sync writes/backfills it, and the client
   preserves it. Rows that genuinely do not name a destination stay labelled
   “Study abroad (country not listed)” rather than being guessed.

4. **Yearless deadlines were parsed as 2001.**
   `Date.parse('March 31')` returns 31 March **2001** in Node, so seeded
   deadlines such as “March 31”, “May 15” and “August 15” looked long expired.
   Fixed with an explicit month/day parser that rolls the date to its next
   occurrence; explicit years are respected. Expired awards are now excluded
   from recommendations instead of being presented as eligible.

5. **Level matching was all-or-nothing.**
   The old filter tried to include/exclude on level words and could drop
   legitimate rows (`Bachelor's degree required` on a master's award,
   `Masters, PhD`, `all fields`). The new ranking excludes only a definitive
   level mismatch (“Only bachelor's degree students are eligible”, an
   undergraduate-only award, a PhD-only award for a master's applicant). A
   prerequisite sentence is treated as unknown, not as ineligibility.
   Unknown eligibility is shown as “Check eligibility”, never “Strong fit”.

6. **Preferred countries were not used at all.**
   They now rank awards first (USA / UK / Canada / Germany) without discarding
   awards whose destination is unknown or outside the list. If nothing matches,
   a clearly labelled “Show other live awards” fallback lists live records that
   were excluded by the destination/level filters (expired records stay out).

The empty state also distinguishes two cases: the API returned no records, or
records were returned but none match the profile and an open deadline.

## 3. Files changed

- `server/scholarships.js` — `countrySlugOf`, object-aware `isAbroad`,
  `countrySlug` in both mappings, `attachCountrySlug` for country-detail rows,
  eligibility-requirement text on cards.
- `server/index.js` — persist `countrySlug` in create/update sync, backfill a
  missing country without overwriting curated rows, retry an empty available
  feed sooner.
- `src/lib/scholarshipService.ts` — do not cache empty results, correct
  destination filtering for unanswered/unsure values, carry `countrySlug`.
- `src/lib/counsellingResults.ts` — level/destination/country fit logic,
  yearless-deadline parser, ranking with only definitive exclusions, country
  labels/notes, expired and placeholder handling.
- `src/components/CounsellingResults.tsx` — country requirements on every card,
  fresh load on open, honest empty states, near-miss fallback.
- `src/types.ts` — optional `countrySlug` on `Scholarship`.
- `src/components/CounsellingResults.tsx` exports `ScholarshipCard` for the
  rendering test.
- `scripts/diagnose-scholarships.mjs` + `npm run check:scholarships` — prints
  the live route shape, country/deadline counts, and the example profile's
  matched cards.
- Tests: `tests/counselling-scholarships.test.ts`,
  `tests/counselling-components.test.ts`, `tests/scholarships-mapping.test.ts`,
  `tests/scholarship-outage.test.ts`, `server/api-regressions.test.js`.

No schema, migration, new API, mock production data or hardcoded scholarship
records were added. The demo API used for the clickable preview is outside the
repository.

## 4. Verification

- Actual production row rendered as a real card (name, provider, funding,
  eligibility, country note, deadline, official link):
  `tests/counselling-components.test.ts` → “a live scholarship row renders every
  required card field”.
- Actual production-shaped catalogue (null country, expired/bachelor/PhD/
  placeholder/India rows) ranked for the required profile:
  `tests/counselling-scholarships.test.ts` → “the live catalogue shape still
  produces open master's cards”.
- Local preview with the demo API and the example profile: 4 country-labelled
  cards + 1 real FindScholarship-shaped row, all with funding, deadline,
  eligibility and official link.
- `npm test`: **341 passed, 0 failed**.
- `npx tsc -b`: clean.
- `npm run lint`: **0 errors, 71 warnings** (unchanged baseline).
- `npm run build`: success.

## 5. What is not verified here

- This sandbox has no production `.env` / Scholarship Engine credentials and
  cannot reach the live API from its shell; the live JSON above was read through
  the platform's page fetcher. No credentials or tokens were printed.
- The fix is on the working branch, not deployed. The live site will keep the
  old behaviour until this branch is deployed and the server restarts.
- After deployment, existing FindScholarship.org rows will still have
  `countrySlug: null` because that provider does not publish a study
  destination. They will render with “Study abroad (country not listed)”.
  Engine rows synced after this change will carry their country, and existing
  null country values will be backfilled on the next sync.
