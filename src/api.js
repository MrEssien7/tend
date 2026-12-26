// Tend's own server (netlify/functions): the few things a browser may not do by itself.
import { supabase } from './supabase.js';

// Resolves to { ok, status, ...what it said }. Only no answer at all throws.
async function call(path, { body, method = 'POST', signedIn = false } = {}) {
  const headers = {};
  if (signedIn) {
    const { data } = await supabase.auth.getSession();
    if (data.session) headers.authorization = `Bearer ${data.session.access_token}`;
  }
  let res;
  try {
    res = await fetch(`/api/${path}`, { method, headers, body: body && JSON.stringify(body) });
  } catch {
    throw new Error('Can’t reach Tend. Check your connection.');
  }
  // "Done" has nothing to read (204), and a development server without functions answers with the page itself.
  const said = res.headers.get('content-type')?.includes('json') ? await res.json().catch(() => ({})) : {};
  return { ...said, ok: res.ok, status: res.status };
}
const down = () => new Error('Tend isn’t answering right now. Try again in a minute.');

// What sending a code can run into, in words.
const NOT_SENT = {
  email: 'That address doesn’t look right.',
  soon: 'One is already on its way. You can ask for another in a moment.',
  enough: 'That’s a lot of codes. Wait an hour, then ask again.',
  full: 'Tend has sent all the emails it can today. Try again tomorrow.',
  noemail: 'Tend can’t send emails yet.',
  send: 'The email didn’t go out. Try again.',
};
function sent(r) {
  if (r.ok) return { digits: r.digits };
  const ex = NOT_SENT[r.error] ? new Error(NOT_SENT[r.error]) : down();
  ex.code = r.error;
  ex.state = r.state; // the card stopped working in the meantime
  throw ex;
}

// null when no plant has that tag
export async function tagFace(code) {
  const r = await call(`tag/${code}`, { method: 'GET' });
  if (r.ok && r.look) return { name: r.name, grower: r.grower, look: r.look, care: r.care };
  if (r.status === 404) return null;
  throw down();
}

// { state: 'ready', name, look, … }, or a state that says why not
export async function lookAtCard(card) {
  const r = await call('card/look', { body: { card }, signedIn: true });
  if (!r.ok || !r.state) throw down();
  return r;
}
export const codeForCard = async (card, email) => sent(await call('card/code', { body: { card, email } }));
// { plant } or { state }
export async function takePlant(card) {
  const r = await call('card/take', { body: { card }, signedIn: true });
  if (r.plant || r.state) return r;
  throw down();
}

export const codeToSignIn = async (email) => sent(await call('account/code', { body: { email } }));
export const remember = () => call('account/stay', { signedIn: true });
export const forget = () => call('account/forget', { body: {} });
export async function forgetEverywhere() {
  const r = await call('account/forget', { body: { everywhere: true }, signedIn: true });
  if (!r.ok) throw down();
}
// The key to a new session for a browser that was remembered, or null.
export async function comeBack() {
  const r = await call('account/back');
  return r.ok ? (r.key ?? null) : null;
}
export async function eraseAccount() {
  const r = await call('account/erase', { signedIn: true });
  if (!r.ok) throw new Error('That didn’t work, and part of it may still be there. Press again to finish.');
}
// Somebody without a card wants to hear when they can join.
export async function tellMe(email) {
  const r = await call('waiting', { body: { email } });
  if (r.ok && r.listed) return;
  if (r.error === 'email') throw new Error(NOT_SENT.email);
  if (r.status === 429) throw new Error('Too many people asked just now. Try again tomorrow.');
  throw down();
}
export async function stopReminders(key) {
  const r = await call(`quiet?key=${encodeURIComponent(key)}`);
  if (r.ok) return true;
  if (r.status === 404) return false;
  throw down();
}
