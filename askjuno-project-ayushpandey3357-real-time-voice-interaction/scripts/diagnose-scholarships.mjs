// ============================================================================
// ASK JUNO — scholarship catalogue diagnosis
// ============================================================================
// Reads the live /api/scholarships response (the same route the conversational
// results screen calls), reports its shape and counts, then runs the real
// client-side mapping and ranking for the example counselling profile.
//
//   npm run check:scholarships -- http://localhost:3001
//   npm run check:scholarships -- https://askjuno-api.onrender.com
//
// No credentials or tokens are printed. The route is public, like the results
// screen. Exit code 1 only when the route itself fails; an empty catalogue or
// zero matched cards is reported as a warning so the full diagnosis is visible.
// ============================================================================
import { createServer } from 'vite';

const TIMEOUT_MS = 120000;
const rawBase = (process.argv[2] || process.env.API_BASE_URL || process.env.VITE_API_BASE_URL || 'http://localhost:3001').trim();
const base = rawBase.replace(/\/+$/, '');

const exampleProfile = {
  destination: 'Abroad',
  location: 'United States, United Kingdom, Canada, Germany',
  preferredCountries: ['United States', 'United Kingdom', 'Canada', 'Germany'],
  level: "Master's",
  course: 'Engineering',
  specialization: 'AI',
  budget: 2000000,
  budgetCurrency: 'INR',
  totalBudget: 4000000,
  needsScholarship: true,
  scholarshipAnswered: true,
  marks: 78,
  studentName: 'Example profile',
  services: ['scholarship'],
  servicesCompleted: true,
  preferredIntake: 'Next academic year',
  countryPriorities: ['Affordable education'],
  profileFitAnswers: {
    qualification: "Bachelor's",
    academicScore: '78%',
    workExperience: '',
    priorities: 'Affordable education',
    englishProficiency: 'IELTS — 7.0',
  },
};

function pct(value, total) {
  return total > 0 ? `${Math.round((value / total) * 100)}%` : '0%';
}

const vite = await createServer({
  configFile: false,
  appType: 'custom',
  logLevel: 'silent',
  server: { middlewareMode: true },
});

try {
  const { mapScholarshipRecord } = await vite.ssrLoadModule('/src/lib/scholarshipService.ts');
  const { rankCatalogueScholarships } = await vite.ssrLoadModule('/src/lib/counsellingResults.ts');

  console.log(`GET ${base}/api/scholarships\n`);
  let response;
  try {
    response = await fetch(`${base}/api/scholarships`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    console.error(`Request failed: ${error.message}`);
    process.exitCode = 1;
    process.exit(1);
  }
  const text = await response.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  console.log(`HTTP ${response.status}`);
  if (!body) {
    console.error(`Response is not JSON: ${text.slice(0, 300)}`);
    process.exitCode = 1;
    process.exit(1);
  }
  console.log(JSON.stringify({
    success: body.success,
    available: body.available,
    providerConfigured: body.providerConfigured,
    providerAvailable: body.providerAvailable,
    degraded: body.degraded,
    code: body.code || null,
    error: body.error || null,
    records: Array.isArray(body.scholarships) ? body.scholarships.length : null,
  }, null, 2));

  if (!response.ok || body.success === false) {
    console.error('\nThe route did not return a usable catalogue. Fix the provider or server configuration before testing matching.');
    process.exitCode = 1;
    process.exit(1);
  }

  const records = Array.isArray(body.scholarships) ? body.scholarships : [];
  const byDestination = records.reduce((counts, record) => {
    const key = record.forAbroad ? 'abroad' : 'india';
    counts[key] = (counts[key] || 0) + 1;
    return counts;
  }, {});
  const byCountry = records.reduce((counts, record) => {
    const key = String(record.countrySlug || record.country_slug || 'not listed').trim().toLowerCase();
    counts[key] = (counts[key] || 0) + 1;
    return counts;
  }, {});
  const missingEligibility = records.filter(
    (record) => !String(record.eligibility || '').trim() || /see official page/i.test(String(record.eligibility || '')),
  ).length;
  const expired = records.filter((record) => {
    const time = Date.parse(String(record.deadline || ''));
    return Number.isFinite(time) && time < Date.now();
  }).length;

  console.log('\nCatalogue shape');
  console.log(`  total records:        ${records.length}`);
  console.log(`  forAbroad true/false: ${byDestination.abroad || 0} / ${byDestination.india || 0}`);
  console.log(`  missing eligibility:  ${missingEligibility} (${pct(missingEligibility, records.length)})`);
  console.log(`  parsed past deadline: ${expired}`);
  console.log('  by country slug:     ', Object.entries(byCountry).map(([slug, count]) => `${slug}=${count}`).join(', ') || 'none');

  if (records.length > 0) {
    console.log('\nFirst records as the client receives them');
    for (const record of records.slice(0, 5)) {
      console.log(`  - ${record.name || '(no name)'} | ${record.source || '(no provider)'} | forAbroad=${record.forAbroad} | country=${record.countrySlug || record.country_slug || 'not listed'} | deadline=${record.deadline || 'not listed'}`);
      console.log(`    eligibility: ${String(record.eligibility || '').slice(0, 180) || '(empty)'}`);
    }
  }

  const rows = records.map(mapScholarshipRecord);
  const cards = rankCatalogueScholarships(rows, exampleProfile, new Date());
  const relaxed = cards.length > 0
    ? []
    : rankCatalogueScholarships(rows, exampleProfile, new Date(), { relaxDestination: true, relaxLevel: true });

  console.log('\nExample profile');
  console.log('  destination Abroad · USA, UK, Canada, Germany · Master\'s · Engineering / AI · scholarship required');
  console.log(`  matched cards: ${cards.length}`);
  for (const card of cards) {
    console.log(`  - ${card.scholarship.name} | ${card.scholarship.provider} | ${card.countryLabel} | ${card.scholarship.amount} | ${card.scholarship.deadline} | ${card.tierLabel}`);
    console.log(`    ${card.scholarship.link || '(no official link)'}`);
  }
  if (cards.length === 0) {
    console.warn(`\nWARNING: ${records.length} live records were returned but none matched. ${relaxed.length} would appear in the relaxed "other live awards" view.`);
  }
} finally {
  await vite.close();
}
