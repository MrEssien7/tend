// Signing in, staying signed in, and leaving.
//   POST /api/account/code { email }   emails a sign-in code, if that address has an account
//   POST /api/account/stay             signed in: remember this browser
//   POST /api/account/back             a remembered browser that lost its session gets a new one
//   POST /api/account/forget { everywhere }   signing out: forget this browser, or all of them
//   POST /api/account/erase            signed in: delete the account and everything in it
import { createHash, randomBytes } from 'node:crypto';
import { admin, canSend, looksLikeEmail, readJson, reply, sendEmail, userOf } from '../shared.mjs';
import { codeLetter } from '../../src/letters.js';

export const config = { path: '/api/account/:step', method: 'POST', rateLimit: { windowLimit: 120, windowSize: 60, aggregateBy: ['ip', 'domain'] } };

// How long the codes are in Supabase (Authentication > Sign In / Providers > Email).
const DIGITS = 8;
const ONE_YEAR = 31536000;
const hash = (s) => createHash('sha256').update(s).digest('hex');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// The first holds the key and no script can read it. The second only says that the first exists.
const cookies = (token, age) => [
  `__Host-tend=${token}; Path=/; Max-Age=${age}; Secure; HttpOnly; SameSite=Strict`,
  `tend_here=${token ? 1 : ''}; Path=/; Max-Age=${age}; Secure; SameSite=Lax`,
];
const withCookies = (res, token, age) => {
  for (const c of cookies(token, age)) res.headers.append('set-cookie', c);
  return res;
};
const deviceOf = (req) => /(?:^|;\s*)__Host-tend=([\w-]{43})(?:;|$)/.exec(req.headers.get('cookie') ?? '')?.[1];

export default async function handler(req, context, deps = {}) {
  if (req.method !== 'POST') return reply(405, { error: 'method' }, { allow: 'POST' });
  const step = context.params?.step ?? new URL(req.url).pathname.split('/').pop();
  const db = admin(deps);
  const down = (what, error) => {
    console.error(`account ${step}: ${what} failed:`, error.message);
    return reply(503, { error: 'down' });
  };

  if (step === 'code') {
    const email = String((await readJson(req)).email ?? '').trim().toLowerCase();
    if (!looksLikeEmail(email)) return reply(400, { error: 'email' });
    if (!canSend(deps)) return reply(503, { error: 'noemail' });
    const slot = await db.rpc('code_slot', { p_email: email });
    if (slot.error) return down('code_slot', slot.error);
    if (slot.data !== 'ok') return reply(429, { error: slot.data });
    // An account or not, sent or not, slow or not: the same words after the same wait, so nobody can use
    // this to find out who is on Tend. If an email fails, "send a new code" works at once.
    const steady = wait(deps.steady ?? 1200);
    const work = (async () => {
      const who = await db.rpc('account_for', { p_email: email });
      if (who.error) throw who.error;
      if (!who.data) return;
      // 'recovery' signs in people who exist and, unlike 'magiclink', never makes an account.
      const link = await db.auth.admin.generateLink({ type: 'recovery', email });
      if (link.error) throw link.error;
      await sendEmail({ to: [email], ...codeLetter(link.data.properties.email_otp) }, deps);
    })().catch(async (ex) => {
      console.error('account code: not sent:', ex.message);
      await db.rpc('code_slot_free', { p_email: email });
    });
    // Netlify finishes the work after the answer. Where it can't, sending the email matters more.
    if (context.waitUntil) context.waitUntil(work);
    else await work;
    await steady;
    return reply(200, { digits: DIGITS });
  }

  if (step === 'stay') {
    const user = await userOf(req, db);
    if (!user) return reply(401, { error: 'signedout' });
    const token = randomBytes(32).toString('base64url');
    const { error } = await db.rpc('device_add', { p_user: user.id, p_hash: hash(token) });
    if (error) return down('device_add', error);
    return withCookies(reply(204), token, ONE_YEAR);
  }

  if (step === 'back') {
    const token = deviceOf(req);
    if (!token) return withCookies(reply(401, { error: 'unknown' }), '', 0);
    const who = await db.rpc('device_back', { p_hash: hash(token) });
    if (who.error) return down('device_back', who.error);
    if (!who.data) return withCookies(reply(401, { error: 'unknown' }), '', 0);
    const link = await db.auth.admin.generateLink({ type: 'recovery', email: who.data });
    if (link.error) return down('generateLink', link.error);
    return withCookies(reply(200, { key: link.data.properties.hashed_token }), token, ONE_YEAR);
  }

  if (step === 'forget') {
    const token = deviceOf(req);
    if ((await readJson(req)).everywhere) {
      const user = await userOf(req, db);
      if (!user) return reply(401, { error: 'signedout' });
      const { error } = await db.from('devices').delete().eq('owner_id', user.id);
      if (error) return down('devices', error);
    } else if (token) {
      const { error } = await db.from('devices').delete().eq('token_hash', hash(token));
      if (error) console.error('account forget:', error.message);
    }
    return withCookies(reply(204), '', 0);
  }

  if (step === 'erase') {
    const user = await userOf(req, db);
    if (!user) return reply(401, { error: 'signedout' });
    const { error } = await db.rpc('erase_account', { p_user: user.id });
    if (error) return down('erase_account', error);
    const gone = await db.auth.admin.deleteUser(user.id);
    // Everything they wrote is already gone. Pressing again finishes the job.
    if (gone.error) return down('deleteUser', gone.error);
    return withCookies(reply(204), '', 0);
  }

  return reply(404, { error: 'unknown' });
}
