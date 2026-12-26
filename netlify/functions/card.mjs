// A card that puts one plant on one person's week.
//   POST /api/card/look { card }          what the card is for, and whether it still works
//   POST /api/card/code { card, email }   emails a sign-in code. This is the only way to get an account
//   POST /api/card/take { card }          signed in: the plant is yours
import { admin, canSend, looksLikeEmail, readJson, reply, sendEmail, userOf } from '../shared.mjs';
import { careIdOf } from '../../src/care.js';
import { codeLetter } from '../../src/letters.js';
import { lookOf } from '../../src/look.js';

// Netlify's free plan allows two limits like this one, so they guard the two functions that send email.
// Generous, because a whole room on one campus network counts as one address.
export const config = { path: '/api/card/:step', method: 'POST', rateLimit: { windowLimit: 120, windowSize: 60, aggregateBy: ['ip', 'domain'] } };

const REFUSED = [[/already used/, 'used'], [/revoked|no longer/, 'back'], [/not active/, 'off'], [/expired/, 'ended'], [/already the owner/, 'own'], [/unknown token/, 'unknown']];

export default async function handler(req, context, deps = {}) {
  if (req.method !== 'POST') return reply(405, { error: 'method' }, { allow: 'POST' });
  const step = context.params?.step ?? new URL(req.url).pathname.split('/').pop();
  const { card, email: typed } = await readJson(req);
  if (typeof card !== 'string' || !/^[0-9a-f]{32}$/.test(card)) return reply(200, { state: 'unknown' });
  const db = admin(deps);
  const down = (what, error) => {
    console.error(`card ${step}: ${what} failed:`, error.message);
    return reply(503, { error: 'down' });
  };

  if (step === 'look') {
    const user = await userOf(req, db);
    const { data, error } = await db.rpc('card_face', { p_token: card, p_user: user?.id ?? null });
    if (error) return down('card_face', error);
    const { species, ...face } = data;
    return reply(200, face.state === 'ready' ? { ...face, look: lookOf(data), care: careIdOf(data) } : face);
  }

  if (step === 'code') {
    const email = String(typed ?? '').trim().toLowerCase();
    if (!looksLikeEmail(email)) return reply(400, { error: 'email' });
    if (!canSend(deps)) return reply(503, { error: 'noemail' });
    // Only a card that works right now may start an account.
    const face = await db.rpc('card_face', { p_token: card });
    if (face.error) return down('card_face', face.error);
    if (face.data.state !== 'ready') return reply(409, { state: face.data.state });
    const slot = await db.rpc('code_slot', { p_email: email, p_token: card });
    if (slot.error) return down('code_slot', slot.error);
    if (slot.data !== 'ok') return reply(429, { error: slot.data });
    try {
      // An invite makes the account. Somebody who already has one gets a sign-in code instead.
      let link = await db.auth.admin.generateLink({ type: 'invite', email });
      if (link.error?.code === 'email_exists') link = await db.auth.admin.generateLink({ type: 'recovery', email });
      if (link.error) throw link.error;
      const code = link.data.properties.email_otp;
      await sendEmail({ to: [email], ...codeLetter(code) }, deps);
      return reply(200, { digits: code.length });
    } catch (ex) {
      await db.rpc('code_slot_free', { p_email: email });
      console.error('card code: not sent:', ex.message);
      return ex.code === 'validation_failed' || ex.code === 'email_address_invalid' ? reply(400, { error: 'email' }) : reply(502, { error: ex.message === 'full' ? 'full' : 'send' });
    }
  }

  if (step === 'take') {
    const user = await userOf(req, db);
    if (!user) return reply(401, { error: 'signedout' });
    const { data, error } = await db.rpc('claim_plant', { p_token: card, p_new_owner: user.id });
    if (!error) return reply(200, { plant: data });
    const state = REFUSED.find(([re]) => re.test(error.message))?.[1];
    return state ? reply(409, { state }) : down('claim_plant', error);
  }

  return reply(404, { error: 'unknown' });
}
