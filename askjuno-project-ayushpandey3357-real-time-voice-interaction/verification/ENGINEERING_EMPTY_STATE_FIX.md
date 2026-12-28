# Master's + Engineering empty recommendations — root cause and fix

Date: 2026-12-28
Branch: `arena/b84eccce-askjuno-project-ayushpandey335`

## Root cause

Global university discovery sent MeetUniversity's `/courses` request with **no
`country` parameter**. That is not a worldwide query: the provider scopes the
response to its default country (India). Ask Juno then applied the profile's
`destination = Abroad` filter and correctly removed every India row, leaving
`total: 0` and the honest-looking "No universities matched this profile yet"
state.

The faulty code was in `server/portal.js` (`loadPortalColleges`):

- global mode skipped `fetchSupportedPortalCountries()` entirely;
- `params.country` was set to `''`;
- the supporting comment claimed the provider ignores `country`, which live
  production responses contradict.

Level and course filters were not dropping valid rows. Live Master's
Engineering rows from Abertay University carry `level: "Master's"` and
`subject: "Engineering and Engineering Trades"`, and both
`courseMatchesSelection` and `courseMatchesLevel` keep them.

## Fix

`server/portal.js` now:

1. Always loads the live supported-country list, including for global discovery.
2. Builds the global query from **every supported country** while deliberately
   ignoring the student's preferred-country answer as a restriction:
   `mapPortalCountryFilter(profile.destination, '', supportedCountries)`.
   Preferred countries still affect ranking on the client.
3. Keeps the preferred-country text out of the global cache key, so two
   students with different preferred countries share the same global catalogue.
4. Returns an explicit 503 error when the live country lookup fails, rather
   than sending a country-less request that can masquerade as an empty result.

No provider was added, no filter was removed, and no mock or fallback
university data was introduced.

## Evidence

### LIVE — deployed `main`, 2026-12-28

The deployed build predates this branch, so these probes verify the provider's
behaviour and that Master's + Engineering data exists; they do not execute the
branch fix.

| Request | Total |
|---|---:|
| `destination=Abroad&level=Master's&course=Engineering` | **164** |
| Same, preferred `Canada, Germany, United Kingdom` | **81** |
| Same, `location=Canada` | **18** |
| `destination=India&level=Master's&course=Engineering` | **4** |
| `destination=Abroad&course=Engineering` (no level) | **247** |

The all-country response reports `upstreamTotal: 11245`, `fetchedCourses: 999`,
`maxPages: 5`, `pageLimit: 200`. The country-specific differences prove the
provider honours `country`; they are not consistent with "country is ignored".

### FIXTURE — real branch module + provider that models country scoping

Provider behaviour modelled: an omitted `country` returns India rows only;
an explicit country list returns rows for those countries.

| Master's + Engineering, Abroad, `scope=global` | Total | Rows fetched | Pages |
|---|---:|---:|---:|
| Before the fix | **0** | 70 (India only) | 1 |
| After the fix | **112** | 560 | 5 |

Browser E2E against the same fixture after the fix:

- UI heading: `Live MeetUniversity records for Master's · Engineering · 112 unique across 8 countries`
- All three proxy pages read (`50 + 50 + 12`).
- Sections rendered with **112 unique** records, no duplicates and no
  "No universities matched this profile yet" state.
- Dataset remained honestly partial (`complete: false`, `upstreamTotal: 900`).

Captured artefacts: `verification/engineering-fix/fixture-api-calls.json` and
`verification/engineering-fix/fixture-results-page.txt`.

### Regression tests

New `server/portal-global-country.test.js` fails 2 of 3 original assertions on
the old code and passes all assertions on the fixed code. It covers:

- explicit all-supported-country request for global Abroad discovery;
- one shared global catalogue across different preferred countries;
- Master's + Engineering, Master's + Computer Science, Bachelor's +
  Engineering, PhD + Engineering and MBA + Management;
- country-lookup failure reported as an error, not an empty result.

`tests/university-results.test.ts` now asserts that global discovery sends a
complete supported-country list rather than no country at all.

## Gates

- `npm test`: **362 / 362 passing**
- `npx tsc -b`: clean
- `npm run lint`: 0 errors, 71 pre-existing warnings
- `npm run build`: success

## Verification boundary

The branch code was verified against the real branch API module with a fixture
provider that reproduces the provider's country scoping, and against the live
production API for provider behaviour and data availability. The branch itself
was **not** deployed against the live MeetUniversity credentials from this
sandbox, so no claim is made that the fixed branch endpoint was exercised
against the live provider.
