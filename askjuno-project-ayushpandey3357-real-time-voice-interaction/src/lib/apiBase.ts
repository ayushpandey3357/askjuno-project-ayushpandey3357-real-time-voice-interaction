// ============================================================================
// ASK JUNO — API base URL
// ============================================================================
// Same-origin `/api` by default (Vercel rewrite in production, Vite dev proxy
// locally). When the frontend and API are hosted separately, set
// VITE_API_BASE_URL at build time, e.g. https://askjuno-api.onrender.com.
//
// Placeholder values (https://your-api-host.example.com) and localhost values
// in a production build are ignored so a stale dashboard variable can never
// point the live site at a server that does not exist.
// ============================================================================

function usableBase(value: string): string {
  const raw = value.trim();
  if (!raw) return '';
  if (/your-api-host|example\.(com|org|net)/i.test(raw)) return '';
  if (!/^https?:\/\//i.test(raw)) return '';
  const isLoopback = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(raw);
  if (isLoopback && typeof window !== 'undefined' && window.location.protocol === 'https:') {
    return '';
  }
  return raw;
}

const origin = usableBase(String(import.meta.env?.VITE_API_BASE_URL ?? ''))
  .replace(/\/+$/, '')
  .replace(/\/api$/, '');

export const API_BASE = origin ? `${origin}/api` : '/api';
