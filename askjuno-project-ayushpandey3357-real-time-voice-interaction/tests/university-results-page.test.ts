import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

// Node strips TypeScript but does not transform JSX; use Vite's SSR loader,
// matching the existing component tests.
const vite = await createServer({
  configFile: false,
  appType: 'custom',
  logLevel: 'silent',
  server: { middlewareMode: true },
});

test.after(async () => {
  await vite.close();
});

const PROFILE = {
  destination: 'Abroad',
  location: 'Canada',
  preferredCountries: ['Canada'],
  level: 'MBA',
  course: 'Management',
  specialization: 'Finance',
  budget: 2000000,
  budgetCurrency: 'INR',
  needsScholarship: false,
  marks: 80,
  accommodation: 'College hostel',
  studentName: 'Asha Rao',
  studentEmail: '',
  phone: '',
  services: [],
  profileFitAnswers: {
    qualification: 'B.Tech',
    academicScore: '80%',
    workExperience: '',
    priorities: 'Better university rankings',
    englishProficiency: '',
  },
};

async function render(profile: Record<string, unknown>): Promise<string> {
  const { UniversityResultsPage } = await vite.ssrLoadModule('/src/components/UniversityResultsPage.tsx');
  return renderToStaticMarkup(createElement(UniversityResultsPage, {
    profile,
    role: 'student',
    onEditAnswers: () => {},
    onStartSignup: () => {},
    saved: new Set<string>(),
    onToggleSave: () => {},
    compareIds: [],
    compareColleges: {},
    onToggleCompare: () => {},
    onClearCompare: () => {},
  }));
}

function sortSelect(html: string): string {
  return (html.match(/<select[^>]*>[\s\S]*?<\/select>/g) || [])
    .find((select) => select.includes('ranking_asc')) || '';
}

test('university results default to ranking order when the saved priority asks for it', async () => {
  const html = await render({ ...PROFILE, countryPriorities: ['Better university rankings'] });
  const select = sortSelect(html);
  assert.match(select, /<option value="ranking_asc" selected="">University ranking \(best first\)<\/option>/);
  assert.match(html, /Ordered by the live published university ranking/);
});

test('other priorities keep the existing name order as the default', async () => {
  const html = await render({
    ...PROFILE,
    countryPriorities: ['Affordable education'],
    profileFitAnswers: { ...PROFILE.profileFitAnswers, priorities: 'Affordable education' },
  });
  const select = sortSelect(html);
  assert.match(select, /<option value="name" selected="">University name \(A–Z\)<\/option>/);
  assert.doesNotMatch(html, /Ordered by the live published university ranking/);
});
