// Sign-in. One switch chooses the method:
//   VITE_AUTH_METHOD=password    (default) email + password. Supabase's built-in email sender allows
//                                 2 emails an hour, which would lock the owner out while testing.
//   VITE_AUTH_METHOD=magic-link  email-only links. Switch once a custom SMTP sender is set up.
// Either way, public sign-ups are off in Supabase, so only existing accounts can sign in.
import { supabase } from './supabase.js';

export const AUTH_METHOD = import.meta.env.VITE_AUTH_METHOD === 'magic-link' ? 'magic-link' : 'password';

export async function getSession() {
  const { data } = await supabase.auth.getSession();
  return data.session;
}

export function onAuthChange(fn) {
  supabase.auth.onAuthStateChange((event, session) => fn(event, session));
}

// Resolves to { done: true } once signed in, or { sent: true } when a magic link went out.
export async function signIn({ email, password }) {
  email = String(email ?? '').trim();
  if (!email) throw new Error('Enter your email.');
  if (AUTH_METHOD === 'magic-link') {
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: false, emailRedirectTo: location.origin + location.pathname },
    });
    if (error) throw friendly(error);
    return { sent: true };
  }
  if (!password) throw new Error('Enter your password.');
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw friendly(error);
  return { done: true };
}

export async function signOut() {
  await supabase.auth.signOut();
}

function friendly(error) {
  const code = error.code ?? '';
  if (code === 'invalid_credentials') return new Error('That email and password don’t match.');
  if (code === 'over_request_rate_limit' || code === 'over_email_send_rate_limit' || error.status === 429) {
    return new Error('Too many attempts. Wait a few minutes and try again.');
  }
  if (code === 'otp_disabled' || code === 'signup_disabled') return new Error('No account for that email.');
  return new Error(error.message || 'Sign-in failed.');
}
