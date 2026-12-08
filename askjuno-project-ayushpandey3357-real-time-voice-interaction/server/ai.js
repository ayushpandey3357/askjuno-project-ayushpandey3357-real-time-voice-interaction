// ============================================================================
// ASK JUNO — optional AI wording layer
// ============================================================================
//
// The rupee figures are produced by the app's destination cost table and are
// passed in as facts. The model may only phrase the short read that sits under
// those figures; any reply quoting a number that was not supplied is discarded
// so the UI falls back to its deterministic copy.
//
// Without OPENAI_API_KEY (or AI_API_KEY) this stays disabled and costs nothing.
// ============================================================================

const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const CACHE_MAX = 200;
const DAILY_LIMIT = Number(process.env.AI_DAILY_LIMIT) || 300;
// One client must not be able to drain the day's cap on the owner's key.
const IP_LIMIT = Number(process.env.AI_IP_LIMIT) || 8;
const IP_WINDOW_MS = 60 * 60 * 1000;
const IP_MAX_TRACKED = 2000;
const MODEL = process.env.OPENAI_MODEL || 'gpt-4o-mini';
const BASE_URL = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
const TIMEOUT_MS = 8000;

const cache = new Map();
const ipHits = new Map();
let dayStamp = '';
let dayCount = 0;

export function aiEnabled() {
  return Boolean(process.env.OPENAI_API_KEY || process.env.AI_API_KEY);
}

function apiKey() {
  return process.env.OPENAI_API_KEY || process.env.AI_API_KEY || '';
}

function pruneIpHits(now) {
  for (const [ip, entry] of ipHits) {
    if (entry.resetAt <= now) ipHits.delete(ip);
  }
}

/**
 * Small per-client window so a single caller cannot spend the whole day's
 * allowance. Kept in memory: this is a cost guard, not an auth boundary, and
 * an unknown client (no address) is refused rather than sharing one bucket.
 */
function takeIpSlot(clientKey) {
  if (!clientKey) return false;
  const now = Date.now();
  const entry = ipHits.get(clientKey);
  if (!entry || entry.resetAt <= now) {
    if (ipHits.size >= IP_MAX_TRACKED) pruneIpHits(now);
    if (ipHits.size >= IP_MAX_TRACKED) ipHits.clear();
    ipHits.set(clientKey, { count: 1, resetAt: now + IP_WINDOW_MS });
    return true;
  }
  if (entry.count >= IP_LIMIT) return false;
  entry.count += 1;
  return true;
}

function takeDailySlot() {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== dayStamp) {
    dayStamp = today;
    dayCount = 0;
  }
  if (dayCount >= DAILY_LIMIT) return false;
  dayCount += 1;
  return true;
}

function number(value, min, max) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return null;
  return Math.min(max, Math.max(min, parsed));
}

const SYSTEM_PROMPT =
  'You are Juno, a warm, factual education counsellor for Indian students and parents. ' +
  'Write 2–3 short sentences (maximum 70 words) explaining what the student’s stated budget means for the destination. ' +
  'Use ONLY the figures supplied in the request — never invent a fee, university, deadline or scholarship name. ' +
  'If the budget is below the destination floor, say plainly that a scholarship, education loan, or a lower-cost destination would be needed. ' +
  'Say that the figures are illustrative. No lists, no headings, no markdown, no promises of admission, visa or funding.';

/** Every र amount mentioned must be one of the supplied lakh figures. */
function numbersAreGrounded(text, lakhFigures) {
  const mentioned = [...text.matchAll(/(\d+(?:\.\d+)?)\s*lakh/gi)].map((match) => Number(match[1]));
  if (mentioned.length === 0) return true;
  return mentioned.every((value) =>
    lakhFigures.some((allowed) => Math.abs(allowed - value) <= 0.5),
  );
}

function sanitizeText(text) {
  return text
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .replace(/^["'\s]+|["'\s]+$/g, '')
    .trim();
}

/**
 * Ask the model for a short, personalised read of the student's budget.
 * Returns null whenever the model is unavailable, over quota (daily cap or
 * this client's window), or produced numbers that were not supplied.
 */
export async function buildBudgetNarrative(facts, clientKey = '') {
  // No key: never called, never counted against any limit.
  if (!aiEnabled()) return null;

  const budgetINR = number(facts.budgetINR, 0, 1000000000);
  const floorINR = number(facts.floorINR, 0, 1000000000);
  const ceilingINR = number(facts.ceilingINR, 0, 1000000000);
  if (!budgetINR || !floorINR) return null;

  const country = typeof facts.country === 'string' ? facts.country.slice(0, 40) : '';
  const level = typeof facts.level === 'string' ? facts.level.slice(0, 30) : '';
  const course = typeof facts.course === 'string' ? facts.course.slice(0, 60) : '';
  const tuitionLakh = Array.isArray(facts.tuitionLakh) ? facts.tuitionLakh.slice(0, 2).map(Number) : [];
  const livingLakh = Array.isArray(facts.livingLakh) ? facts.livingLakh.slice(0, 2).map(Number) : [];

  const key = [country, budgetINR, floorINR, level, course].join('|');
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.text;

  const lakhFigures = [
    budgetINR / 100000,
    floorINR / 100000,
    ceilingINR / 100000,
    ...tuitionLakh.filter(Number.isFinite),
    ...livingLakh.filter(Number.isFinite),
  ];

  if (!takeIpSlot(clientKey)) return null;
  if (!takeDailySlot()) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(`${BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey()}`,
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: MODEL,
        temperature: 0.3,
        max_tokens: 200,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          {
            role: 'user',
            content: JSON.stringify({
              destination: country,
              programme: [level, course].filter(Boolean).join(' · '),
              statedBudgetINR: budgetINR,
              typicalTuitionLakhPerYear: tuitionLakh,
              typicalLivingLakhPerYear: livingLakh,
              typicalTotalFloorLakhPerYear: floorINR / 100000,
              typicalTotalCeilingLakhPerYear: ceilingINR / 100000,
            }),
          },
        ],
      }),
    });

    if (!response.ok) {
      console.warn('[ai] budget-advice unavailable:', response.status);
      return null;
    }
    const data = await response.json();
    const raw = data?.choices?.[0]?.message?.content;
    if (typeof raw !== 'string') return null;

    const text = sanitizeText(raw);
    if (!text || text.length > 420 || !numbersAreGrounded(text, lakhFigures)) return null;

    if (cache.size >= CACHE_MAX) cache.clear();
    cache.set(key, { text, at: Date.now() });
    return text;
  } catch (error) {
    console.warn('[ai] budget-advice failed:', error.message);
    return null;
  } finally {
    clearTimeout(timer);
  }
}
