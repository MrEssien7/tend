// Stands in for src/storage.js: the same functions, with made-up plants kept in memory. Nothing is saved or sent.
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

export function setScene(name) {
  scene = name;
  n = 0;
  link = null;
  db = { plants: [], checks: [], previous: [] };
  for (const [name_, species, room, every, checks, notes] of SCENES[name] ?? []) {
    const plant = { id: id(), name: name_, species: species || null, room, check_interval_days: every, notes, archived_at: null, created_at: at(Math.max(3, ...checks.map(Math.abs)) + 1) };
    db.plants.push(plant);
    for (const c of checks) db.checks.push({ id: id(), plant_id: plant.id, checked_at: at(Math.abs(c), 8 + (n % 10)), result: c < 0 ? 'skipped' : 'watered', note: c === -26 ? 'New leaf coming' : null });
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
export const getCalendarLink = () => later(link);
export async function rotateCalendarLink() {
  link = { created_at: new Date().toISOString() };
  return later('demo'.padEnd(64, '0'));
}
