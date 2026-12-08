// ============================================================================
// ASK JUNO — API base URL
// ============================================================================
// Same-origin `/api` by default (Vite dev proxy, or a reverse proxy in front of
// the API). When the frontend and API are hosted separately (for example the
// frontend on Vercel and the Express API on another host), set
// VITE_API_BASE_URL to the API origin at build time, e.g.
//   VITE_API_BASE_URL=https://askjuno-api.onrender.com
// Vite only inlines VITE_* variables at build time, so it must be present when
// the frontend is built.
// ============================================================================

const raw = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() || '';
const origin = raw.replace(/\/+$/, '').replace(/\/api$/, '');

export const API_BASE = origin ? `${origin}/api` : '/api';
