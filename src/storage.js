// Storage boundary. The UI only talks to these async functions, so the Supabase version can replace
// this localStorage body without touching anything else. Rows use the database's column names.

const KEY = 'tend:v2';
const RESULTS = ['watered', 'skipped'];

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const data = JSON.parse(raw);
      return { plants: data.plants ?? [], checks: data.checks ?? [] };
    }
  } catch {}
  return { plants: [], checks: [] };
}

function save(data) {
  localStorage.setItem(KEY, JSON.stringify(data));
}

const id = () => crypto.randomUUID();

function cleanPlant(input) {
  const name = String(input.name ?? '').trim();
  const days = Number(input.check_interval_days);
  if (!name) throw new Error('Name is required.');
  if (!Number.isInteger(days) || days < 1 || days > 365) {
    throw new Error('Check interval must be a whole number of days from 1 to 365.');
  }
  return {
    name,
    species: String(input.species ?? '').trim() || null,
    room: String(input.room ?? '').trim(),
    check_interval_days: days,
    notes: String(input.notes ?? '').trim(),
  };
}

export async function getAll() {
  return load();
}

export async function createPlant(input) {
  const data = load();
  const plant = { id: id(), ...cleanPlant(input), archived_at: null, created_at: new Date().toISOString() };
  data.plants.push(plant);
  save(data);
  return plant;
}

export async function updatePlant(plantId, input) {
  const data = load();
  const plant = data.plants.find((p) => p.id === plantId);
  if (!plant) throw new Error('Plant not found.');
  Object.assign(plant, cleanPlant({ ...plant, ...input }));
  save(data);
  return plant;
}

export async function setArchived(plantId, archived) {
  const data = load();
  const plant = data.plants.find((p) => p.id === plantId);
  if (!plant) throw new Error('Plant not found.');
  plant.archived_at = archived ? new Date().toISOString() : null;
  save(data);
  return plant;
}

export async function logCheck(plantId, result, note = '') {
  if (!RESULTS.includes(result)) throw new Error('Unknown result.');
  const data = load();
  if (!data.plants.some((p) => p.id === plantId)) throw new Error('Plant not found.');
  const check = { id: id(), plant_id: plantId, checked_at: new Date().toISOString(), result, note: String(note).trim() || null };
  data.checks.push(check);
  save(data);
  return check;
}

// Used by Undo.
export async function deleteCheck(checkId) {
  const data = load();
  data.checks = data.checks.filter((c) => c.id !== checkId);
  save(data);
}
