// Signing in, and staying signed in.
//
// Members have no password: they type a code Tend emails them. A password still works for accounts that
// have one. Public sign-ups are off in Supabase, so an account only ever starts with a card.
//
// Safari deletes what a site saved after a week without a visit, and that includes the session. Many
// plants wait longer than that. So the server also leaves a cookie, and a browser that finds its
// session gone uses that to come back (netlify/functions/account.mjs).
import { supabase } from './supabase.js';
import * as api from './api.js';

const remembered = () => /(^|;\s*)tend_here=1/.test(document.cookie);
const unmark = () => (document.cookie = 'tend_here=; Max-Age=0; Path=/; Secure; SameSite=Lax');

export async function getSession() {
  const { data } = await supabase.auth.getSession();
  if (data.session) {
    keep();
    return data.session;
  }
  if (!remembered()) return null;
  try {
    const key = await api.comeBack();
    if (!key) return null;
    const { data: back } = await supabase.auth.verifyOtp({ token_hash: key, type: 'email' });
    return back.session;
  } catch {
    return null;
  }
}

// After the start. What it was at the start is getSession's answer, which may have had to come back first.
export function onAuthChange(fn) {
  supabase.auth.onAuthStateChange((event, session) => event !== 'INITIAL_SESSION' && fn(session));
}

// Ask the server to remember this browser. Not being remembered only means a code next time.
function keep() {
  if (!remembered()) api.remember().catch(() => {});
}

export async function signIn({ email, password }) {
  if (!String(email ?? '').trim()) throw new Error('Enter your email.');
  if (!password) throw new Error('Enter your password.');
  const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw friendly(error);
  keep();
}

export const sendCode = (email) => api.codeToSignIn(email);

export async function enterCode(email, code) {
  const { error } = await supabase.auth.verifyOtp({ email: email.trim().toLowerCase(), token: code, type: 'email' });
  if (error) throw friendly(error);
  keep();
}

export async function signOut() {
  // Before the session goes, or the next visit would sign straight back in.
  unmark();
  await api.forget().catch(() => {});
  await supabase.auth.signOut({ scope: 'local' });
}

// Every browser this account is signed in on, for a phone that's lost or lent.
export async function signOutEverywhere() {
  await api.forgetEverywhere();
  unmark();
  const { error } = await supabase.auth.signOut({ scope: 'global' });
  if (error) await supabase.auth.signOut({ scope: 'local' });
}

// The account is gone on the server; this clears what's left of it here.
export async function leave() {
  await api.eraseAccount();
  unmark();
  await supabase.auth.signOut({ scope: 'local' });
}

function friendly(error) {
  const code = error.code ?? '';
  if (code === 'otp_expired') return new Error('That code doesn’t match, or it’s too old. Check it, or ask for a new one.');
  if (code === 'invalid_credentials') return new Error('That email and password don’t match.');
  if (/rate_limit/.test(code) || error.status === 429) return new Error('Too many tries. Wait a few minutes, then try again.');
  if (error.name === 'AuthRetryableFetchError') return new Error('Can’t reach Tend. Check your connection.');
  return new Error(error.message || 'Signing in didn’t work.');
}
