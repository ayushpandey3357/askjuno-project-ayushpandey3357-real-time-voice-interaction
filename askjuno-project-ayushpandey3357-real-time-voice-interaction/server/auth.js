// ============================================================================
// ASK JUNO — auth: password hashing, JWT, middleware
// ============================================================================
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { randomBytes } from 'node:crypto';

const isProduction = process.env.NODE_ENV === 'production';
const configuredSecret = process.env.JWT_SECRET?.trim();
const hasConfiguredSecret = Boolean(
  configuredSecret &&
  configuredSecret !== 'replace-with-a-strong-random-secret' &&
  configuredSecret.length >= 32,
);
const JWT_SECRET = hasConfiguredSecret ? configuredSecret : (isProduction ? '' : randomBytes(32).toString('hex'));
if (!JWT_SECRET) {
  throw new Error('JWT_SECRET must be set to at least 32 characters before starting in production.');
}
if (!hasConfiguredSecret) {
  console.warn('[auth] Using a temporary development signing key; sessions require sign-in again after a server restart.');
}
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '7d';

export function hashPassword(plain) {
  return bcrypt.hash(plain, 10);
}

export function verifyPassword(plain, hash) {
  return bcrypt.compare(plain, hash);
}

export function signToken(user) {
  return jwt.sign(
    { sub: user.id, email: user.email, name: user.fullName },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES_IN }
  );
}

export function verifyToken(token) {
  return jwt.verify(token, JWT_SECRET);
}

/**
 * Express middleware: requires a valid Bearer token, attaches req.user.
 */
export function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  try {
    const payload = verifyToken(token);
    req.user = { id: payload.sub, email: payload.email, name: payload.name };
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired session. Please log in again.' });
  }
}

// Basic email format check (server-side defence in depth).
export function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());
}
