// Stands in for src/storage.js: the same functions, with made-up plants kept in memory. Nothing is saved or sent.
import { careIdOf } from '../src/care.js';
import { lookOf } from '../src/look.js';

const at = (daysAgo, hour = 9) => {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(hour, 12, 0, 0);
  return d.toISOString();
};
let n = 0;
const id = () => `demo-${++n}`;

// [name, kind, room, days between checks, checks as days ago (negative = left moist), notes]
const SCENES = {
  one: [['White Champion Anthurium', '', 'Indoor', 10, [1, 11, 22, -26, 31], '']],
  due: [
    ['White Champion Anthurium', '', 'Indoor', 10, [10, 22, 34, 45, 57], 'Bought in October. It leans to the window, so I turn it on Sundays.'],
    ['Golden pothos', '', 'Kitchen', 7, [5, 12, 19, -26, 28], ''],
    ['Desk spider', 'Spider plant', 'Desk', 7, [3, 10, 18], ''],
    ['Tradescantia', '', 'Bathroom', 6, [1, 7, 13, 19], ''],
    ['Snake plant', '', 'Bedroom', 21, [8, 30], ''],
  ],
  three: [
    ['Golden pothos', '', 'Kitchen', 5, [6, 12, 19, 28, 36], ''],
    ['White Champion Anthurium', '', 'Indoor', 10, [10, 20], ''],
    ['Desk spider', 'Spider plant', 'Desk', 7, [], ''],
    ['Aloe', '', 'Window', 21, [4], ''],
    ['Rubber plant', '', 'Living room', 9, [2, 11], ''],
  ],
  many: [
    ['Golden pothos', '', 'Kitchen', 7, [8], ''], ['Spider plant', '', 'Desk', 7, [7], ''], ['Snake plant', '', 'Bedroom', 14, [14], ''], ['Tradescantia', '', 'Bathroom', 6, [6], ''],
    ['Anthurium', '', 'Living room', 10, [10], ''], ['Grandma’s rubber plant that came from the old house on Wyandotte', '', 'Living room', 9, [9], ''], ['Aloe', '', 'Window', 21, [21], ''], ['Little cactus', '', 'Window', 30, [31], ''],
    ['Monstera', '', 'Office', 8, [8], ''], ['Basil', '', 'Kitchen', 3, [3], ''], ['Peace lily', '', 'Hall', 6, [5], ''], ['Marble queen', 'Pothos', 'Bathroom', 7, [3], ''],
    ['ZZ plant', '', 'Stairs', 21, [7], ''], ['Fiddle leaf fig', '', 'Living room', 9, [4], ''], ['Office spider', 'Spider plant', 'Office', 7, [4], ''], ['Old man cactus', '', 'Window', 200, [2], ''],
  ],
  none: [],
};

export let scene = 'one';
let db = { plants: [], checks: [], previous: [] };
let link = null;
let me = { reminders: true };

/* Cards. In the real thing the plant moves between two people's accounts; here it moves between two scenes. */
export const cards = new Map(); // token -> { plant, checks, expires_at, used_at, revoked_at }
export const FIRST_CARD = 'c0'.repeat(16);
const TAGS = {
  p7tq4kma: { name: 'Golden pothos', grower: 'Sam', look: 'pothos', care: 'pothos' },
  e9wnx3rd: { name: 'Easter lily', grower: null, look: 'leafy', care: 'lily' },
};
export const tagFace = (code) => {
  const own = db.plants.find((p) => p.tag_code === code);
  return own ? { name: own.public_name, grower: own.grower, look: lookOf(own), care: careIdOf(own) } : (TAGS[code] ?? null);
};
export function face(token) {
  const c = cards.get(token);
  if (!c) return { state: 'unknown' };
  if (c.used_at) return { state: db.plants.some((p) => p.id === c.plant.id) ? 'yours' : 'used', plant: c.plant.id };
  if (c.revoked_at) return { state: 'back' };
  if (db.plants.some((p) => p.id === c.plant.id)) return { state: 'own' };
  const last = [...c.checks].sort((a, b) => new Date(b.checked_at) - new Date(a.checked_at))[0];
  return { state: 'ready', name: c.plant.public_name, grower: c.plant.grower, look: lookOf(c.plant), care: careIdOf(c.plant), every: c.plant.check_interval_days, expires_at: c.expires_at, last_checked_at: last?.checked_at ?? null, last_result: last?.result ?? null, checks: c.checks.length };
}
export function take(token) {
  const { state, plant } = face(token);
  if (state === 'yours') return { plant };
  if (state !== 'ready') return { state };
  const c = cards.get(token);
  c.used_at = new Date().toISOString();
  db.plants.push({ ...c.plant, name: c.plant.public_name, room: '', notes: '', sold_at: null, since: new Date().toISOString() });
  db.previous.push(...c.checks.map((k) => ({ plant_id: c.plant.id, checked_at: k.checked_at, result: k.result, source: 'previous home' })));
  return { plant: c.plant.id };
}

export function setScene(name) {
  scene = name;
  n = 0;
  link = null;
  me = { reminders: true };
  db = { plants: [], checks: [], previous: [] };
  for (const [name_, species, room, every, checks, notes] of SCENES[name] ?? []) {
    const plant = { id: id(), name: name_, species: species || null, room, check_interval_days: every, notes, archived_at: null, created_at: at(Math.max(3, ...checks.map(Math.abs)) + 1) };
    db.plants.push(plant);
    for (const c of checks) db.checks.push({ id: id(), plant_id: plant.id, checked_at: at(Math.abs(c), 8 + (n % 10)), result: c < 0 ? 'skipped' : 'watered', note: c === -26 ? 'New leaf coming' : null });
  }
  if (name === 'card') {
    const plant = { id: 'sams-pothos', name: 'Cutting 4', public_name: 'Golden pothos', grower: 'Sam', species: 'Golden pothos', room: 'Table', notes: '', check_interval_days: 7, archived_at: null, created_at: at(40) };
    cards.set(FIRST_CARD, { plant, checks: [1, 8, 15, 23].map((d, i) => ({ id: `s${i}`, plant_id: plant.id, checked_at: at(d), result: 'watered', note: null })), expires_at: at(-90), used_at: null, revoked_at: null });
  }
  if (name === 'due') db.plants.push({ id: id(), name: 'Basil', species: null, room: 'Kitchen', check_interval_days: 3, notes: '', archived_at: at(20), created_at: at(60) });
}

const later = (v, ms = 260) => new Promise((r) => setTimeout(() => r(structuredClone(v)), ms));
const find = (plantId) => db.plants.find((p) => p.id === plantId);
function clean(input) {
  const name = String(input.name ?? '').trim();
  const days = Number(input.check_interval_days);
  if (!name) throw new Error('Name is required.');
  if (!Number.isInteger(days) || days < 1 || days > 365) throw new Error('Check interval must be a whole number of days from 1 to 365.');
  return { name, species: String(input.species ?? '').trim() || null, room: String(input.room ?? '').trim(), check_interval_days: days, notes: String(input.notes ?? '').trim() };
}

export const getAll = () => later(db);
export async function createPlant(input) {
  const plant = { id: id(), ...clean(input), archived_at: null, created_at: new Date().toISOString() };
  db.plants.push(plant);
  return later(plant);
}
export async function updatePlant(plantId, input) {
  return later(Object.assign(find(plantId), clean({ ...find(plantId), ...input })));
}
export const setArchived = (plantId, archived) => later(Object.assign(find(plantId), { archived_at: archived ? new Date().toISOString() : null }));
export async function logCheck(plantId, result, note = '') {
  if (globalThis.demoOffline) throw new Error('Can’t reach the server. Check your connection.');
  const check = { id: id(), plant_id: plantId, checked_at: new Date().toISOString(), result, note: note.trim() || null };
  db.checks.push(check);
  return later(check);
}
export async function deleteCheck(checkId) {
  db.checks = db.checks.filter((c) => c.id !== checkId);
  return later(null);
}
export const syncTimezone = () => later(null);
export const getMe = () => later(me);
export async function saveMe(changes) {
  Object.assign(me, changes);
  return later(null);
}
export const setWords = (plantId, words) => later(Object.assign(find(plantId), words));
export async function makeTag(plantId) {
  const plant = find(plantId);
  const letters = 'abcdefghjkmnpqrstuvwxyz23456789';
  plant.tag_code ??= Array.from({ length: 8 }, () => letters[Math.floor(Math.random() * letters.length)]).join('');
  return later(plant.tag_code);
}
export async function givePlant(plantId, words) {
  const plant = Object.assign(find(plantId), words, { sold_at: new Date().toISOString() });
  for (const c of cards.values()) if (c.plant.id === plantId && !c.used_at) c.revoked_at = new Date().toISOString();
  const token = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
  cards.set(token, { plant: structuredClone(plant), checks: structuredClone(db.checks.filter((c) => c.plant_id === plantId)), expires_at: at(-90), used_at: null, revoked_at: null, made: Date.now() });
  return later({ token, expires_at: at(-90) });
}
export async function keepPlant(plantId) {
  find(plantId).sold_at = null;
  for (const c of cards.values()) if (c.plant.id === plantId && !c.used_at) c.revoked_at = new Date().toISOString();
  return later(null);
}
export const newestCard = (plantId) => later([...cards.values()].filter((c) => c.plant.id === plantId).sort((a, b) => (b.made ?? 0) - (a.made ?? 0))[0] ?? null);
// Somebody else used it: the plant leaves.
export function usedByAnother(token) {
  const c = cards.get(token);
  c.used_at = new Date().toISOString();
  db.plants = db.plants.filter((p) => p.id !== c.plant.id);
}
export const getCalendarLink = () => later(link);
export async function rotateCalendarLink() {
  link = { created_at: new Date().toISOString() };
  return later('demo'.padEnd(64, '0'));
}
