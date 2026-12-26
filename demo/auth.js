// Stands in for src/auth.js. No account, and nothing typed here goes anywhere.
import * as api from './api.js';
import { scene, setScene } from './store.js';

let tell = () => {};
let session = null;
const arrive = (email) => {
  if (scene === 'out') setScene('due');
  session = { user: { id: `demo-${Date.now()}`, email } };
  tell(session);
};
export const getSession = () => new Promise((r) => setTimeout(() => r(session), 0)); // after the bar has picked a scene
export const onAuthChange = (fn) => (tell = fn);
export async function signIn({ email, password }) {
  if (!String(email ?? '').trim()) throw new Error('Enter your email.');
  if (!password) throw new Error('Enter your password.');
  setTimeout(arrive, 300, email);
}
export const sendCode = (email) => api.codeToSignIn(email);
export async function enterCode(email, typed) {
  await new Promise((r) => setTimeout(r, 500));
  if (typed !== api.code) throw new Error('That code doesn’t match, or it’s too old. Check it, or ask for a new one.');
  arrive(email);
}
export async function signOut() {
  session = null;
  tell(null);
}
export const signOutEverywhere = signOut;
export async function leave() {
  await api.eraseAccount();
  setScene('none');
  await signOut();
}
// Start a scene over: same app, different plants. Some begin on a page you'd reach by scanning a code,
// and like there, no other screen comes before it.
export function enter(name, { signedIn = true, hash = '#/' } = {}) {
  setScene(name);
  session = null;
  tell(null);
  history.replaceState({ depth: 0 }, '', hash);
  if (signedIn) {
    session = { user: { id: `demo-${name}-${Date.now()}`, email: 'you@example.com' } };
    tell(session);
  }
  dispatchEvent(new Event('hashchange'));
}
