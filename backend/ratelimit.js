import sql from './db.js';

// Fixed-window counters in Postgres (table rate_limits, see db/schema.sql). No extra service needed.
// If the table is missing or the database errors, requests are allowed: a broken limiter must never
// lock everyone out of logging in. The error is logged so it gets noticed.

// On Vercel, x-real-ip / x-forwarded-for are set by the platform, not by the client.
export function clientIp(req) {
  const h = req.headers || {};
  const ip = h['x-real-ip'] || String(h['x-forwarded-for'] || '').split(',')[0];
  return String(ip || 'unknown').trim().slice(0, 64);
}

// Counts one attempt against `key`. Returns { ok, retryAfter } (seconds until the window resets).
export async function hit(key, limit, windowSec) {
  try {
    const [r] = await sql`
      INSERT INTO rate_limits (key, window_start, count) VALUES (${key}, NOW(), 1)
      ON CONFLICT (key) DO UPDATE SET
        count = CASE WHEN rate_limits.window_start < NOW() - make_interval(secs => ${windowSec}) THEN 1 ELSE rate_limits.count + 1 END,
        window_start = CASE WHEN rate_limits.window_start < NOW() - make_interval(secs => ${windowSec}) THEN NOW() ELSE rate_limits.window_start END
      RETURNING count, GREATEST(1, CEIL(EXTRACT(EPOCH FROM (window_start + make_interval(secs => ${windowSec}) - NOW()))))::int AS retry_after
    `;
    // Now and then, drop counters that ended long ago so the table stays small.
    if (Math.random() < 0.02) sql`DELETE FROM rate_limits WHERE window_start < NOW() - INTERVAL '1 day'`.catch(() => {});
    return { ok: r.count <= limit, retryAfter: r.retry_after };
  } catch (e) {
    console.error('rate limit (allowing request):', e.message);
    return { ok: true, retryAfter: 0 };
  }
}

// Forget a key, e.g. an account's failed-login counter after a successful login.
export async function reset(key) {
  try { await sql`DELETE FROM rate_limits WHERE key = ${key}`; } catch (e) { console.error('rate limit reset:', e.message); }
}

// Checks several limits in order; sends 429 for the first one exceeded. Returns true if the request may go on.
export async function allow(res, checks) {
  for (const [key, limit, windowSec] of checks) {
    const r = await hit(key, limit, windowSec);
    if (!r.ok) {
      const mins = Math.max(1, Math.ceil(r.retryAfter / 60));
      res.setHeader('Retry-After', String(r.retryAfter));
      res.status(429).json({ error: `Too many attempts. Try again in ${mins} minute${mins === 1 ? '' : 's'}.` });
      return false;
    }
  }
  return true;
}

// Limits, kept generous per IP because a whole class often shares one campus IP;
// the per-account limits are what stop password guessing.
export const LIMITS = {
  loginPerIp: 300, loginPerAccount: 10, loginWindow: 15 * 60,
  lookupPerIp: 120, lookupWindow: 10 * 60,
  signupPerIp: 60, signupWindow: 60 * 60,
  claimPerReg: 8, claimWindow: 60 * 60,      // wrong roll-number guesses on one registration number
  passwordPerUser: 10, passwordWindow: 15 * 60,
};
