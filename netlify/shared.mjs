// What the functions have in common. Not a function itself: it sits outside netlify/functions.
import { createClient } from '@supabase/supabase-js';

const FROM = 'Tend <tend@mail.edimaessien.dev>';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// The secret key never leaves the server. Tests pass their own client in `deps`.
export const admin = (deps = {}) =>
  deps.supabase ?? createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

export const appUrl = (deps = {}) => deps.appUrl ?? process.env.URL ?? 'https://plants.edimaessien.dev';

export const reply = (status, body = null, headers = {}) =>
  new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { ...(body === null ? {} : { 'content-type': 'application/json' }), 'cache-control': 'no-store', 'x-robots-tag': 'noindex', ...headers },
  });

export async function readJson(req) {
  try {
    const body = await req.json();
    return body && typeof body === 'object' ? body : {};
  } catch {
    return {};
  }
}

// Who is asking, from their session and nothing else. Null when nobody is signed in.
export async function userOf(req, db) {
  const jwt = /^Bearer (.+)$/.exec(req.headers.get('authorization') ?? '')?.[1];
  if (!jwt) return null;
  const { data, error } = await db.auth.getUser(jwt);
  return error ? null : (data.user ?? null);
}

export const looksLikeEmail = (s) => typeof s === 'string' && s.length <= 254 && /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/.test(s);

export const canSend = (deps = {}) => Boolean(deps.resendKey ?? process.env.RESEND_API_KEY);

// Resolves when the email is on its way. Throws 'full' when today's emails are used up. A burst of
// people at once can hit Resend's limit for one second, so that one waits and tries again.
export async function sendEmail(msg, deps = {}) {
  const post = deps.fetch ?? fetch;
  for (let tries = 0; ; tries++) {
    const res = await post('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${deps.resendKey ?? process.env.RESEND_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: FROM, ...msg }),
    });
    if (res.ok) return;
    const why = (await res.text()).slice(0, 200);
    if (res.status === 429 && /quota/i.test(why)) throw new Error('full');
    if (res.status === 429 && tries < 4) {
      await wait(deps.pause ?? 400 * (tries + 1) + Math.random() * 300);
      continue;
    }
    throw new Error(`Resend ${res.status}: ${why}`);
  }
}
