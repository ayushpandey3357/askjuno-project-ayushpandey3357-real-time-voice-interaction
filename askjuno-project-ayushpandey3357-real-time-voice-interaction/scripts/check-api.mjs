// ============================================================================
// ASK JUNO — API check
// ============================================================================
// Calls a running API (local or Render) and reports whether the routes the
// page needs answer. Use it before redeploying the Vercel site.
//
//   npm run check:api -- https://askjuno-api.onrender.com
//   npm run check:api -- https://askjuno-api.onrender.com --origin https://askjuno.vercel.app
//   npm run check:api -- https://askjuno-api.onrender.com --email me@example.com --password secret123
//
// Checks:
//   1. GET  /api/health        must answer { ok: true }
//   2. GET  /api/scholarships  must answer a list of scholarships
//   3. POST /api/auth/login    must answer as the sign-in route
//      Without --email/--password it sends a wrong sign-in on purpose and
//      accepts the 400/401 answer, which proves the route is live.
//   With --origin it also reports the CORS header the browser will need.
//
// Exit code 0 when every check passes, 1 when one fails.
// ============================================================================

// A free Render instance can take a minute to wake, and the first database
// query can be slow too, so allow two minutes per call.
const TIMEOUT_MS = 120000;

function parseArgs(argv) {
  const args = { base: '', origin: '', email: '', password: '' };
  const rest = [...argv];
  while (rest.length > 0) {
    const item = rest.shift();
    if (item === '--origin') args.origin = rest.shift() ?? '';
    else if (item === '--email') args.email = rest.shift() ?? '';
    else if (item === '--password') args.password = rest.shift() ?? '';
    else if (!args.base) args.base = item;
  }
  if (!args.base) {
    console.error('Usage: node scripts/check-api.mjs <api-url> [--origin <site-url>] [--email <email> --password <password>]');
    process.exit(2);
  }
  if (!/^https?:\/\//i.test(args.base)) args.base = `https://${args.base}`;
  args.base = args.base.replace(/\/+$/, '');
  return args;
}

const results = [];

function record(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`);
}

async function request(method, path, { body, origin } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (origin) headers.Origin = origin;
  const started = Date.now();
  const res = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { res, json, text, ms: Date.now() - started };
}

function seconds(ms) {
  return `${(ms / 1000).toFixed(1)}s`;
}

const { base, origin, email, password } = parseArgs(process.argv.slice(2));
console.log(`Checking ${base}\n`);

// 1. Health -----------------------------------------------------------------
try {
  const { res, json, text, ms } = await request('GET', '/api/health', { origin });
  if (res.status !== 200 || !json || json.ok !== true) {
    record('GET /api/health', false, `HTTP ${res.status} in ${seconds(ms)}: ${text.slice(0, 200)}`);
  } else {
    record('GET /api/health', true, `HTTP 200 in ${seconds(ms)}, email mode "${json.mode}", portal ${json.portal ?? 'unknown'}`);
  }
  if (origin) {
    const allowed = res.headers.get('access-control-allow-origin');
    if (allowed === origin) record('CORS header', true, `${origin} is allowed`);
    else record('CORS header', false, `origin ${origin} is not allowed (header: ${allowed ?? 'missing'}). Add it to CORS_ORIGIN on the API.`);
  }
} catch (error) {
  record('GET /api/health', false, `no answer: ${error.message}. Is the service up, or still waking after a sleep?`);
}

// 2. Scholarships -----------------------------------------------------------
try {
  const { res, json, text, ms } = await request('GET', '/api/scholarships', { origin });
  const list = json?.scholarships;
  if (res.status !== 200 || !Array.isArray(list)) {
    record('GET /api/scholarships', false, `HTTP ${res.status} in ${seconds(ms)}: ${text.slice(0, 200)}`);
  } else {
    const sample = list.slice(0, 3).map((row) => row.name).filter(Boolean).join('; ');
    record(
      'GET /api/scholarships',
      list.length > 0,
      list.length > 0 ? `${list.length} rows in ${seconds(ms)}${sample ? ` — ${sample}` : ''}` : 'route answers but the list is empty. Run the seed, or set the engine values.',
    );
  }
} catch (error) {
  record('GET /api/scholarships', false, `no answer: ${error.message}`);
}

// 3. Sign-in ----------------------------------------------------------------
try {
  const useReal = Boolean(email && password);
  const body = useReal ? { email, password } : { email: 'check-api@example.invalid', password: 'not-a-real-password' };
  const { res, json, text, ms } = await request('POST', '/api/auth/login', { body, origin });
  if (!json || typeof json.success !== 'boolean') {
    record('POST /api/auth/login', false, `HTTP ${res.status} in ${seconds(ms)}, not a JSON answer: ${text.slice(0, 200)}`);
  } else if (useReal) {
    if (res.status === 200 && json.success === true && json.token) {
      record('POST /api/auth/login', true, `signed in as ${json.user?.email ?? email} in ${seconds(ms)}`);
    } else {
      record('POST /api/auth/login', false, `HTTP ${res.status}: ${json.error ?? 'no token returned'}`);
    }
  } else if (res.status === 400 || res.status === 401) {
    record('POST /api/auth/login', true, `route is live (rejected the test sign-in with HTTP ${res.status}, as expected)`);
  } else {
    record('POST /api/auth/login', false, `unexpected answer HTTP ${res.status}: ${text.slice(0, 200)}`);
  }
  if (!useReal) console.log('      Give --email and --password to test a real sign-in.');
} catch (error) {
  record('POST /api/auth/login', false, `no answer: ${error.message}`);
}

// Summary -------------------------------------------------------------------
const failed = results.filter((item) => !item.ok);
console.log('');
if (failed.length === 0) {
  console.log(`All ${results.length} checks passed. The API is ready for the Vercel redeploy.`);
  process.exit(0);
}
console.log(`${failed.length} of ${results.length} checks failed. Fix these before you redeploy Vercel.`);
process.exit(1);
