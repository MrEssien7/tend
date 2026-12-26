// Stands in for src/api.js. No server: the cards and tags live in store.js, and an email is a note on this screen.
import * as store from './store.js';

const later = (v, ms = 500) => new Promise((r) => setTimeout(() => r(structuredClone(v)), ms));
export let code = '';
async function send(email) {
  code = String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
  setTimeout(() => globalThis.demoMail?.(email, `${code.slice(0, 4)} ${code.slice(4)}`), 900);
  return later({ digits: 8 });
}
const down = () => {
  if (globalThis.demoOffline) throw new Error('Can’t reach Tend. Check your connection.');
};

export const tagFace = async (c) => (down(), later(store.tagFace(c)));
export const lookAtCard = async (token) => (down(), later(store.face(token)));
export const codeForCard = async (_token, email) => {
  down();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new Error('That address doesn’t look right.');
  return send(email);
};
export async function tellMe(email) {
  down();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new Error('That address doesn’t look right.');
  return later(null);
}
export const codeToSignIn = send;
export const takePlant = async (token) => (down(), later(store.take(token)));
export const stopReminders = async (key) => (store.saveMe({ reminders: false }), later(key !== 'old'));
export const eraseAccount = () => later(null, 900);
