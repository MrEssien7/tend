// Stands in for src/auth.js. No account, and nothing typed here goes anywhere.
import { setScene, scene } from './store.js';

export const AUTH_METHOD = 'password';
let tell = () => {};
let session = { user: { id: 'demo', email: 'you@example.com' } };
export const getSession = async () => session;
export const onAuthChange = (fn) => (tell = fn);
export async function signIn({ email, password }) {
  if (!String(email ?? '').trim()) throw new Error('Enter your email.');
  if (!password) throw new Error('Enter your password.');
  if (scene === 'out') setScene('due');
  session = { user: { id: `demo-${Date.now()}`, email: 'you@example.com' } };
  setTimeout(() => tell('SIGNED_IN', session), 300);
  return { done: true };
}
export async function signOut() {
  session = null;
  tell('SIGNED_OUT', null);
}
// Start a scene over: same app, different plants.
export function enter(name) {
  setScene(name);
  session = null;
  tell('SIGNED_OUT', null);
  if (name === 'out') return;
  session = { user: { id: `demo-${name}-${Date.now()}`, email: 'you@example.com' } };
  tell('SIGNED_IN', session);
}
