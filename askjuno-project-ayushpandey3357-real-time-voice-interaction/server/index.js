// ============================================================================
// ASK JUNO — backend API server
// ============================================================================
//
// Express API serving authentication, student profile, persistent journey,
// colleges, scholarships, applications, documents and reports. All data is
// persisted via Prisma on PostgreSQL. Credentials and secrets
// live only here on the backend (env vars), never in the frontend bundle.
// ============================================================================
import 'dotenv/config';
import { Prisma } from '@prisma/client';
import express from 'express';
import multer from 'multer';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { randomBytes, createHmac, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { prisma } from './db.js';
import { hashPassword, verifyPassword, signToken, requireAuth, verifyToken, isValidEmail } from './auth.js';
import { recommend } from './catalog.js';
import { fetchPortalColleges, fetchPortalCollegesWithMeta, portalEnabled, portalConfigStatus, portalHealth, resolveCollegeById, searchPortal, suggestPortal, fetchPortalUniversitiesPage, fetchPortalUniversityById, fetchPortalCourseById, fetchLookup, displayUniversityName, fetchCountryFitData, fetchPortalUniversityResults, derivePortalProgrammeRequirements } from './portal.js';
import { fetchFxRates } from './fx.js';
import { deliverReportEmail, deliverConversationPdf, deliverAuthEmail, buildReportCSV } from './mailer.js';
import { defaultAccountState, mergeAccountState, normalizeAccountState } from './account-state.js';
import { aiEnabled, buildBudgetNarrative } from './ai.js';
import { fetchLiveScholarships, SCHOLARSHIPS_CACHE_TTL_MS, FIND_SCHOLARSHIP_TTL_MS, findScholarshipEnabled } from './scholarships.js';
import {
  ScholarshipEngineError,
  scholarshipEngineEnabled,
  getScholarshipCountries,
  getScholarshipCountry,
  submitScholarshipReport,
  verifyEngineAdmin,
  isAskJunoScholarshipAdmin,
  getScholarshipAdminSummary,
  getScholarshipReports,
  deleteScholarshipReport,
} from './services/scholarshipEngine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Uploads need a writable directory. Set UPLOAD_DIR when the API runs on a host
// with a mounted disk; on serverless hosts only /tmp is writable and it does
// not survive a cold start (use object storage for durable uploads).
const UPLOAD_DIR = process.env.UPLOAD_DIR
  ? path.resolve(process.env.UPLOAD_DIR)
  : process.env.VERCEL
    ? path.join(os.tmpdir(), 'askjuno-uploads')
    : path.join(__dirname, 'uploads');
try {
  if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });
} catch (error) {
  console.warn(`[uploads] cannot use ${UPLOAD_DIR}: ${error.message}`);
}

const PORT = Number(process.env.PORT) || 3001;
const EMAIL_MODE = (process.env.EMAIL_MODE || 'mock').toLowerCase();

const app = express();
app.disable('x-powered-by');

// CORS for split deployments (frontend on Vercel, API on another host). Set
// CORS_ORIGIN to a comma-separated allowlist of browser origins. With it unset
// the API answers same-origin requests only, which is what local development
// through the Vite proxy needs.
const ALLOWED_ORIGINS = (process.env.CORS_ORIGIN || '')
  .split(',')
  .map((origin) => origin.trim().replace(/\/+$/, ''))
  .filter(Boolean);

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Max-Age', '600');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

app.use(express.json({ limit: '5mb' }));

// Wrap async handlers so rejections reach the error middleware reliably.
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// ---------------------------------------------------------------------------
// Guest search limit (3 free searches for unauthenticated users)
// ---------------------------------------------------------------------------
const GUEST_SEARCH_LIMIT = 3;
const GUEST_COOKIE_NAME = 'askjuno_guest';
function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  for (const part of header.split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const idx = trimmed.indexOf('=');
    if (idx < 0) continue;
    const key = trimmed.slice(0, idx).trim();
    const value = trimmed.slice(idx + 1).trim();
    try { out[key] = decodeURIComponent(value); } catch { out[key] = value; }
  }
  return out;
}
function isValidGuestId(id) {
  return typeof id === 'string' && /^[a-f0-9]{64}$/.test(id);
}
function guestCookieSecret() {
  return process.env.JWT_SECRET || 'askjuno-guest-cookie-secret';
}
function signGuestId(id) {
  return createHmac('sha256', guestCookieSecret()).update(id).digest('hex');
}
function makeGuestCookieValue(id) {
  return `${id}.${signGuestId(id)}`;
}
function verifyGuestCookieValue(value) {
  if (typeof value !== 'string') return null;
  const idx = value.lastIndexOf('.');
  if (idx < 0) return null;
  const id = value.slice(0, idx);
  const sig = value.slice(idx + 1);
  if (!isValidGuestId(id)) return null;
  const expected = signGuestId(id);
  if (sig.length !== expected.length) return null;
  try {
    if (!timingSafeEqual(Buffer.from(sig, 'hex'), Buffer.from(expected, 'hex'))) return null;
  } catch {
    return null;
  }
  return id;
}
function getOrCreateGuestId(req, res) {
  const cookies = parseCookies(req);
  const verified = verifyGuestCookieValue(cookies[GUEST_COOKIE_NAME]);
  if (verified) return verified;
  const id = randomBytes(32).toString('hex');
  res.cookie(GUEST_COOKIE_NAME, makeGuestCookieValue(id), {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 365 * 24 * 60 * 60 * 1000,
    secure: process.env.NODE_ENV === 'production',
  });
  return id;
}
async function ensureGuestRow(id) {
  let row = await prisma.guestSearchUsage.findUnique({ where: { id } });
  if (!row) {
    row = await prisma.guestSearchUsage.create({ data: { id, searchCount: 0 } });
  }
  return row;
}
function authenticatedUser(req) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return null;
  try { return verifyToken(token); } catch { return null; }
}
function guestSearchGuard(shouldCount) {
  return async (req, res, next) => {
    const payload = authenticatedUser(req);
    if (payload) { req.user = { id: payload.sub, email: payload.email, name: payload.name }; return next(); }
    const guestId = getOrCreateGuestId(req, res);
    let row;
    try {
      row = await ensureGuestRow(guestId);
    } catch (error) {
      // Keep search working if the guest counter table is unavailable; the
      // limit is enforced again once the database is reachable.
      console.warn('[guest-search] counter unavailable:', error?.message || error);
      return next();
    }
    const used = row.searchCount || 0;
    if (used >= GUEST_SEARCH_LIMIT) {
      return res.status(429).json({
        success: false,
        error: "You've used your 3 free searches. Please log in or create an account to continue.",
        requiresAuth: true,
        searchesUsed: used,
        searchLimit: GUEST_SEARCH_LIMIT,
      });
    }
    if (shouldCount(req)) {
      const originalJson = res.json.bind(res);
      res.json = async (body) => {
        const isSuccessfulSearchResponse =
          !body || typeof body !== 'object' || Array.isArray(body)
            ? true
            : body.success !== false && body.available !== false && body.enabled !== false;
        if (res.statusCode >= 200 && res.statusCode < 400 && isSuccessfulSearchResponse) {
          try {
            const updated = await prisma.guestSearchUsage.update({
              where: { id: guestId },
              data: { searchCount: { increment: 1 } },
            });
            const nextCount = updated.searchCount;
            if (body && typeof body === 'object' && !Array.isArray(body)) {
              body.searchesUsed = nextCount;
              body.searchLimit = GUEST_SEARCH_LIMIT;
            }
          } catch (error) {
            console.warn('[guest-search] counter update failed:', error?.message || error);
          }
        }
        return originalJson(body);
      };
    }
    next();
  };
}

// Prisma interactive transactions default to a 5 second limit. The hosted
// database (Neon) can take 1-2 seconds per query, so a sign-up that writes the
// user, profile, preferences, progress and saved colleges needs more time.
// Without this, the transaction closes mid-write and sign-up fails with a 500.
const TX_OPTIONS = { maxWait: 15000, timeout: 60000 };

function nullableText(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function nullableNumber(value) {
  if (value === '' || value == null) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

async function syncAccountSnapshot(tx, userId, state) {
  const p = state.profile;
  const profileData = {};
  const profileFields = [
    ['phone', 'phone', 'text'],
    ['highestQualification', 'academicQualification', 'text'],
    ['examinationName', 'examName', 'text'],
    ['marks', 'marks', 'number'],
    ['percentage', 'marks', 'number'],
    ['passingYear', 'passingYear', 'text'],
    ['entranceExam', 'examName', 'text'],
    ['entranceScore', 'entranceScore', 'number'],
  ];
  for (const [field, source, kind] of profileFields) {
    if (!Object.hasOwn(p, source)) continue;
    const value = p[source];
    profileData[field] = kind === 'text'
      ? nullableText(value)
      : nullableNumber(value);
  }
  await tx.studentProfile.upsert({
    where: { user_id: userId },
    update: profileData,
    create: { user_id: userId, ...profileData },
  });

  const preferenceMap = {
    destination: p.destination,
    preferredCountry: p.destination === 'Abroad' || p.destination === 'Both' ? p.location : undefined,
    preferredCity: p.destination === 'India' ? p.location : undefined,
    programmeLevel: p.level,
    preferredCourse: p.course,
    annualTuitionBudget: nullableNumber(p.budget),
    totalBudget: nullableNumber(p.totalBudget),
    accommodationType: p.accommodation,
    accommodationBudget: nullableNumber(p.hostelBudget),
    services: Array.isArray(p.services) ? p.services.join(',') : undefined,
    needsScholarship: p.needsScholarship,
  };
  const preferences = {};
  for (const [field, value] of Object.entries(preferenceMap)) {
    if (value !== undefined) {
      preferences[field] = ['annualTuitionBudget', 'totalBudget', 'accommodationBudget'].includes(field)
        ? value
        : field === 'needsScholarship' ? Boolean(value) : nullableText(value);
    }
  }
  await tx.admissionPreferences.upsert({
    where: { user_id: userId },
    update: preferences,
    create: { user_id: userId, ...preferences },
  });

  const savedIds = [...new Set(state.savedCollegeIds)];
  await tx.savedCollege.deleteMany({
    where: savedIds.length
      ? { user_id: userId, collegeId: { notIn: savedIds } }
      : { user_id: userId },
  });
  for (const collegeId of savedIds) {
    await tx.savedCollege.upsert({
      where: { user_id_collegeId: { user_id: userId, collegeId } },
      update: {},
      create: {
        user_id: userId,
        collegeId,
        collegeName: collegeId,
        location: '',
      },
    });
  }
}

async function loadAccountState(userId) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) return null;
  const stored = await prisma.accountState.findUnique({ where: { user_id: userId } });
  let state;
  try {
    state = stored
      ? normalizeAccountState(JSON.parse(stored.stateJson), user.role)
      : defaultAccountState(user.role);
  } catch {
    throw new Error('Saved account data could not be read. Contact support before changing it.');
  }

  const [profile, preferences, saved, recommendations, documents] = await Promise.all([
    prisma.studentProfile.findUnique({ where: { user_id: userId } }),
    prisma.admissionPreferences.findUnique({ where: { user_id: userId } }),
    prisma.savedCollege.findMany({ where: { user_id: userId }, orderBy: { savedAt: 'asc' } }),
    prisma.collegeRecommendation.findMany({ where: { user_id: userId }, orderBy: { createdAt: 'asc' } }),
    prisma.academicDocument.findMany({ where: { user_id: userId }, orderBy: { createdAt: 'asc' } }),
  ]);
  const mergedDocuments = new Map(
    state.documentMetadata.map((document) => [`${document.name}:${document.type}`, document]),
  );
  for (const document of documents) {
    const metadata = {
      name: document.documentName,
      type: document.documentType,
      createdAt: document.createdAt.toISOString(),
    };
    mergedDocuments.set(`${metadata.name}:${metadata.type}`, metadata);
  }
  const normalized = normalizeAccountState({
    ...state,
    profile: {
      ...state.profile,
      ...(user.role === 'parent'
        ? { parentName: user.fullName }
        : { studentName: state.profile.studentName || user.fullName }),
      phone: profile?.phone || '',
      academicQualification: profile?.highestQualification || '',
      examName: profile?.examinationName || '',
      marks: profile?.marks ?? '',
      passingYear: profile?.passingYear || '',
      entranceScore: profile?.entranceScore ?? '',
      destination: preferences?.destination || '',
      location: preferences?.preferredCountry || preferences?.preferredState || preferences?.preferredCity || '',
      level: preferences?.programmeLevel || '',
      course: preferences?.preferredCourse || '',
      budget: preferences?.annualTuitionBudget ?? '',
      totalBudget: preferences?.totalBudget ?? '',
      hostelBudget: preferences?.accommodationBudget ?? '',
      accommodation: preferences?.accommodationType || '',
      services: preferences?.services ? preferences.services.split(',').filter(Boolean) : [],
      needsScholarship: preferences?.needsScholarship ?? false,
    },
    savedCollegeIds: saved.map((item) => item.collegeId),
    recommendationIds: [...new Set([
      ...state.recommendationIds,
      ...recommendations.map((item) => item.collegeId),
    ])],
    documentMetadata: [...mergedDocuments.values()],
  }, user.role);
  await prisma.accountState.upsert({
    where: { user_id: userId },
    update: { stateJson: JSON.stringify(normalized) },
    create: { user_id: userId, stateJson: JSON.stringify(normalized) },
  });
  return normalized;
}

// ---------------------------------------------------------------------------
// File upload config (documents / scorecards)
// ---------------------------------------------------------------------------
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const safe = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, `${Date.now()}-${safe}`);
  },
});
const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok = [
      'application/pdf',
      'image/png',
      'image/jpeg',
      'image/jpg',
    ].includes(file.mimetype);
    cb(ok ? null : new Error('Only PDF, PNG or JPEG files are allowed.'), ok);
  },
});

// ---------------------------------------------------------------------------
// Health
// ---------------------------------------------------------------------------
app.get('/api/health', wrap(async (req, res) => {
  const config = portalConfigStatus();
  const body = {
    ok: true,
    mode: EMAIL_MODE,
    time: new Date().toISOString(),
    portal: portalEnabled() ? 'configured' : 'disabled',
    portalStatus: config.configured ? 'configured' : 'missing_configuration',
    ...(config.configured ? {} : { portalMissing: config.missing }),
  };
  // ?deep=1 also checks authentication and API reachability. Default health
  // stays fast and never calls MeetUniversity.
  if (req.query.deep === '1') {
    body.portalDiagnostics = await portalHealth();
  }
  res.json(body);
}));

// Deep portal diagnosis: distinguishes missing configuration, authentication
// failure, API unavailable and a successful connection. No secrets are returned.
app.get('/api/health/portal', wrap(async (_req, res) => {
  const diagnosis = await portalHealth();
  res.json({
    ok: true,
    time: new Date().toISOString(),
    portal: portalEnabled() ? 'configured' : 'disabled',
    ...diagnosis,
  });
}));

// ---------------------------------------------------------------------------
// AUTH
// ---------------------------------------------------------------------------
app.post('/api/auth/register', wrap(async (req, res) => {
  const { fullName, email, password, role, accountState } = req.body || {};
  if (!fullName || !fullName.trim()) return res.status(400).json({ success: false, error: 'Full name is required.' });
  if (!isValidEmail(email)) return res.status(400).json({ success: false, error: 'A valid email address is required.' });
  if (!password || password.length < 6) return res.status(400).json({ success: false, error: 'Password must be at least 6 characters.' });
  if (role != null && !['student', 'parent'].includes(role)) return res.status(400).json({ success: false, error: 'Choose a student or parent account perspective.' });

  const existing = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
  if (existing) return res.status(409).json({ success: false, error: 'An account with this email already exists.' });

  const state = normalizeAccountState(accountState, role || 'student');
  if (role) state.role = role;
  const passwordHash = await hashPassword(password);
  let user;
  try {
    user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          fullName: fullName.trim(),
          email: email.trim().toLowerCase(),
          passwordHash,
          role: state.role,
          profile: { create: {} },
          preferences: { create: {} },
          progress: { create: { currentStep: 'destination', completedSteps: '', journeyStatus: 'in_progress' } },
          accountState: { create: { stateJson: JSON.stringify(state) } },
        },
      });
      await syncAccountSnapshot(tx, created.id, state);
      return created;
    }, TX_OPTIONS);
  } catch (error) {
    // Two sign-ups with the same email at the same moment: the unique index
    // rejects the second one. Answer 409 instead of a generic server error.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return res.status(409).json({ success: false, error: 'An account with this email already exists.' });
    }
    throw error;
  }

  // Verification token + email.
  const token = randomBytes(32).toString('hex');
  await prisma.authToken.create({
    data: { user_id: user.id, token, purpose: 'verify_email', expiresAt: new Date(Date.now() + 7 * 86400000) },
  });
  const verificationEmail = await sendVerificationEmail(user, token);

  const jwt = signToken(user);
  res.status(201).json({
    success: true,
    token: jwt,
    user: publicUser(user),
    accountState: state,
    // False when the real email could not be sent (the account still exists).
    emailSent: verificationEmail.sent,
    // In mock mode, surface the verification token so the flow is testable
    // without real email. Not included in real (resend/smtp) mode.
    verificationToken: EMAIL_MODE === 'mock' ? token : undefined,
  });
}));

app.post('/api/auth/login', wrap(async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !String(email).trim()) return res.status(400).json({ success: false, error: 'Email address is required.' });
  if (!isValidEmail(email)) return res.status(400).json({ success: false, error: 'Please enter a valid email address.' });
  if (!password) return res.status(400).json({ success: false, error: 'Password is required.' });
  const user = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
  if (!user || !(await verifyPassword(password, user.passwordHash))) {
    return res.status(401).json({ success: false, error: 'Invalid email or password.' });
  }
  const jwt = signToken(user);
  const accountState = await loadAccountState(user.id);
  res.json({ success: true, token: jwt, user: publicUser(user), accountState });
}));

app.post('/api/auth/logout', (_req, res) => {
  res.json({ success: true });
});

app.get('/api/auth/me', requireAuth, wrap(async (req, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.user.id },
    include: { profile: true, preferences: true, progress: true },
  });
  if (!user) return res.status(404).json({ success: false, error: 'User not found.' });
  const accountState = await loadAccountState(user.id);
  res.json({ success: true, user: publicUser(user), profile: user.profile, preferences: user.preferences, progress: user.progress, accountState });
}));

app.get('/api/account/state', requireAuth, wrap(async (req, res) => {
  const state = await loadAccountState(req.user.id);
  if (!state) return res.status(404).json({ success: false, error: 'User not found.' });
  res.json({ success: true, state });
}));

app.put('/api/account/state', requireAuth, wrap(async (req, res) => {
  const state = normalizeAccountState(req.body?.state);
  const encoded = JSON.stringify(state);
  if (Buffer.byteLength(encoded, 'utf8') > 4_000_000) {
    return res.status(413).json({ success: false, error: 'Saved account data is too large. Remove older conversation or reports and try again.' });
  }
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: req.user.id }, data: { role: state.role } });
    await tx.accountState.upsert({
      where: { user_id: req.user.id },
      update: { stateJson: encoded },
      create: { user_id: req.user.id, stateJson: encoded },
    });
    await syncAccountSnapshot(tx, req.user.id, state);
  }, TX_OPTIONS);
  res.json({ success: true, state });
}));

app.post('/api/account/state/merge', requireAuth, wrap(async (req, res) => {
  const current = await loadAccountState(req.user.id);
  if (!current) return res.status(404).json({ success: false, error: 'User not found.' });
  const merged = mergeAccountState(current, req.body?.state);
  const encoded = JSON.stringify(merged);
  if (Buffer.byteLength(encoded, 'utf8') > 4_000_000) {
    return res.status(413).json({ success: false, error: 'Merged account data is too large. Remove older conversation or reports and try again.' });
  }
  await prisma.$transaction(async (tx) => {
    await tx.accountState.upsert({
      where: { user_id: req.user.id },
      update: { stateJson: encoded },
      create: { user_id: req.user.id, stateJson: encoded },
    });
    await syncAccountSnapshot(tx, req.user.id, merged);
  }, TX_OPTIONS);
  res.json({ success: true, state: merged });
}));

app.put('/api/account/compared-colleges', requireAuth, wrap(async (req, res) => {
  const current = await loadAccountState(req.user.id);
  if (!current) return res.status(404).json({ success: false, error: 'User not found.' });
  const comparedCollegeIds = normalizeAccountState({
    comparedCollegeIds: req.body?.ids,
  }).comparedCollegeIds;
  const state = normalizeAccountState({ ...current, comparedCollegeIds }, current.role);
  await prisma.accountState.update({
    where: { user_id: req.user.id },
    data: { stateJson: JSON.stringify(state) },
  });
  res.json({ success: true, state });
}));

app.post('/api/auth/verify-email', wrap(async (req, res) => {
  const { token } = req.body || {};
  if (!token) return res.status(400).json({ success: false, error: 'Verification token is required.' });
  const record = await prisma.authToken.findUnique({ where: { token } });
  if (!record || record.purpose !== 'verify_email' || record.used || record.expiresAt < new Date()) {
    return res.status(400).json({ success: false, error: 'Invalid or expired verification token.' });
  }
  await prisma.$transaction([
    prisma.authToken.update({ where: { id: record.id }, data: { used: true } }),
    prisma.user.update({ where: { id: record.user_id }, data: { isVerified: true } }),
  ]);
  res.json({ success: true, message: 'Email verified successfully.' });
}));

app.post('/api/auth/forgot-password', wrap(async (req, res) => {
  const { email } = req.body || {};
  if (!isValidEmail(email)) return res.status(400).json({ success: false, error: 'A valid email address is required.' });
  const user = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
  // Always respond OK to avoid leaking which emails exist.
  if (user) {
    const token = randomBytes(32).toString('hex');
    await prisma.authToken.create({
      data: { user_id: user.id, token, purpose: 'reset_password', expiresAt: new Date(Date.now() + 60 * 60000) },
    });
    const resetEmail = await sendResetEmail(user, token);
    return res.json({
      success: true,
      message: 'If an account exists for that email, a reset link has been sent.',
      emailSent: resetEmail.sent,
      resetToken: EMAIL_MODE === 'mock' ? token : undefined,
    });
  }
  res.json({ success: true, message: 'If an account exists for that email, a reset link has been sent.' });
}));

app.post('/api/auth/reset-password', wrap(async (req, res) => {
  const { token, newPassword } = req.body || {};
  if (!token) return res.status(400).json({ success: false, error: 'Reset token is required.' });
  if (!newPassword || newPassword.length < 6) return res.status(400).json({ success: false, error: 'Password must be at least 6 characters.' });
  const record = await prisma.authToken.findUnique({ where: { token } });
  if (!record || record.purpose !== 'reset_password' || record.used || record.expiresAt < new Date()) {
    return res.status(400).json({ success: false, error: 'Invalid or expired reset token.' });
  }
  const passwordHash = await hashPassword(newPassword);
  await prisma.$transaction([
    prisma.authToken.update({ where: { id: record.id }, data: { used: true } }),
    prisma.user.update({ where: { id: record.user_id }, data: { passwordHash } }),
  ]);
  res.json({ success: true, message: 'Password reset successfully. Please log in.' });
}));

function publicUser(user) {
  return {
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    profileImage: user.profileImage,
    isVerified: user.isVerified,
    createdAt: user.createdAt,
    role: user.role === 'parent' ? 'parent' : 'student',
  };
}

// Account emails (sign-up verification, password reset). Real modes send through
// mailer.deliverAuthEmail (Resend or SMTP). A send failure is logged and never
// blocks sign-up or leaks whether an account exists; callers get { sent }.
function authEmailHtml(heading, body, url, buttonLabel) {
  return `<!doctype html><html><body style="font-family:Inter,system-ui,sans-serif;color:#1f2937;line-height:1.6">
  <h2 style="color:#4f46e5">${heading}</h2>
  <p>${body}</p>
  <p><a href="${url}" style="display:inline-block;background:#4f46e5;color:#ffffff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600">${buttonLabel}</a></p>
  <p style="color:#6b7280;font-size:13px">If the button does not work, copy this link into your browser:<br>${url}</p>
  <p>— Ask Juno</p>
  </body></html>`;
}
async function sendAccountEmail({ user, subject, text, html, label, url }) {
  if (EMAIL_MODE === 'mock') {
    console.log(`[mock] ${label} for ${user.email}: ${url}`);
    return { sent: true, provider: 'mock' };
  }
  try {
    const info = await deliverAuthEmail({ to: user.email, subject, text, html });
    console.log(`[email] ${label} sent to ${user.email} via ${info.provider} (${info.messageId || 'no-id'})`);
    return { sent: true, provider: info.provider };
  } catch (error) {
    console.error(`[email] Could not send ${label} to ${user.email}: ${error.message}`);
    return { sent: false, error: error.message };
  }
}
async function sendVerificationEmail(user, token) {
  const url = `${getBaseUrl()}/verify-email?token=${encodeURIComponent(token)}`;
  const text = [
    `Hi ${user.fullName || 'there'},`,
    '',
    'Welcome to Ask Juno. Confirm your email address to verify your account:',
    url,
    '',
    'This link works for 7 days. If you did not create an account, you can ignore this email.',
    '',
    '— Ask Juno',
  ].join('\n');
  const html = authEmailHtml(
    'Confirm your email',
    `Hi ${user.fullName || 'there'}, welcome to Ask Juno. Confirm this email address to verify your account.`,
    url,
    'Verify my email',
  );
  return sendAccountEmail({ user, subject: 'Verify your email for Ask Juno', text, html, label: 'Verification email', url });
}
async function sendResetEmail(user, token) {
  const url = `${getBaseUrl()}/reset-password?token=${encodeURIComponent(token)}`;
  const text = [
    `Hi ${user.fullName || 'there'},`,
    '',
    'We received a request to reset your Ask Juno password. Open this link to choose a new password:',
    url,
    '',
    'This link works for 1 hour. If you did not ask for a reset, ignore this email; your password stays the same.',
    '',
    '— Ask Juno',
  ].join('\n');
  const html = authEmailHtml(
    'Reset your password',
    `Hi ${user.fullName || 'there'}, we received a request to reset your Ask Juno password. This link works for 1 hour.`,
    url,
    'Choose a new password',
  );
  return sendAccountEmail({ user, subject: 'Reset your Ask Juno password', text, html, label: 'Password reset email', url });
}
// Base URL for links in emails. Set APP_BASE_URL on the host; otherwise the
// first allowed CORS origin (the Vercel site) is used; locally, localhost.
const APP_BASE_URL = (process.env.APP_BASE_URL || ALLOWED_ORIGINS[0] || '').replace(/\/+$/, '');
function getBaseUrl() {
  return APP_BASE_URL || `http://localhost:${PORT}`;
}

// ---------------------------------------------------------------------------
// PROFILE
// ---------------------------------------------------------------------------
app.get('/api/profile', requireAuth, wrap(async (req, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.user.id },
    include: { profile: true, preferences: true, progress: true },
  });
  if (!user) return res.status(404).json({ success: false, error: 'User not found.' });
  res.json({ success: true, profile: user.profile, preferences: user.preferences, progress: user.progress });
}));

app.put('/api/profile', requireAuth, wrap(async (req, res) => {
  const b = req.body || {};
  const has = (key) => Object.prototype.hasOwnProperty.call(b, key);
  // Partial update: only change fields present in the request so a small update
  // (like the chat saving marks) never clears phone or qualification.
  const data = {};
  for (const field of ['phone', 'highestQualification', 'examinationName', 'passingYear', 'entranceExam']) {
    if (has(field)) data[field] = b[field] != null ? String(b[field]) : null;
  }
  for (const field of ['marks', 'percentage', 'cgpa', 'entranceScore']) {
    if (has(field)) data[field] = b[field] != null && b[field] !== '' ? Number(b[field]) : null;
  }
  const profile = await prisma.studentProfile.upsert({
    where: { user_id: req.user.id },
    update: data,
    create: { user_id: req.user.id, ...data },
  });
  if (b.profileImage !== undefined) {
    await prisma.user.update({ where: { id: req.user.id }, data: { profileImage: b.profileImage } });
  }
  res.json({ success: true, profile });
}));

app.put('/api/preferences', requireAuth, wrap(async (req, res) => {
  const b = req.body || {};
  // Only touch fields present in the request. Chat updates a subset of the
  // preferences and must not erase country/city fields saved on the profile page.
  const has = (key) => Object.prototype.hasOwnProperty.call(b, key);
  const data = {};
  for (const field of ['destination', 'preferredCountry', 'preferredState', 'preferredCity', 'nationality', 'programmeLevel', 'preferredCourse', 'accommodationType']) {
    if (has(field)) data[field] = b[field] != null ? String(b[field]) : null;
  }
  for (const field of ['annualTuitionBudget', 'totalBudget', 'accommodationBudget']) {
    if (has(field)) data[field] = b[field] != null && b[field] !== '' ? Number(b[field]) : null;
  }
  if (has('services')) data.services = b.services != null ? (Array.isArray(b.services) ? b.services.join(',') : String(b.services)) : null;
  if (has('needsScholarship')) data.needsScholarship = Boolean(b.needsScholarship);
  const preferences = await prisma.admissionPreferences.upsert({
    where: { user_id: req.user.id },
    update: data,
    create: { user_id: req.user.id, ...data },
  });
  res.json({ success: true, preferences });
}));

// ---------------------------------------------------------------------------
// JOURNEY (persistent progress)
// ---------------------------------------------------------------------------
const JOURNEY_STEPS = [
  'destination', 'location', 'programme', 'course', 'scorecard',
  'budget', 'accommodation', 'services', 'colleges', 'comparison',
  'scholarships', 'guidance',
];

app.get('/api/journey', requireAuth, wrap(async (req, res) => {
  const progress = await prisma.admissionProgress.findUnique({ where: { user_id: req.user.id } });
  const preferences = await prisma.admissionPreferences.findUnique({ where: { user_id: req.user.id } });
  const profile = await prisma.studentProfile.findUnique({ where: { user_id: req.user.id } });
  res.json({
    success: true,
    progress: progress || { currentStep: 'destination', completedSteps: '', journeyStatus: 'in_progress' },
    preferences: preferences,
    profile: profile,
    steps: JOURNEY_STEPS,
  });
}));

app.post('/api/journey/save', requireAuth, wrap(async (req, res) => {
  const { currentStep, completedSteps, journeyStatus } = req.body || {};
  // Merge completed steps (dedupe, keep order).
  const existing = await prisma.admissionProgress.findUnique({ where: { user_id: req.user.id } });
  const prevCompleted = existing?.completedSteps ? existing.completedSteps.split(',').filter(Boolean) : [];
  const incoming = (completedSteps || '').split(',').filter(Boolean);
  const merged = [...new Set([...prevCompleted, ...incoming])];
  const progress = await prisma.admissionProgress.upsert({
    where: { user_id: req.user.id },
    update: {
      currentStep: currentStep || existing?.currentStep || 'destination',
      completedSteps: merged.join(','),
      journeyStatus: journeyStatus || existing?.journeyStatus || 'in_progress',
    },
    create: {
      user_id: req.user.id,
      currentStep: currentStep || 'destination',
      completedSteps: merged.join(','),
      journeyStatus: journeyStatus || 'in_progress',
    },
  });
  res.json({ success: true, progress });
}));

// ---------------------------------------------------------------------------
// COLLEGES
// ---------------------------------------------------------------------------
function buildProfileFromPreferences(prefs, profile) {
  return {
    destination: prefs?.destination || '',
    location: prefs?.preferredCountry || prefs?.preferredState || prefs?.preferredCity || '',
    level: prefs?.programmeLevel || '',
    course: prefs?.preferredCourse || '',
    budget: prefs?.annualTuitionBudget || 0,
    marks: profile?.marks != null ? profile.marks : 0,
    accommodation: prefs?.accommodationType || '',
  };
}


// MuCommissionSearchPortal proxy. Public like the catalogue: guests explore
// before signup. Portal credentials never leave the server.
app.get('/api/portal/colleges', guestSearchGuard(() => portalEnabled()), wrap(async (req, res) => {
  const clean = (value, max) =>
    typeof value === 'string' ? value.trim().slice(0, max) : '';
  const destination = clean(req.query.destination, 20);
  const profile = {
    destination: ['India', 'Abroad', 'Both'].includes(destination) ? destination : '',
    location: clean(req.query.location, 200),
    level: clean(req.query.level, 30),
    course: clean(req.query.course, 80),
    specialization: clean(req.query.specialization, 100),
  };

  if (!portalEnabled()) {
    return res.json({ success: true, enabled: false, items: [] });
  }

  try {
    const items = await fetchPortalColleges(profile);
    res.json({ success: true, enabled: true, items });
  } catch (error) {
    // The app must keep working when the portal is down: report no data.
    // No hardcoded catalogue fallback is used.
    console.warn('[portal] unavailable:', error.message);
    res.json({ success: true, enabled: true, available: false, items: [] });
  }
}));

app.get('/api/guest/search-status', wrap(async (req, res) => {
  const payload = authenticatedUser(req);
  if (payload) {
    return res.json({ success: true, authenticated: true, unlimited: true, searchesUsed: 0, searchLimit: GUEST_SEARCH_LIMIT });
  }
  const guestId = getOrCreateGuestId(req, res);
  let row;
  try {
    row = await ensureGuestRow(guestId);
  } catch (error) {
    // Keep the guest journey usable if the counter table is unavailable. The
    // search guard already fails open in the same situation, so status must
    // not turn a missing table into an HTTP 500.
    console.warn('[guest-search] status counter unavailable:', error?.message || error);
    return res.json({ success: true, authenticated: false, searchesUsed: 0, searchLimit: GUEST_SEARCH_LIMIT, requiresAuth: false });
  }
  const used = row.searchCount || 0;
  res.json({ success: true, authenticated: false, searchesUsed: used, searchLimit: GUEST_SEARCH_LIMIT, requiresAuth: used >= GUEST_SEARCH_LIMIT });
}));

// MeetUniversity proxy endpoints (credentials stay server-side).
app.get('/api/portal/search', guestSearchGuard((req) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  return Boolean(q);
}), wrap(async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 200) : '';
  if (!q) return res.json({ success: true, items: [] });
  const types = typeof req.query.types === 'string' ? req.query.types.trim().slice(0, 100) : undefined;
  const limit = Number(req.query.limit) || undefined;
  if (!portalEnabled()) return res.json({ success: true, enabled: false, items: [] });
  const data = await searchPortal(q, { types, limit }).catch(() => null);
  res.json({ success: true, enabled: true, ...(data || { items: [] }) });
}));

app.get('/api/portal/suggest', guestSearchGuard((req) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  return Boolean(q);
}), wrap(async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 200) : '';
  if (!q) return res.json({ success: true, items: [] });
  const type = typeof req.query.type === 'string' ? req.query.type.trim().slice(0, 50) : undefined;
  const limit = Number(req.query.limit) || undefined;
  if (!portalEnabled()) return res.json({ success: true, enabled: false, items: [] });
  const items = await suggestPortal(q, { type, limit }).catch(() => []);
  res.json({ success: true, enabled: true, items });
}));

// Server-side paginated university results for the questionnaire conclusion page.
// Reuses the same MeetUniversity client/credentials; the browser only receives
// one page and never the entire catalogue.
app.get('/api/portal/university-results', wrap(async (req, res) => {
  const clean = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
  if (!portalEnabled()) {
    return res.json({
      success: true,
      enabled: false,
      available: false,
      items: [],
      total: 0,
      page: 1,
      pageSize: 10,
      totalPages: 0,
      code: 'portal_not_configured',
      error: 'MeetUniversity is not configured, so live university results are unavailable.',
    });
  }
  const destination = clean(req.query.destination, 20);
  const profile = {
    destination: ['India', 'Abroad', 'Both'].includes(destination) ? destination : '',
    location: clean(req.query.location, 200),
    level: clean(req.query.level, 30),
    course: clean(req.query.course, 80),
    specialization: clean(req.query.specialization, 100),
  };
  const options = {
    country: clean(req.query.country, 100),
    programme: clean(req.query.programme, 120),
    tuitionMin: Number(req.query.tuitionMin) || undefined,
    tuitionMax: Number(req.query.tuitionMax) || undefined,
    sort: clean(req.query.sort, 30),
    page: Number(req.query.page) || 1,
    pageSize: Number(req.query.pageSize) || 10,
    globalDiscovery: clean(req.query.scope, 20) === 'global',
  };
  try {
    let fx = null;
    if (options.tuitionMin || options.tuitionMax || options.sort === 'tuition_asc' || options.sort === 'tuition_desc') {
      fx = await fetchFxRates();
      if (!fx?.available) {
        return res.status(503).json({
          success: false,
          code: 'fx_unavailable',
          error: 'Live exchange rates are unavailable, so tuition filters and tuition sorting cannot run. Retry or remove the tuition filter.',
        });
      }
    }
    const result = await fetchPortalUniversityResults(profile, { ...options, fxRates: fx?.rates || null });
    res.json({
      success: true,
      enabled: true,
      available: true,
      source: 'MeetUniversity',
      updatedAt: new Date().toISOString(),
      ...result,
    });
  } catch (error) {
    console.warn('[portal] university results unavailable:', error.message);
    const status = Number(error?.status) || 0;
    res.json({
      success: true,
      enabled: true,
      available: false,
      code: status === 401 || status === 403 ? 'portal_auth_failed' : 'portal_unavailable',
      items: [],
      total: 0,
      page: options.page,
      pageSize: options.pageSize,
      totalPages: 0,
      error: 'MeetUniversity is unavailable right now. Retry to load live university results.',
    });
  }
}));

// Programme requirement flags derived only from live API rows. Missing fields
// stay null so the onboarding engine uses general pathway rules.
app.get('/api/portal/programme-requirements', wrap(async (req, res) => {
  const clean = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
  if (!portalEnabled()) {
    return res.json({ success: true, enabled: false, available: false, requirements: null });
  }
  const destination = clean(req.query.destination, 20);
  const profile = {
    destination: ['India', 'Abroad', 'Both'].includes(destination) ? destination : '',
    location: clean(req.query.location, 200),
    level: clean(req.query.level, 30),
    course: clean(req.query.course, 80),
    specialization: clean(req.query.specialization, 100),
  };
  try {
    const colleges = await fetchPortalColleges(profile, { fullCourseDetails: true });
    res.json({
      success: true,
      enabled: true,
      available: true,
      source: 'MeetUniversity',
      requirements: derivePortalProgrammeRequirements(colleges),
    });
  } catch (error) {
    console.warn('[portal] programme requirements unavailable:', error.message);
    res.json({
      success: true,
      enabled: true,
      available: false,
      requirements: null,
      error: 'Programme requirement data is unavailable right now. General pathway questions are used.',
    });
  }
}));

app.get('/api/portal/universities', guestSearchGuard((req) => Boolean(typeof req.query.q === 'string' && req.query.q.trim())), wrap(async (req, res) => {
  if (!portalEnabled()) return res.json({ success: true, enabled: false, items: [] });
  const params = {};
  for (const key of ['q', 'country', 'partner', 'sort']) {
    if (typeof req.query[key] === 'string') params[key] = req.query[key].trim().slice(0, 200);
  }
  if (req.query.limit) params.limit = Number(req.query.limit);
  if (req.query.offset) params.offset = Number(req.query.offset);
  let data;
  try {
    data = await fetchPortalUniversitiesPage(params);
  } catch (error) {
    console.warn('[portal] universities unavailable:', error.message);
    return res.json({ success: true, enabled: true, available: false, items: [], total: 0 });
  }
  const rawItems = Array.isArray(data?.items) ? data.items : [];
  const items = rawItems.map((item) => (
    item && typeof item === 'object' ? { ...item, name: displayUniversityName(item) } : item
  ));
  const total = Number.isFinite(Number(data?.total)) ? Number(data.total) : rawItems.length;
  res.json({ success: true, enabled: true, items, total });
}));

app.get('/api/portal/universities/:id', wrap(async (req, res) => {
  if (!portalEnabled()) return res.status(503).json({ success: false, error: 'MeetUniversity not configured.', code: 'portal_not_configured' });
  const data = await fetchPortalUniversityById(req.params.id).catch(() => null);
  if (!data) return res.status(404).json({ success: false, error: 'University not found.' });
  res.json({ success: true, university: data });
}));

app.get('/api/portal/courses/:id', wrap(async (req, res) => {
  if (!portalEnabled()) return res.status(503).json({ success: false, error: 'MeetUniversity not configured.', code: 'portal_not_configured' });
  const data = await fetchPortalCourseById(req.params.id).catch(() => null);
  if (!data) return res.status(404).json({ success: false, error: 'Course not found.' });
  res.json({ success: true, course: data });
}));

app.get('/api/portal/lookups/:type', wrap(async (req, res) => {
  if (!portalEnabled()) return res.json({ success: true, enabled: false, items: [] });
  try {
    const data = await fetchLookup(req.params.type, { throwOnError: true });
    if (!data) return res.json({ success: true, enabled: true, items: [] });
    return res.json({ success: true, enabled: true, ...data });
  } catch (error) {
    console.warn('[portal] lookup unavailable:', error.message);
    return res.json({ success: true, enabled: true, available: false, items: [] });
  }
}));

// Live exchange rates (INR base) from open.er-api.com. No hardcoded rates.
app.get('/api/fx/rates', wrap(async (_req, res) => {
  const fx = await fetchFxRates();
  res.json({ success: true, ...fx });
}));

// Country-fit facts for the onboarding comparison screen. This route only
// aggregates existing MeetUniversity data and the live Scholarship Engine
// country summary; scoring stays in src/lib/countryRecommendation.ts.
app.get('/api/country-fit/data', wrap(async (req, res) => {
  const requested = typeof req.query.countries === 'string'
    ? req.query.countries.split(',').map((item) => item.trim()).filter(Boolean).slice(0, 20)
    : null;
  const level = typeof req.query.level === 'string' && req.query.level.trim()
    ? req.query.level.trim().slice(0, 40)
    : 'MBA';
  const course = typeof req.query.course === 'string' && req.query.course.trim()
    ? req.query.course.trim().slice(0, 80)
    : 'Management';
  if (!portalEnabled()) {
    return res.json({
      success: true,
      available: false,
      countries: [],
      fx: await fetchFxRates(),
      error: 'Information currently unavailable.',
    });
  }

  async function getScholarshipCounts() {
    if (!scholarshipEngineEnabled()) return null;
    try {
      const rows = await getScholarshipCountries();
      const counts = {};
      for (const row of Array.isArray(rows) ? rows : []) {
        const slug = String(row?.slug || row?.name || '').trim().toLowerCase().replace(/[-_]+/g, ' ');
        if (!slug) continue;
        if (Number.isFinite(Number(row?.totalScholarships))) counts[slug] = Number(row.totalScholarships);
      }
      return Object.keys(counts).length > 0 ? counts : null;
    } catch {
      return null;
    }
  }

  try {
    const [data, fx, scholarshipCounts] = await Promise.all([
      fetchCountryFitData({ countries: requested, level, course, scholarshipCounts: null }),
      fetchFxRates(),
      getScholarshipCounts(),
    ]);
    const withScholarships = data.map((entry) => {
      if (!scholarshipCounts) return entry;
      const keys = [
        String(entry.country || '').trim().toLowerCase(),
        String(entry.portalCountry || '').trim().toLowerCase(),
        ...(String(entry.country || '').toLowerCase() === 'usa' ? ['united states', 'united states of america', 'usa'] : []),
        ...(String(entry.country || '').toLowerCase() === 'uk' ? ['united kingdom', 'great britain', 'uk'] : []),
      ];
      const match = keys.map((key) => scholarshipCounts[key]).find((value) => Number.isFinite(value));
      return { ...entry, scholarships: Number.isFinite(match) ? { count: match } : entry.scholarships };
    });
    res.json({
      success: true,
      available: true,
      source: 'MeetUniversity',
      fx,
      updatedAt: new Date().toISOString(),
      countries: withScholarships,
    });
  } catch (error) {
    console.warn('[portal] country-fit data unavailable:', error.message);
    res.json({
      success: true,
      available: false,
      countries: [],
      fx: await fetchFxRates(),
      error: 'Information currently unavailable.',
    });
  }
}));

// Optional AI wording for the budget read. Every figure comes from the client's
// destination cost table; the model only phrases the sentence, and replies that
// quote a number we did not supply are discarded. No key -> no call, no cost.
app.post('/api/ai/budget-advice', wrap(async (req, res) => {
  if (!aiEnabled()) {
    return res.json({ success: true, available: false });
  }
  const clientKey = req.ip || req.socket?.remoteAddress || '';
  const text = await buildBudgetNarrative(req.body || {}, clientKey);
  res.json({ success: true, available: Boolean(text), ...(text ? { text } : {}) });
}));

app.get('/api/colleges/recommendations', requireAuth, wrap(async (req, res) => {
  const [prefs, profile, saved] = await Promise.all([
    prisma.admissionPreferences.findUnique({ where: { user_id: req.user.id } }),
    prisma.studentProfile.findUnique({ where: { user_id: req.user.id } }),
    prisma.savedCollege.findMany({ where: { user_id: req.user.id }, select: { collegeId: true } }),
  ]);
  const savedIds = new Set(saved.map((item) => item.collegeId));
  const prof = buildProfileFromPreferences(prefs, profile);
  // The saved/recommended view is a discovery surface, not a preferred-country
  // filter. Read the global catalogue so the student can explore every
  // supported destination; `recommend()` still ranks preferred countries first.
  const portalResult = await fetchPortalCollegesWithMeta(prof, { globalDiscovery: true }).catch((error) => {
    console.warn('[portal] recommendations fallback:', error.message);
    return { colleges: [], meta: null };
  });
  const portalColleges = portalResult.colleges;
  const recs = portalColleges.length ? recommend(portalColleges, prof) : [];
  const recommendationsStatus = portalColleges.length ? "ok" : "no-live-colleges";

  // Persist the newly generated recommendations (replace previous set for this user).
  if (recs.length > 0) {
    await prisma.collegeRecommendation.deleteMany({ where: { user_id: req.user.id } });
    await prisma.collegeRecommendation.createMany({
      data: recs.map((r) => ({
        user_id: req.user.id,
        collegeId: r.college.id,
        collegeName: r.college.name,
        location: `${r.college.city}, ${r.college.country}`,
        recommendationScore: r.score,
        recommendationCategory: r.risk,
        reasons: r.reasons.join(' | '),
      })),
    });
  }
  res.json({
    success: true,
    recommendations: recs.map((r) => ({
      ...r,
      saved: savedIds.has(r.college.id),
    })),
    count: recs.length,
    status: recommendationsStatus,
    message: recommendationsStatus === "ok" ? "" : "No live college records are available right now. Please try again later.",
    dataset: portalResult.meta
      ? { source: 'MeetUniversity', ...portalResult.meta }
      : null,
  });
}));

app.get('/api/colleges/saved', requireAuth, wrap(async (req, res) => {
  const saved = await prisma.savedCollege.findMany({ where: { user_id: req.user.id }, orderBy: { savedAt: 'desc' } });
  const colleges = await Promise.all(
    saved.map((s) => resolveCollegeById(s.collegeId))
  );
  res.json({
    success: true,
    saved: saved.map((s, i) => ({
      ...s,
      college: colleges[i] || null,
    })),
  });
}));

app.post('/api/colleges/save', requireAuth, wrap(async (req, res) => {
  const { collegeId } = req.body || {};
  const college = await resolveCollegeById(collegeId);
  if (!college) return res.status(404).json({ success: false, error: 'College not found.' });
  const saved = await prisma.savedCollege.upsert({
    where: { user_id_collegeId: { user_id: req.user.id, collegeId } },
    update: {},
    create: { user_id: req.user.id, collegeId, collegeName: college.name, location: `${college.city}, ${college.country}` },
  });
  res.json({ success: true, saved });
}));

app.delete('/api/colleges/save/:id', requireAuth, wrap(async (req, res) => {
  await prisma.savedCollege.deleteMany({ where: { id: req.params.id, user_id: req.user.id } });
  res.json({ success: true });
}));

app.post('/api/colleges/saved/:id/retry', requireAuth, wrap(async (req, res) => {
  const saved = await prisma.savedCollege.findFirst({ where: { id: req.params.id, user_id: req.user.id } });
  if (!saved) return res.status(404).json({ success: false, error: 'Saved college not found.' });
  const college = await resolveCollegeById(saved.collegeId);
  if (!college) {
    return res.status(503).json({
      success: false,
      error: 'University details currently unavailable.',
      code: 'university_details_unavailable',
      saved,
    });
  }
  await prisma.savedCollege.update({
    where: { id: saved.id },
    data: { collegeName: college.name, location: `${college.city}, ${college.country}` },
  });
  res.json({ success: true, college, saved: { ...saved, collegeName: college.name, location: `${college.city}, ${college.country}` } });
}));

app.get('/api/colleges/compare', requireAuth, wrap(async (req, res) => {
  const ids = String(req.query.ids || '').split(',').filter(Boolean).slice(0, 3);
  const resolved = await Promise.all(ids.map((id) => resolveCollegeById(id)));
  res.json({ success: true, colleges: resolved.filter(Boolean) });
}));

// ---------------------------------------------------------------------------
// SCHOLARSHIPS
// ---------------------------------------------------------------------------
// Live listings are copied into the catalogue so students can track them with
// the same ids as the seeded rows. Refreshed at most once per cache window
// (daily for FindScholarship.org, 6 hours for the Scholarship Engine).
// Rows are added and updated in bulk: the database is remote and one row per
// query would make the first request after a restart very slow.
let liveScholarshipsNextSyncAt = 0;
let liveScholarshipsFeed = { providerConfigured: false, providerAvailable: false, providerError: null, dataset: null };
let liveScholarshipsSyncPromise = null;
const SCHOLARSHIPS_SYNC_TTL_MS = findScholarshipEnabled() ? FIND_SCHOLARSHIP_TTL_MS : SCHOLARSHIPS_CACHE_TTL_MS;
const SCHOLARSHIPS_PROVIDER_RETRY_MS = 60_000;

async function runLiveScholarshipsSync() {
  if (Date.now() < liveScholarshipsNextSyncAt) return liveScholarshipsFeed;

  const feed = await fetchLiveScholarships();
  const rows = Array.isArray(feed?.rows) ? feed.rows : [];
  liveScholarshipsFeed = {
    providerConfigured: Boolean(feed?.providerConfigured),
    providerAvailable: Boolean(feed?.providerAvailable),
    providerError: feed?.providerError || null,
    dataset: feed?.dataset || null,
  };
  const degraded = liveScholarshipsFeed.providerConfigured && !liveScholarshipsFeed.providerAvailable;
  if (degraded) {
    console.warn('[scholarships] live provider unavailable:', liveScholarshipsFeed.providerError || 'unknown error');
  }
  // Retry a failed provider soon. An available provider that returns zero
  // rows is also retried sooner: that is usually a cold start or an upstream
  // blip, and caching it for six hours is what made the results screen look
  // permanently empty.
  const retrySoon = degraded
    || (liveScholarshipsFeed.providerAvailable && rows.length === 0);
  liveScholarshipsNextSyncAt = Date.now() + (retrySoon
    ? Math.min(SCHOLARSHIPS_SYNC_TTL_MS, SCHOLARSHIPS_PROVIDER_RETRY_MS)
    : SCHOLARSHIPS_SYNC_TTL_MS);

  if (rows.length === 0) return liveScholarshipsFeed;

  const existing = await prisma.scholarship.findMany({
    where: { name: { in: rows.map((row) => row.name) } },
  });
  const byName = new Map(existing.map((row) => [row.name, row]));

  const toCreate = rows.filter((row) => !byName.has(row.name));
  if (toCreate.length > 0) {
    await prisma.scholarship.createMany({ data: toCreate, skipDuplicates: true });
  }

  // Fill a missing destination country even when the row came from a different
  // provider earlier. Only a null country is written, so curated fields and
  // existing country values are never overwritten.
  const countryBackfill = rows.filter((row) => {
    const current = byName.get(row.name);
    return Boolean(row.countrySlug) && current && !current.countrySlug;
  });
  if (countryBackfill.length > 0) {
    await prisma.$executeRaw`
      UPDATE "Scholarship" AS s
      SET "countrySlug" = v."countrySlug"
      FROM (VALUES ${Prisma.join(countryBackfill.map((row) => Prisma.sql`(${row.name}::text, ${row.countrySlug}::text)`))})
        AS v(name, "countrySlug")
      WHERE s.name = v.name AND s."countrySlug" IS NULL
    `;
  }

  // Update changed rows from the same source only; never overwrite a curated
  // or hand-checked row with feed data.
  const changed = rows.filter((row) => {
    const current = byName.get(row.name);
    if (!current || current.source !== row.source) return false;
    return current.amount !== row.amount
      || current.eligibility !== row.eligibility
      || current.deadline !== row.deadline
      || current.applicationUrl !== row.applicationUrl
      || current.forAbroad !== row.forAbroad
      || current.verified !== row.verified
      || (current.countrySlug || null) !== (row.countrySlug || null);
  });
  if (changed.length > 0) {
    const source = changed[0].source;
    await prisma.$executeRaw`
      UPDATE "Scholarship" AS s
      SET "amount" = v.amount,
          "eligibility" = v.eligibility,
          "deadline" = v.deadline,
          "applicationUrl" = v."applicationUrl",
          "forAbroad" = v."forAbroad",
          "verified" = v.verified,
          "countrySlug" = v."countrySlug"
      FROM (VALUES ${Prisma.join(changed.map((row) => Prisma.sql`(${row.name}::text, ${row.amount}::text, ${row.eligibility}::text, ${row.deadline}::text, ${row.applicationUrl}::text, ${row.forAbroad}::boolean, ${row.verified}::boolean, ${row.countrySlug ?? null}::text)`))})
        AS v(name, amount, eligibility, deadline, "applicationUrl", "forAbroad", verified, "countrySlug")
      WHERE s.name = v.name AND s.source = ${source}
    `;
  }
  return liveScholarshipsFeed;
}

// Coalesce concurrent refreshes. The catalogue route can serve existing rows
// while this promise keeps running, so a slow provider crawl never blocks a
// page that already has usable data.
function syncLiveScholarships() {
  if (Date.now() < liveScholarshipsNextSyncAt) return Promise.resolve(liveScholarshipsFeed);
  if (liveScholarshipsSyncPromise) return liveScholarshipsSyncPromise;
  liveScholarshipsSyncPromise = runLiveScholarshipsSync().finally(() => {
    liveScholarshipsSyncPromise = null;
  });
  return liveScholarshipsSyncPromise;
}

app.get('/api/scholarships', guestSearchGuard((req) => Boolean(typeof req.query.q === 'string' && req.query.q.trim())), wrap(async (req, res) => {
  const { destination, q } = req.query;
  const where = {};
  if (destination === 'Abroad') where.forAbroad = true;
  else if (destination === 'India') where.forAbroad = false;

  let feed = liveScholarshipsFeed;
  let scholarships;
  try {
    scholarships = await prisma.scholarship.findMany({ where });
    if (scholarships.length === 0) {
      // No usable local rows: the first load must wait for the provider.
      feed = await syncLiveScholarships();
      scholarships = await prisma.scholarship.findMany({ where });
    } else if (Date.now() >= liveScholarshipsNextSyncAt) {
      // Stale-while-revalidate: give an already-warm provider a short window to
      // answer so tests and fast providers keep exact status metadata, but never
      // hold the page for a multi-page crawl. The refresh continues in the
      // background and updates the next request.
      const refresh = syncLiveScholarships().catch((error) => {
        console.warn('[scholarships] background refresh failed:', error?.message || error);
        return liveScholarshipsFeed;
      });
      await Promise.race([
        refresh,
        new Promise((resolve) => setTimeout(resolve, 75)),
      ]);
      feed = liveScholarshipsFeed;
      scholarships = await prisma.scholarship.findMany({ where });
    }
  } catch (error) {
    liveScholarshipsNextSyncAt = 0;
    console.error(
      '[scholarships] catalogue unavailable:',
      error?.code || error?.name || 'error',
      error?.meta ? JSON.stringify(error.meta) : '',
      error?.message || error,
    );
    return res.status(503).json({
      success: false,
      error: 'Scholarships are temporarily unavailable. Please try again later.',
      code: 'scholarships_unavailable',
      available: false,
      scholarships: [],
    });
  }

  let result = scholarships;
  if (q) {
    const ql = String(q).toLowerCase();
    result = result.filter((s) => s.name.toLowerCase().includes(ql) || s.eligibility.toLowerCase().includes(ql));
  }

  const providerConfigured = feed.providerConfigured;
  const providerAvailable = feed.providerAvailable;
  const degraded = providerConfigured && !providerAvailable;
  if (scholarships.length === 0 && degraded) {
    return res.status(503).json({
      success: false,
      error: 'Scholarships are temporarily unavailable. Please try again later.',
      code: 'scholarships_provider_unavailable',
      available: false,
      providerConfigured,
      providerAvailable,
      dataset: feed.dataset || null,
      scholarships: [],
    });
  }

  res.json({
    success: true,
    available: true,
    providerConfigured,
    providerAvailable,
    degraded,
    dataset: feed.dataset || null,
    scholarships: result,
  });
}));

app.get('/api/scholarships/tracked', requireAuth, wrap(async (req, res) => {
  const tracked = await prisma.studentScholarship.findMany({
    where: { user_id: req.user.id },
    include: { scholarship: true },
    orderBy: { updatedAt: 'desc' },
  });
  res.json({ success: true, tracked });
}));

app.post('/api/scholarships/track', requireAuth, wrap(async (req, res) => {
  const { scholarshipId } = req.body || {};
  const sch = await prisma.scholarship.findUnique({ where: { id: scholarshipId } });
  if (!sch) return res.status(404).json({ success: false, error: 'Scholarship not found.' });
  const tracked = await prisma.studentScholarship.upsert({
    where: { user_id_scholarship_id: { user_id: req.user.id, scholarship_id: scholarshipId } },
    update: {},
    create: { user_id: req.user.id, scholarship_id: scholarshipId, applicationStatus: 'Interested' },
  });
  res.json({ success: true, tracked });
}));

app.put('/api/scholarships/:id/status', requireAuth, wrap(async (req, res) => {
  const { applicationStatus } = req.body || {};
  const valid = ['Interested', 'Applied', 'Under Review', 'Accepted', 'Rejected'];
  if (!valid.includes(applicationStatus)) return res.status(400).json({ success: false, error: 'Invalid status.' });
  const tracked = await prisma.studentScholarship.updateMany({
    where: { id: req.params.id, user_id: req.user.id },
    data: { applicationStatus },
  });
  if (tracked.count === 0) return res.status(404).json({ success: false, error: 'Not found.' });
  res.json({ success: true });
}));

// ---------------------------------------------------------------------------
// SCHOLARSHIP ENGINE (country discovery, matching data, reports, admin)
// ---------------------------------------------------------------------------
function engineScholarshipRow(detail, item) {
  const requirementParts = item.eligibilityRequirements.length > 0
    ? item.eligibilityRequirements
    : [
      item.studyLevels.length ? `Study levels: ${item.studyLevels.join(', ')}` : '',
      item.studyFields.length ? `Study fields: ${item.studyFields.join(', ')}` : '',
      item.eligibleNationalities.length ? `Eligible nationalities: ${item.eligibleNationalities.join(', ')}` : '',
    ].filter(Boolean);
  const eligibility = requirementParts.join('; ')
    || (item.eligibilityBasis ? `Eligibility basis: ${item.eligibilityBasis}` : 'See official page for eligibility');

  let amount = '';
  if (item.awardValue) amount = item.currency ? `${item.currency} ${item.awardValue}` : item.awardValue;
  else if (item.fundingCoverage) amount = item.fundingCoverage;
  else if (item.currency) amount = `${item.currency} award`;
  if (item.fundingDuration) amount = amount ? `${amount} · ${item.fundingDuration}` : item.fundingDuration;
  if (!amount) amount = 'Amount on the official page';

  const deadline = item.applicationDeadline || 'See official page';
  const applicationUrl = item.officialApplicationUrl || item.supportingSources?.[0]?.url || '';
  const source = item.provider || detail.name || 'Scholarship Engine';
  const names = [detail.slug, detail.name, detail.code, item.countrySlug, item.countryName]
    .map((value) => String(value || '').trim().toLowerCase());
  const isIndia = names.some((value) => value === 'india' || value === 'in');
  const verified = String(item.indiaEligibility || '').trim().toLowerCase() === 'verified';

  return {
    name: item.scholarshipName,
    eligibility,
    amount,
    deadline,
    applicationUrl,
    source,
    forAbroad: !isIndia,
    verified,
    externalRecordId: item.recordId,
    countrySlug: detail.slug,
  };
}

// Ask Juno capability check for the UI. It does not reveal admin endpoints.
app.get('/api/scholarships/status', requireAuth, wrap(async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.user.id } });
  const engineConfigured = scholarshipEngineEnabled();
  let admin = false;
  if (isAskJunoScholarshipAdmin(user) && engineConfigured) {
    try {
      admin = await verifyEngineAdmin();
    } catch {
      admin = false;
    }
  }
  res.json({ success: true, engineConfigured, admin });
}));

app.get('/api/scholarships/countries', requireAuth, wrap(async (_req, res) => {
  const countries = await getScholarshipCountries();
  res.json({ success: true, countries });
}));

app.get('/api/scholarships/countries/:slug', requireAuth, wrap(async (req, res) => {
  const country = await getScholarshipCountry(req.params.slug);
  res.json({ success: true, country });
}));

// Save/track an engine record. The server fetches the record again from the
// engine, upserts one local Scholarship row by externalRecordId, then upserts
// the user's StudentScholarship row. Repeated clicks never create duplicates.
app.post('/api/scholarships/engine/track', requireAuth, wrap(async (req, res) => {
  const recordId = typeof req.body?.recordId === 'string' ? req.body.recordId.trim() : '';
  const countrySlug = typeof req.body?.countrySlug === 'string' ? req.body.countrySlug.trim().toLowerCase() : '';
  if (!recordId || !countrySlug) {
    return res.status(400).json({ success: false, error: 'A scholarship record and country are required.' });
  }

  const detail = await getScholarshipCountry(countrySlug);
  const item = detail.scholarships.find((scholarship) => scholarship.recordId === recordId);
  if (!item) {
    return res.status(404).json({ success: false, error: 'Scholarship not found in this country.' });
  }

  const row = engineScholarshipRow(detail, item);
  let scholarship = await prisma.scholarship.findUnique({ where: { externalRecordId: recordId } });
  if (!scholarship) {
    const byName = await prisma.scholarship.findUnique({ where: { name: row.name } });
    if (byName && !byName.externalRecordId) {
      // Link an existing catalogue row with the same name once.
      scholarship = await prisma.scholarship.update({
        where: { id: byName.id },
        data: { ...row, externalRecordId: recordId },
      });
    } else {
      if (byName && byName.externalRecordId !== recordId) {
        row.name = `${row.name} (${detail.code || detail.slug})`;
      }
      scholarship = await prisma.scholarship.upsert({
        where: { externalRecordId: recordId },
        update: row,
        create: row,
      });
    }
  } else {
    scholarship = await prisma.scholarship.update({ where: { id: scholarship.id }, data: row });
  }

  const tracked = await prisma.studentScholarship.upsert({
    where: { user_id_scholarship_id: { user_id: req.user.id, scholarship_id: scholarship.id } },
    update: {},
    create: { user_id: req.user.id, scholarship_id: scholarship.id, applicationStatus: 'Interested' },
  });
  res.json({ success: true, tracked: { ...tracked, scholarship }, scholarship });
}));

app.post('/api/scholarships/reports', requireAuth, wrap(async (req, res) => {
  const b = req.body || {};
  const recordId = typeof (b.recordId ?? b.record_id) === 'string' ? String(b.recordId ?? b.record_id).trim() : '';
  const countrySlug = typeof (b.countrySlug ?? b.country_slug) === 'string'
    ? String(b.countrySlug ?? b.country_slug).trim().toLowerCase()
    : '';
  const reason = typeof b.reason === 'string' ? b.reason.trim() : '';
  if (!recordId || recordId.length > 200) {
    return res.status(400).json({ success: false, error: 'A valid scholarship record is required.' });
  }
  if (!/^[a-z0-9][a-z0-9_-]{0,80}$/.test(countrySlug)) {
    return res.status(400).json({ success: false, error: 'A valid country code is required.' });
  }
  if (reason.length < 3 || reason.length > 1000) {
    return res.status(400).json({ success: false, error: 'Describe the incorrect information in 3 to 1000 characters.' });
  }
  const report = await submitScholarshipReport({ recordId, countrySlug, reason });
  res.status(201).json({
    success: true,
    message: 'Thank you. Your report was sent for review.',
    report,
  });
}));

// Admin access needs BOTH an Ask Juno admin user and an engine admin account.
const requireScholarshipAdmin = wrap(async (req, res, next) => {
  const user = await prisma.user.findUnique({ where: { id: req.user.id } });
  if (!user) return res.status(404).json({ success: false, error: 'User not found.' });
  if (!isAskJunoScholarshipAdmin(user)) {
    return res.status(403).json({ success: false, error: 'Scholarship admin access is required.' });
  }
  if (!scholarshipEngineEnabled()) {
    return res.status(503).json({
      success: false,
      error: 'Scholarship Engine is not configured on the Ask Juno server.',
      code: 'engine_not_configured',
    });
  }
  const engineAdmin = await verifyEngineAdmin();
  if (!engineAdmin) {
    return res.status(403).json({ success: false, error: 'Scholarship admin access is required.' });
  }
  next();
});

app.get('/api/scholarships/admin/summary', requireAuth, requireScholarshipAdmin, wrap(async (_req, res) => {
  const summary = await getScholarshipAdminSummary();
  res.json({ success: true, summary });
}));

app.get('/api/scholarships/admin/reports', requireAuth, requireScholarshipAdmin, wrap(async (_req, res) => {
  const reports = await getScholarshipReports();
  res.json({ success: true, reports });
}));

app.delete('/api/scholarships/admin/reports/:id', requireAuth, requireScholarshipAdmin, wrap(async (req, res) => {
  await deleteScholarshipReport(req.params.id);
  res.json({ success: true });
}));

// ---------------------------------------------------------------------------
// APPLICATIONS (tracker)
// ---------------------------------------------------------------------------
const APP_STATUSES = ['Interested', 'Shortlisted', 'Application Started', 'Applied', 'Under Review', 'Accepted', 'Rejected'];

app.get('/api/applications', requireAuth, wrap(async (req, res) => {
  const applications = await prisma.application.findMany({ where: { user_id: req.user.id }, orderBy: { updatedAt: 'desc' } });
  res.json({ success: true, applications });
}));

app.post('/api/applications', requireAuth, wrap(async (req, res) => {
  const { collegeId, status, notes } = req.body || {};
  if (status && !APP_STATUSES.includes(status)) return res.status(400).json({ success: false, error: 'Invalid status.' });
  const college = await resolveCollegeById(collegeId);
  if (!college) return res.status(404).json({ success: false, error: 'College not found.' });
  const app = await prisma.application.upsert({
    where: { user_id_collegeId: { user_id: req.user.id, collegeId } },
    update: { status: status || 'Interested', notes: notes ?? null },
    create: {
      user_id: req.user.id,
      collegeId,
      collegeName: college.name,
      location: `${college.city}, ${college.country}`,
      status: status || 'Interested',
      notes: notes ?? null,
    },
  });
  res.json({ success: true, application: app });
}));

app.put('/api/applications/:id', requireAuth, wrap(async (req, res) => {
  const { status, notes } = req.body || {};
  if (status && !APP_STATUSES.includes(status)) return res.status(400).json({ success: false, error: 'Invalid status.' });
  const updated = await prisma.application.updateMany({
    where: { id: req.params.id, user_id: req.user.id },
    data: { status, notes },
  });
  if (updated.count === 0) return res.status(404).json({ success: false, error: 'Application not found.' });
  res.json({ success: true });
}));

app.delete('/api/applications/:id', requireAuth, wrap(async (req, res) => {
  await prisma.application.deleteMany({ where: { id: req.params.id, user_id: req.user.id } });
  res.json({ success: true });
}));

// ---------------------------------------------------------------------------
// DOCUMENTS
// ---------------------------------------------------------------------------
app.get('/api/documents', requireAuth, wrap(async (req, res) => {
  const documents = await prisma.academicDocument.findMany({ where: { user_id: req.user.id }, orderBy: { createdAt: 'desc' } });
  res.json({ success: true, documents });
}));

app.post('/api/documents/upload', requireAuth, upload.single('file'), wrap(async (req, res) => {
  if (!req.file) return res.status(400).json({ success: false, error: 'No file uploaded.' });
  const doc = await prisma.academicDocument.create({
    data: {
      user_id: req.user.id,
      documentName: req.file.originalname,
      documentType: req.file.mimetype,
      storagePath: req.file.path,
    },
  });
  res.status(201).json({ success: true, document: doc });
}));

app.delete('/api/documents/:id', requireAuth, wrap(async (req, res) => {
  const doc = await prisma.academicDocument.findFirst({ where: { id: req.params.id, user_id: req.user.id } });
  if (!doc) return res.status(404).json({ success: false, error: 'Document not found.' });
  // Best-effort file removal.
  try { if (doc.storagePath && fs.existsSync(doc.storagePath)) fs.unlinkSync(doc.storagePath); } catch { /* ignore */ }
  await prisma.academicDocument.delete({ where: { id: doc.id } });
  res.json({ success: true });
}));

// ---------------------------------------------------------------------------
// REPORTS (CSV + email)
// ---------------------------------------------------------------------------
// Backward-compatible /api/email endpoint — preserves the Phase 8 ChatCounsellor
// email flow (accepts {profile, recommendations, scholarships} and delivers the
// report email + CSV). New /api/reports/generate (auth-protected) is preferred.
app.post('/api/email', wrap(async (req, res) => {
  const { profile, recommendations, scholarships } = req.body || {};
  if (!profile || !profile.studentName || !profile.studentEmail) {
    return res.status(400).json({ success: false, error: 'Name and email are required.' });
  }
  if (!isValidEmail(profile.studentEmail)) {
    return res.status(400).json({ success: false, error: 'Invalid email address.' });
  }
  try {
    const result = await deliverReportEmail({
      to: String(profile.studentEmail).trim().toLowerCase(),
      profile,
      recommendations: recommendations || [],
      scholarships: scholarships || [],
    });
    res.json({ success: true, messageId: result.messageId, provider: result.provider, note: result.note });
  } catch (e) {
    res.status(500).json({ success: false, error: e.message || 'Email delivery failed.' });
  }
}));

// Email the chat transcript PDF. Works for guests too: the browser builds the
// PDF and sends it as base64, the server only delivers it.
app.post('/api/conversation/pdf', wrap(async (req, res) => {
  const { email, filename, pdf } = req.body || {};
  if (!isValidEmail(email)) {
    return res.status(400).json({ success: false, error: 'Enter a valid email address.' });
  }
  if (typeof pdf !== 'string' || pdf.length === 0) {
    return res.status(400).json({ success: false, error: 'The chat PDF is missing.' });
  }
  const buffer = Buffer.from(pdf, 'base64');
  if (!buffer.subarray(0, 5).equals(Buffer.from('%PDF-'))) {
    return res.status(400).json({ success: false, error: 'The chat PDF could not be read.' });
  }
  if (buffer.length > 4 * 1024 * 1024) {
    return res.status(413).json({ success: false, error: 'The chat PDF is too large to email.' });
  }
  try {
    const result = await deliverConversationPdf({
      to: String(email).trim().toLowerCase(),
      pdf: buffer,
      filename: typeof filename === 'string' && filename.endsWith('.pdf') ? filename : 'askjuno-chat.pdf',
      name: typeof req.body?.name === 'string' ? req.body.name : '',
    });
    res.json({ success: true, messageId: result.messageId, provider: result.provider, note: result.note });
  } catch (e) {
    res.status(500).json({ success: false, error: e.message || 'Email delivery failed.' });
  }
}));

app.post('/api/reports/generate', requireAuth, wrap(async (req, res) => {
  const [user, prefs, profile, recRows, schRows] = await Promise.all([
    prisma.user.findUnique({ where: { id: req.user.id } }),
    prisma.admissionPreferences.findUnique({ where: { user_id: req.user.id } }),
    prisma.studentProfile.findUnique({ where: { user_id: req.user.id } }),
    prisma.collegeRecommendation.findMany({ where: { user_id: req.user.id } }),
    prisma.studentScholarship.findMany({ where: { user_id: req.user.id }, include: { scholarship: true } }),
  ]);
  if (!user) return res.status(404).json({ success: false, error: 'User not found.' });

  // Resolve full college objects for recommendations through MeetUniversity.
  const recs = await Promise.all(recRows.map(async (r) => {
    const college = await resolveCollegeById(r.collegeId);
    return {
      college: college || { id: r.collegeId, name: r.collegeName, city: '', state: '', country: '', courses: [], annualFees: 0, currency: 'INR', cutoff: {}, admission: '', hostel: '', placements: '', sourceUrl: '', source: '' },
      score: r.recommendationScore,
      risk: r.recommendationCategory,
      reasons: r.reasons,
    };
  }));
  const scholarships = schRows.map((s) => s.scholarship);

  const reportProfile = {
    fullName: user.fullName,
    studentEmail: user.email,
    ...(prefs || {}),
    ...(profile || {}),
    services: prefs?.services ? String(prefs.services).split(',').filter(Boolean) : [],
  };

  const csv = buildReportCSV(reportProfile, recs, scholarships);

  const { email } = req.body || {};
  const to = isValidEmail(email) ? email.trim().toLowerCase() : user.email;
  const result = await deliverReportEmail({ to, profile: reportProfile, recommendations: recs, scholarships });

  res.json({
    success: true,
    messageId: result.messageId,
    provider: result.provider,
    note: result.note,
    csv,
    filename: `askjuno-admission-report-${String(to).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}.csv`,
  });
}));

app.get('/api/reports/history', requireAuth, wrap(async (req, res) => {
  // Reports are generated on demand; history is derived from outbox (mock) or
  // could be persisted. Return recent mock outbox entries for this user.
  let items = [];
  const outbox = path.join(__dirname, 'outbox');
  if (fs.existsSync(outbox)) {
    const files = fs.readdirSync(outbox).filter((f) => f.endsWith('.meta.json'));
    for (const f of files.slice(-10)) {
      try {
        const meta = JSON.parse(fs.readFileSync(path.join(outbox, f), 'utf8'));
        if (meta.to && meta.profile) items.push({ filename: f.replace('.meta.json', '.csv'), to: meta.to, createdAt: f });
      } catch { /* skip */ }
    }
  }
  res.json({ success: true, reports: items });
}));

// ---------------------------------------------------------------------------
// GUEST SESSION (guest-first onboarding — assessment before signup)
// ---------------------------------------------------------------------------
const GUEST_SESSION_DAYS = 7;

function genSessionId() {
  return `guest-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

// Create a new guest session.
app.post('/api/guest/session', wrap(async (_req, res) => {
  const id = genSessionId();
  const expiresAt = new Date(Date.now() + GUEST_SESSION_DAYS * 86400000);
  // Cleanup expired guest sessions opportunistically.
  await prisma.guestSession.deleteMany({ where: { expiresAt: { lt: new Date() } } }).catch(() => {});
  const session = await prisma.guestSession.create({
    data: { id, expiresAt, currentStep: 'destination', completedSteps: '' },
  });
  res.status(201).json({ success: true, sessionId: session.id, expiresAt: session.expiresAt });
}));

// Retrieve a guest session (by id in query).
app.get('/api/guest/session', wrap(async (req, res) => {
  const id = req.query.id;
  if (!id) return res.status(400).json({ success: false, error: 'Session id is required.' });
  const session = await prisma.guestSession.findUnique({ where: { id } });
  if (!session) return res.status(404).json({ success: false, error: 'Guest session not found or expired.' });
  if (session.expiresAt < new Date()) {
    await prisma.guestSession.delete({ where: { id } }).catch(() => {});
    return res.status(410).json({ success: false, error: 'Guest session has expired. Please start again.' });
  }
  res.json({ success: true, session });
}));

// Update a guest session with assessment data (profile + saved/compared/scholarships).
app.put('/api/guest/session', wrap(async (req, res) => {
  const { sessionId, profile, savedCollegeIds, comparedCollegeIds, scholarshipIds, recommendationIds, progress } = req.body || {};
  if (!sessionId) return res.status(400).json({ success: false, error: 'Session id is required.' });
  const existing = await prisma.guestSession.findUnique({ where: { id: sessionId } });
  if (!existing) return res.status(404).json({ success: false, error: 'Guest session not found or expired.' });
  if (existing.expiresAt < new Date()) {
    return res.status(410).json({ success: false, error: 'Guest session has expired. Please start again.' });
  }
  const p = profile || {};
  const updated = await prisma.guestSession.update({
    where: { id: sessionId },
    data: {
      fullName: p.studentName || p.fullName || null,
      email: p.studentEmail || p.email || null,
      phone: p.phone || null,
      programmeLevel: p.level || null,
      preferredCourse: p.course || null,
      examinationName: p.examName || null,
      marks: p.marks != null && p.marks !== '' ? Number(p.marks) : null,
      passingYear: p.passingYear || null,
      entranceExam: p.entranceExam || null,
      entranceScore: p.entranceScore != null && p.entranceScore !== '' ? Number(p.entranceScore) : null,
      destination: p.destination || null,
      preferredCountry: p.preferredCountry || null,
      preferredState: p.preferredState || null,
      preferredCity: p.location || p.preferredCity || null,
      annualTuitionBudget: p.budget != null && p.budget !== '' ? Number(p.budget) : null,
      totalBudget: p.totalBudget != null && p.totalBudget !== '' ? Number(p.totalBudget) : null,
      accommodationType: p.accommodation || null,
      accommodationBudget: p.hostelBudget != null && p.hostelBudget !== '' ? Number(p.hostelBudget) : null,
      services: p.services != null ? (Array.isArray(p.services) ? p.services.join(',') : p.services) : null,
      needsScholarship: !!p.needsScholarship,
      currentStep: progress?.currentStep || existing.currentStep,
      completedSteps: progress?.completedSteps || existing.completedSteps,
      savedCollegeIds: savedCollegeIds != null ? String(savedCollegeIds) : existing.savedCollegeIds,
      comparedCollegeIds: comparedCollegeIds != null ? String(comparedCollegeIds) : existing.comparedCollegeIds,
      scholarshipIds: scholarshipIds != null ? String(scholarshipIds) : existing.scholarshipIds,
      recommendationIds: recommendationIds != null ? String(recommendationIds) : existing.recommendationIds,
    },
  });
  res.json({ success: true, session: updated });
}));

// Migrate a guest session into a new user account (single transaction).
app.post('/api/guest/signup', wrap(async (req, res) => {
  const { sessionId, fullName, email, password } = req.body || {};
  if (!sessionId) return res.status(400).json({ success: false, error: 'Session id is required.' });
  if (!fullName || !fullName.trim()) return res.status(400).json({ success: false, error: 'Full name is required.' });
  if (!isValidEmail(email)) return res.status(400).json({ success: false, error: 'A valid email address is required.' });
  if (!password || password.length < 6) return res.status(400).json({ success: false, error: 'Password must be at least 6 characters.' });

  const guest = await prisma.guestSession.findUnique({ where: { id: sessionId } });
  if (!guest) return res.status(404).json({ success: false, error: 'Guest session not found or expired.' });
  if (guest.expiresAt < new Date()) {
    return res.status(410).json({ success: false, error: 'Guest session has expired. Please start again.' });
  }
  // Prevent duplicate accounts.
  const existingUser = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
  if (existingUser) {
    return res.status(409).json({ success: false, error: 'An account with this email already exists. Please log in instead.' });
  }

  const passwordHash = await hashPassword(password);
  const guestState = normalizeAccountState({
    role: 'student',
    profile: {
      studentName: guest.fullName || '',
      studentEmail: guest.email || '',
      phone: guest.phone || '',
      destination: guest.destination || '',
      location: guest.preferredCity || guest.preferredState || guest.preferredCountry || '',
      level: guest.programmeLevel || '',
      course: guest.preferredCourse || '',
      budget: guest.annualTuitionBudget ?? '',
      totalBudget: guest.totalBudget ?? '',
      hostelBudget: guest.accommodationBudget ?? '',
      accommodation: guest.accommodationType || '',
      services: guest.services ? guest.services.split(',').filter(Boolean) : [],
      needsScholarship: guest.needsScholarship,
      marks: guest.marks ?? '',
      examName: guest.examinationName || '',
      passingYear: guest.passingYear || '',
      entranceScore: guest.entranceScore ?? '',
    },
    savedCollegeIds: (guest.savedCollegeIds || '').split(',').filter(Boolean),
    comparedCollegeIds: (guest.comparedCollegeIds || '').split(',').filter(Boolean),
    recommendationIds: (guest.recommendationIds || '').split(',').filter(Boolean),
  }, 'student');
  const user = await prisma.$transaction(async (tx) => {
    // 1. Create the authenticated user (with profile, preferences, progress).
    const created = await tx.user.create({
      data: {
        fullName: fullName.trim(),
        email: email.trim().toLowerCase(),
        passwordHash,
        role: guestState.role,
        isVerified: false,
        profile: { create: {} },
        preferences: { create: {} },
        progress: { create: { currentStep: guest.currentStep, completedSteps: guest.completedSteps, journeyStatus: 'in_progress' } },
        accountState: { create: { stateJson: JSON.stringify(guestState) } },
      },
    });

    // 2. Save academic profile from guest data.
    await tx.studentProfile.update({
      where: { user_id: created.id },
      data: {
        phone: guest.phone,
        highestQualification: guest.programmeLevel,
        examinationName: guest.examinationName,
        marks: guest.marks,
        passingYear: guest.passingYear,
        entranceExam: guest.entranceExam,
        entranceScore: guest.entranceScore,
      },
    });

    // 3. Save admission preferences from guest data.
    await tx.admissionPreferences.update({
      where: { user_id: created.id },
      data: {
        destination: guest.destination,
        preferredCountry: guest.preferredCountry,
        preferredState: guest.preferredState,
        preferredCity: guest.preferredCity,
        programmeLevel: guest.programmeLevel,
        preferredCourse: guest.preferredCourse,
        annualTuitionBudget: guest.annualTuitionBudget,
        totalBudget: guest.totalBudget,
        accommodationType: guest.accommodationType,
        accommodationBudget: guest.accommodationBudget,
        services: guest.services,
        needsScholarship: guest.needsScholarship,
      },
    });

    // 4. Save shortlisted (saved) colleges.
    if (guest.savedCollegeIds) {
      const ids = guest.savedCollegeIds.split(',').filter(Boolean);
      for (const cid of ids) {
        await tx.savedCollege.upsert({
          where: { user_id_collegeId: { user_id: created.id, collegeId: cid } },
          update: {},
          create: { user_id: created.id, collegeId: cid, collegeName: cid, location: '' },
        });
      }
    }

    // 5. Save tracked scholarships.
    if (guest.scholarshipIds) {
      const ids = guest.scholarshipIds.split(',').filter(Boolean);
      for (const sid of ids) {
        const sch = await tx.scholarship.findUnique({ where: { id: sid } });
        if (sch) {
          await tx.studentScholarship.upsert({
            where: { user_id_scholarship_id: { user_id: created.id, scholarship_id: sid } },
            update: {},
            create: { user_id: created.id, scholarship_id: sid, applicationStatus: 'Interested' },
          });
        }
      }
    }

    // 6. Save recommendations (regenerate + persist from saved preferences).
    const prof = {
      destination: guest.destination || '',
      location: guest.preferredCity || guest.preferredState || guest.preferredCountry || '',
      level: guest.programmeLevel || '',
      course: guest.preferredCourse || '',
      budget: guest.annualTuitionBudget || 0,
      marks: guest.marks || 0,
      accommodation: guest.accommodationType || '',
    };
    const recs = []; // no hardcoded college catalogue fallback
    if (recs.length > 0) {
      for (const r of recs.slice(0, 12)) {
        await tx.collegeRecommendation.create({
          data: {
            user_id: created.id,
            collegeId: r.college.id,
            collegeName: r.college.name,
            location: `${r.college.city}, ${r.college.country}`,
            recommendationScore: r.score,
            recommendationCategory: r.risk,
            reasons: r.reasons.join(' | '),
          },
        });
      }
    }
    await syncAccountSnapshot(tx, created.id, guestState);

    // 7. Delete the guest session (migration complete).
    await tx.guestSession.delete({ where: { id: sessionId } });

    return created;
  }, TX_OPTIONS);

  const token = signToken(user);
  res.status(201).json({ success: true, token, user: publicUser(user), accountState: guestState });
}));

// Merge a guest session into an EXISTING user (do not overwrite existing data).
app.post('/api/guest/merge', requireAuth, wrap(async (req, res) => {
  const { sessionId } = req.body || {};
  if (!sessionId) return res.status(400).json({ success: false, error: 'Session id is required.' });
  const guest = await prisma.guestSession.findUnique({ where: { id: sessionId } });
  if (!guest) return res.status(404).json({ success: false, error: 'Guest session not found or expired.' });
  if (guest.expiresAt < new Date()) {
    return res.status(410).json({ success: false, error: 'Guest session has expired.' });
  }
  const userId = req.user.id;

  // Fetch existing profile + preferences to guard against overwriting.
  const [existingProfile, existingPrefs] = await Promise.all([
    prisma.studentProfile.findUnique({ where: { user_id: userId } }),
    prisma.admissionPreferences.findUnique({ where: { user_id: userId } }),
  ]);

  // Only set a field if the existing value is null/empty AND the guest has a value.
  const fill = (existing, guestVal) =>
    (existing == null || existing === '') ? (guestVal ?? null) : undefined;

  await prisma.$transaction(async (tx) => {
    // Profile — only fill empty fields (never overwrite).
    const profileData = {};
    const pFields = [
      ['phone', existingProfile?.phone, guest.phone],
      ['examinationName', existingProfile?.examinationName, guest.examinationName],
      ['marks', existingProfile?.marks, guest.marks],
      ['passingYear', existingProfile?.passingYear, guest.passingYear],
      ['entranceExam', existingProfile?.entranceExam, guest.entranceExam],
      ['entranceScore', existingProfile?.entranceScore, guest.entranceScore],
    ];
    for (const [key, existingVal, guestVal] of pFields) {
      const v = fill(existingVal, guestVal);
      if (v !== undefined) profileData[key] = v;
    }
    if (Object.keys(profileData).length > 0) {
      await tx.studentProfile.update({ where: { user_id: userId }, data: profileData });
    }

    // Preferences — only fill empty fields.
    const prefsData = {};
    const prefFields = [
      ['destination', existingPrefs?.destination, guest.destination],
      ['preferredCountry', existingPrefs?.preferredCountry, guest.preferredCountry],
      ['preferredState', existingPrefs?.preferredState, guest.preferredState],
      ['preferredCity', existingPrefs?.preferredCity, guest.preferredCity],
      ['programmeLevel', existingPrefs?.programmeLevel, guest.programmeLevel],
      ['preferredCourse', existingPrefs?.preferredCourse, guest.preferredCourse],
      ['annualTuitionBudget', existingPrefs?.annualTuitionBudget, guest.annualTuitionBudget],
      ['totalBudget', existingPrefs?.totalBudget, guest.totalBudget],
      ['accommodationType', existingPrefs?.accommodationType, guest.accommodationType],
      ['accommodationBudget', existingPrefs?.accommodationBudget, guest.accommodationBudget],
      ['services', existingPrefs?.services, guest.services],
    ];
    for (const [key, existingVal, guestVal] of prefFields) {
      const v = fill(existingVal, guestVal);
      if (v !== undefined) prefsData[key] = v;
    }
    if (Object.keys(prefsData).length > 0) {
      await tx.admissionPreferences.update({ where: { user_id: userId }, data: prefsData });
    }
    // Saved colleges — upsert (idempotent).
    if (guest.savedCollegeIds) {
      for (const cid of guest.savedCollegeIds.split(',').filter(Boolean)) {
        await tx.savedCollege.upsert({
          where: { user_id_collegeId: { user_id: userId, collegeId: cid } },
          update: {},
          create: { user_id: userId, collegeId: cid, collegeName: cid, location: '' },
        });
      }
    }
    // Scholarships — upsert (idempotent).
    if (guest.scholarshipIds) {
      for (const sid of guest.scholarshipIds.split(',').filter(Boolean)) {
        await tx.studentScholarship.upsert({
          where: { user_id_scholarship_id: { user_id: userId, scholarship_id: sid } },
          update: {},
          create: { user_id: userId, scholarship_id: sid, applicationStatus: 'Interested' },
        });
      }
    }
    // Delete the guest session.
    await tx.guestSession.delete({ where: { id: sessionId } });
  }, TX_OPTIONS);

  res.json({ success: true, message: 'Guest assessment merged into your account.' });
}));

// Delete / discard a guest session.
app.delete('/api/guest/session', wrap(async (req, res) => {
  const id = req.query.id || (req.body && req.body.sessionId);
  if (!id) return res.status(400).json({ success: false, error: 'Session id is required.' });
  await prisma.guestSession.deleteMany({ where: { id } }).catch(() => {});
  res.json({ success: true });
}));

// ---------------------------------------------------------------------------
// Serve uploaded files (protected by being under /api/uploads with auth)
// ---------------------------------------------------------------------------
app.get('/api/documents/:id/file', requireAuth, wrap(async (req, res) => {
  const doc = await prisma.academicDocument.findFirst({ where: { id: req.params.id, user_id: req.user.id } });
  if (!doc || !doc.storagePath || !fs.existsSync(doc.storagePath)) return res.status(404).json({ success: false, error: 'File not found.' });
  res.sendFile(path.resolve(doc.storagePath));
}));

// ---------------------------------------------------------------------------
// Error handler
// ---------------------------------------------------------------------------
app.use((err, _req, res, _next) => {
  console.error('[api] error:', err.message);
  if (err instanceof multer.MulterError) {
    return res.status(400).json({ success: false, error: `Upload error: ${err.message}` });
  }
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ success: false, error: 'The request body is not valid JSON.' });
  }
  if (err instanceof ScholarshipEngineError) {
    return res.status(err.status).json({ success: false, error: err.message, code: err.code });
  }
  const status = Number(err?.status) || 500;
  if (status >= 500) {
    // Do not leak database or stack details to the browser.
    return res.status(status).json({ success: false, error: 'The server could not complete the request. Please try again.' });
  }
  res.status(status).json({ success: false, error: err.message || 'Request failed.' });
});

// On a serverless host the platform owns the listener; start our own only when
// the file is run as a server (`npm run server`).
if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`Ask Juno API server running on http://localhost:${PORT}`);
    console.log(`Email mode: ${EMAIL_MODE}`);
  });
}

export default app;
