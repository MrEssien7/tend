// Storage boundary, now backed by Supabase. The UI only talks to these async functions. Rows use
// the database column names. owner_id and checked_at are set by the database, never sent from here.
import { supabase } from './supabase.js';

const RESULTS = ['watered', 'skipped'];
const PAGE = 1000; // PostgREST's default row cap per request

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

function fail(error) {
  if (!error) return;
  if (error.message?.includes('Failed to fetch')) throw new Error('Can’t reach the server. Check your connection.');
  throw new Error(error.message || 'Something went wrong.');
}

// Reads every row, a page at a time, so history past 1000 checks isn't silently cut off.
async function all(query) {
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await query().range(from, from + PAGE - 1);
    fail(error);
    rows.push(...data);
    if (data.length < PAGE) return rows;
  }
}

// { plants, checks, previous } — previous holds "previous home" checks for claimed plants.
export async function getAll() {
  const [plants, checks, previous] = await Promise.all([
    all(() => supabase.from('plants').select('*').order('created_at')),
    all(() => supabase.from('checks').select('id, plant_id, checked_at, result, note').order('checked_at')),
    all(() => supabase.rpc('previous_checks_mine').order('checked_at')),
  ]);
  return { plants, checks, previous };
}

export async function createPlant(input) {
  const { data, error } = await supabase.from('plants').insert(cleanPlant(input)).select().single();
  fail(error);
  return data;
}

export async function updatePlant(plantId, input) {
  const { data: current, error: e1 } = await supabase.from('plants').select('*').eq('id', plantId).single();
  fail(e1);
  const { data, error } = await supabase.from('plants').update(cleanPlant({ ...current, ...input })).eq('id', plantId).select().single();
  fail(error);
  return data;
}

export async function setArchived(plantId, archived) {
  const { data, error } = await supabase
    .from('plants')
    .update({ archived_at: archived ? new Date().toISOString() : null })
    .eq('id', plantId)
    .select()
    .single();
  fail(error);
  return data;
}

export async function logCheck(plantId, result, note = '') {
  if (!RESULTS.includes(result)) throw new Error('Unknown result.');
  const { data, error } = await supabase
    .from('checks')
    .insert({ plant_id: plantId, result, note: String(note).trim() || null })
    .select('id, plant_id, checked_at, result, note')
    .single();
  fail(error);
  return data;
}

// Used by Undo.
export async function deleteCheck(checkId) {
  const { error } = await supabase.from('checks').delete().eq('id', checkId);
  fail(error);
}

/* ---------- Settings ---------- */

// Keeps the profile's timezone in step with the browser, so the calendar feed (computed on a UTC
// server) uses the same calendar days as the app.
export async function syncTimezone(timeZone) {
  const { data, error } = await supabase.from('profiles').select('id, timezone').single();
  fail(error);
  if (data.timezone !== timeZone) {
    const { error: e2 } = await supabase.from('profiles').update({ timezone: timeZone }).eq('id', data.id);
    fail(e2);
  }
}

// The live calendar link's creation date, or null. The link itself is shown only once, when made.
export async function getCalendarLink() {
  const { data, error } = await supabase.from('calendar_tokens').select('created_at').is('revoked_at', null).maybeSingle();
  fail(error);
  return data;
}

// Makes a new private link, revoking the old one. Returns the token (shown once).
export async function rotateCalendarLink() {
  const { data, error } = await supabase.rpc('rotate_calendar_token');
  fail(error);
  return data;
}
