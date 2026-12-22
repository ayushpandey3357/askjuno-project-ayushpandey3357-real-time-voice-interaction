import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

// Node strips TypeScript but does not transform JSX. Use Vite's SSR module
// loader (already part of the project) to load and render the real components.
const vite = await createServer({
  configFile: false,
  appType: 'custom',
  logLevel: 'silent',
  server: { middlewareMode: true },
});

const { ScholarshipsView } = await vite.ssrLoadModule('/src/components/Scholarships.tsx');
const { GuestScholarshipsCard } = await vite.ssrLoadModule('/src/components/GuestExplore.tsx');
const { RichCardView } = await vite.ssrLoadModule('/src/components/ChatCards.tsx');
const { buildFundingOverviewCard } = await vite.ssrLoadModule('/src/lib/valueFirst.ts');
const {
  clearScholarshipsCache,
  performScholarshipLoad,
  SCHOLARSHIPS_DEGRADED_NOTICE,
  SCHOLARSHIPS_EMPTY_MESSAGE,
  SCHOLARSHIPS_PROVIDER_UNAVAILABLE_MESSAGE,
  SCHOLARSHIPS_UNAVAILABLE_MESSAGE,
} = await vite.ssrLoadModule('/src/lib/scholarshipService.ts');

test.after(async () => {
  await vite.close();
});

const scholarship = {
  id: 'sch-1',
  name: 'QA Scholarship',
  provider: 'Test Source',
  amount: 'INR 10,000',
  eligibility: 'Good academic record',
  deadline: '31 Mar 2027',
  link: 'https://example.org/apply',
  forAbroad: false,
  verified: true,
};

const readyResult = { scholarships: [scholarship], error: '', notice: '', status: 'ready' };
const emptyResult = { scholarships: [], error: '', notice: '', status: 'empty' };
const unavailableResult = {
  scholarships: [],
  error: SCHOLARSHIPS_UNAVAILABLE_MESSAGE,
  notice: '',
  status: 'unavailable',
};
const providerUnavailableResult = {
  scholarships: [],
  error: SCHOLARSHIPS_PROVIDER_UNAVAILABLE_MESSAGE,
  notice: '',
  status: 'provider_unavailable',
};
const degradedResult = {
  scholarships: [scholarship],
  error: '',
  notice: SCHOLARSHIPS_DEGRADED_NOTICE,
  status: 'degraded',
};

const view = (result: unknown, loading = false) => ({ loading, result });

function renderScholarships(result: unknown, loading = false) {
  return renderToStaticMarkup(createElement(ScholarshipsView, {
    view: view(result, loading),
    destination: 'Both',
    onRetry: () => {},
  }));
}

function renderGuestCard(result: unknown, loading = false) {
  return renderToStaticMarkup(createElement(GuestScholarshipsCard, {
    view: view(result, loading),
    destination: 'Both',
    existingAccount: false,
    onStartSignup: () => {},
    onRetry: () => {},
  }));
}

const views = [
  ['ScholarshipsView', renderScholarships],
  ['GuestScholarshipsCard', renderGuestCard],
] as const;

test('successful response renders scholarship information in both scholarship views', () => {
  for (const [name, render] of views) {
    const markup = render(readyResult);
    assert.match(markup, /QA Scholarship/, name);
    if (name === 'ScholarshipsView') assert.match(markup, /Test Source/, name);
    assert.match(markup, /INR 10,000/, name);
    assert.match(markup, /Good academic record/, name);
    assert.doesNotMatch(markup, new RegExp(SCHOLARSHIPS_EMPTY_MESSAGE), name);
    assert.doesNotMatch(markup, new RegExp(SCHOLARSHIPS_UNAVAILABLE_MESSAGE), name);
  }
});

test('legitimate empty response shows the preference empty message and no outage message', () => {
  for (const [name, render] of views) {
    const markup = render(emptyResult);
    assert.match(markup, new RegExp(SCHOLARSHIPS_EMPTY_MESSAGE), name);
    assert.doesNotMatch(markup, new RegExp(SCHOLARSHIPS_UNAVAILABLE_MESSAGE), name);
    assert.doesNotMatch(markup, new RegExp(SCHOLARSHIPS_PROVIDER_UNAVAILABLE_MESSAGE), name);
    assert.doesNotMatch(markup, /QA Scholarship/, name);
  }
});

test('database outage shows the service message and Retry, with no empty-results message', () => {
  for (const [name, render] of views) {
    const markup = render(unavailableResult);
    assert.match(markup, new RegExp(SCHOLARSHIPS_UNAVAILABLE_MESSAGE), name);
    assert.match(markup, />Retry</, name);
    assert.doesNotMatch(markup, new RegExp(SCHOLARSHIPS_EMPTY_MESSAGE), name);
    assert.doesNotMatch(markup, new RegExp(SCHOLARSHIPS_DEGRADED_NOTICE), name);
  }
});

test('provider outage shows the provider message and no fabricated scholarships', () => {
  for (const [name, render] of views) {
    const markup = render(providerUnavailableResult);
    assert.match(markup, new RegExp(SCHOLARSHIPS_PROVIDER_UNAVAILABLE_MESSAGE), name);
    assert.match(markup, />Retry</, name);
    assert.doesNotMatch(markup, new RegExp(SCHOLARSHIPS_EMPTY_MESSAGE), name);
    assert.doesNotMatch(markup, /QA Scholarship/, name);
    assert.doesNotMatch(markup, /INR 10,000/, name);
  }
});

test('degraded response shows cached scholarships and the live-data notice', () => {
  for (const [name, render] of views) {
    const markup = render(degradedResult);
    assert.match(markup, /QA Scholarship/, name);
    assert.match(markup, new RegExp(SCHOLARSHIPS_DEGRADED_NOTICE), name);
    assert.doesNotMatch(markup, new RegExp(SCHOLARSHIPS_EMPTY_MESSAGE), name);
    assert.doesNotMatch(markup, new RegExp(SCHOLARSHIPS_UNAVAILABLE_MESSAGE), name);
  }
});

function collectText(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(collectText).join('');
  if (node && typeof node === 'object' && 'props' in node) {
    return collectText((node as { props?: { children?: unknown } }).props?.children);
  }
  return '';
}

function findButton(node: unknown, label: string): { props: { onClick?: () => void } } | null {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findButton(child, label);
      if (found) return found;
    }
    return null;
  }
  const element = node as { type?: unknown; props?: { children?: unknown } };
  if (element.type === 'button' && collectText(element.props?.children).trim() === label) {
    return element as { props: { onClick?: () => void } };
  }
  return findButton(element.props?.children, label);
}

test('clicking Retry requests fresh data, shows loading, and clears the old error after success', async () => {
  const elements = [
    ['ScholarshipsView', (props: { view: unknown; onRetry: () => void }) => ScholarshipsView({
      view: props.view as never,
      destination: 'Both',
      onRetry: props.onRetry,
    })],
    ['GuestScholarshipsCard', (props: { view: unknown; onRetry: () => void }) => GuestScholarshipsCard({
      view: props.view as never,
      destination: 'Both',
      existingAccount: false,
      onStartSignup: () => {},
      onRetry: props.onRetry,
    })],
  ] as const;

  for (const [name, renderElement] of elements) {
    clearScholarshipsCache();
    let currentView = view(unavailableResult);
    const setView = (updater: ((state: typeof currentView) => typeof currentView) | typeof currentView) => {
      currentView = typeof updater === 'function' ? updater(currentView) : updater;
    };
    const calls: Array<boolean | undefined> = [];
    let resolveLoad: ((result: unknown) => void) | null = null;
    const loader = (options?: { force?: boolean }) => {
      calls.push(options?.force);
      return new Promise<unknown>((resolve) => { resolveLoad = resolve; });
    };
    let retryPromise: Promise<void> | null = null;
    const onRetry = () => {
      retryPromise = performScholarshipLoad(true, setView as never, loader as never);
    };

    const tree = renderElement({ view: currentView, onRetry });
    const retryButton = findButton(tree, 'Retry');
    assert.ok(retryButton, `${name} must render a Retry button`);
    assert.equal(typeof retryButton.props.onClick, 'function', name);
    retryButton.props.onClick?.();

    assert.equal(calls.length, 1, `${name} Retry must call the loader once`);
    assert.equal(calls[0], true, `${name} Retry must force a fresh request`);
    assert.equal(currentView.loading, true, `${name} must show loading during Retry`);
    const loadingMarkup = renderToStaticMarkup(createElement(name === 'ScholarshipsView' ? ScholarshipsView : GuestScholarshipsCard, {
      view: currentView as never,
      destination: 'Both',
      existingAccount: false,
      onStartSignup: () => {},
      onRetry,
    } as never));
    assert.match(loadingMarkup, /Loading scholarships/, name);
    assert.doesNotMatch(loadingMarkup, new RegExp(SCHOLARSHIPS_UNAVAILABLE_MESSAGE), name);

    resolveLoad?.(readyResult);
    await retryPromise;
    assert.equal(currentView.loading, false, name);
    assert.equal(currentView.result.status, 'ready', name);
    const successMarkup = renderToStaticMarkup(createElement(name === 'ScholarshipsView' ? ScholarshipsView : GuestScholarshipsCard, {
      view: currentView as never,
      destination: 'Both',
      existingAccount: false,
      onStartSignup: () => {},
      onRetry,
    } as never));
    assert.match(successMarkup, /QA Scholarship/, name);
    assert.doesNotMatch(successMarkup, new RegExp(SCHOLARSHIPS_UNAVAILABLE_MESSAGE), name);
  }
});

const fundingProfile = { destination: 'Both', location: '' } as never;

test('funding cards suppress empty scholarship text during outages and keep cached rows', () => {
  const outageCard = buildFundingOverviewCard('scholarships', fundingProfile, [], {
    hideEmptyScholarship: true,
  });
  const outageMarkup = renderToStaticMarkup(createElement(RichCardView, { card: outageCard }));
  assert.doesNotMatch(outageMarkup, /No scholarship records are available/i);
  assert.match(outageMarkup, /Relevant Scholarships/);

  const emptyCard = buildFundingOverviewCard('scholarships', fundingProfile, [], {
    emptyScholarshipMessage: SCHOLARSHIPS_EMPTY_MESSAGE,
  });
  const emptyMarkup = renderToStaticMarkup(createElement(RichCardView, { card: emptyCard }));
  assert.match(emptyMarkup, new RegExp(SCHOLARSHIPS_EMPTY_MESSAGE));

  const cachedCard = buildFundingOverviewCard('scholarships', fundingProfile, [scholarship], {
    hideEmptyScholarship: true,
  });
  const cachedMarkup = renderToStaticMarkup(createElement(RichCardView, { card: cachedCard }));
  assert.match(cachedMarkup, /QA Scholarship/);
  assert.doesNotMatch(cachedMarkup, /No scholarship records are available/i);
});
