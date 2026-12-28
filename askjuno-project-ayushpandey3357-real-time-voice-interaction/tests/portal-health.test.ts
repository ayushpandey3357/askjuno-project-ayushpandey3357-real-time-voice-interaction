import test from 'node:test';
import assert from 'node:assert/strict';

const FAKE_ID = 'cli_health_test';
const FAKE_SECRET = 'sec_health_test';

async function loadPortal(tag: string, env: Record<string, string>) {
  for (const [key, value] of Object.entries(env)) process.env[key] = value;
  const mod = await import(`../server/portal.js?${tag}`);
  mod.resetPortalStateForTests();
  return mod;
}

test('portal health reports missing configuration without exposing values', async () => {
  const portal = await loadPortal('missing-config', {
    MEETUNIVERSITY_API_URL: 'https://cp.meetuniversity.com/api',
    MEETUNIVERSITY_CLIENT_ID: '',
    MEETUNIVERSITY_CLIENT_SECRET: '',
    MEETUNIVERSITY_TIMEOUT_MS: '2000',
  });
  assert.equal(portal.portalEnabled(), false);
  const status = portal.portalConfigStatus();
  assert.equal(status.configured, false);
  assert.deepEqual(status.missing, ['client_id', 'client_secret']);
  const health = await portal.portalHealth();
  assert.equal(health.state, 'missing_configuration');
  assert.equal(health.configured, false);
  assert.equal(JSON.stringify(health).includes('cli_health_test'), false);
});

test('portal health reports a successful connection without exposing secrets', async () => {
  const portal = await loadPortal('connected', {
    MEETUNIVERSITY_API_URL: 'https://example.test',
    MEETUNIVERSITY_CLIENT_ID: FAKE_ID,
    MEETUNIVERSITY_CLIENT_SECRET: FAKE_SECRET,
    MEETUNIVERSITY_TIMEOUT_MS: '2000',
  });
  const requests: string[] = [];
  globalThis.fetch = (async (input: any) => {
    const url = new URL(String(input));
    requests.push(url.pathname);
    if (url.pathname.endsWith('/auth/token')) {
      return new Response(JSON.stringify({ access_token: 'tok_health_secret', expires_in: 3600 }), { status: 200 });
    }
    if (url.pathname.endsWith('/lookups/stats')) {
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    }
    return new Response(JSON.stringify({ items: [] }), { status: 200 });
  }) as any;

  const health = await portal.portalHealth();
  assert.equal(health.state, 'connected');
  assert.equal(health.configured, true);
  assert.equal(health.upstreamStatus, 200);
  assert.ok(requests.some((path) => path.endsWith('/auth/token')));
  assert.ok(requests.some((path) => path.endsWith('/lookups/stats')));
  const text = JSON.stringify(health);
  assert.equal(text.includes(FAKE_ID), false);
  assert.equal(text.includes(FAKE_SECRET), false);
  assert.equal(text.includes('tok_health_secret'), false);

  // Second call uses the short health cache.
  const before = requests.length;
  const cached = await portal.portalHealth();
  assert.equal(cached.state, 'connected');
  assert.equal(cached.cached, true);
  assert.equal(requests.length, before);
});

test('portal health reports an authentication failure', async () => {
  const portal = await loadPortal('auth-failed', {
    MEETUNIVERSITY_API_URL: 'https://example.test',
    MEETUNIVERSITY_CLIENT_ID: FAKE_ID,
    MEETUNIVERSITY_CLIENT_SECRET: FAKE_SECRET,
    MEETUNIVERSITY_TIMEOUT_MS: '2000',
  });
  globalThis.fetch = (async (input: any) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/auth/token')) {
      return new Response(JSON.stringify({ error: 'invalid_client', error_description: 'bad secret' }), { status: 401 });
    }
    return new Response(JSON.stringify({ items: [] }), { status: 200 });
  }) as any;

  const health = await portal.portalHealth();
  assert.equal(health.state, 'auth_failed');
  assert.equal(health.configured, true);
  assert.equal(health.upstreamStatus, 401);
  const text = JSON.stringify(health);
  assert.equal(text.includes(FAKE_SECRET), false);
  assert.equal(text.includes('bad secret'), false);
});

test('portal health reports API unavailable on network and server failures', async () => {
  const portal = await loadPortal('unavailable', {
    MEETUNIVERSITY_API_URL: 'https://example.test',
    MEETUNIVERSITY_CLIENT_ID: FAKE_ID,
    MEETUNIVERSITY_CLIENT_SECRET: FAKE_SECRET,
    MEETUNIVERSITY_TIMEOUT_MS: '2000',
  });

  globalThis.fetch = (async () => {
    throw new Error('connect ECONNREFUSED secret-host');
  }) as any;
  const network = await portal.portalHealth({ force: true });
  assert.equal(network.state, 'api_unavailable');
  assert.equal(JSON.stringify(network).includes('secret-host'), false);

  globalThis.fetch = (async (input: any) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/auth/token')) {
      return new Response(JSON.stringify({ access_token: 'tok_health_ok', expires_in: 3600 }), { status: 200 });
    }
    return new Response(JSON.stringify({ error: 'upstream_down' }), { status: 500 });
  }) as any;
  const serverError = await portal.portalHealth({ force: true });
  assert.equal(serverError.state, 'api_unavailable');
  assert.equal(serverError.upstreamStatus, 500);
});
