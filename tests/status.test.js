import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plantStatus, sortByUrgency, suggestInterval } from '../src/status.js';

// Fixed clock so the tests don't depend on today's date.
const now = new Date(2026, 9, 10, 12, 0);
const daysAgo = (n, hour = 9) => new Date(2026, 9, 10 - n, hour).toISOString();
const plant = (id, check_interval_days) => ({ id, name: id, check_interval_days });
const check = (plant_id, n, result = 'watered', hour) => ({ id: `${plant_id}-${n}-${result}-${hour}`, plant_id, result, checked_at: daysAgo(n, hour) });
const W = (id, n, hour) => check(id, n, 'watered', hour);
const S = (id, n, hour) => check(id, n, 'skipped', hour);

/* Status */

test('no checks: due now, nothing watered', () => {
  const s = plantStatus(plant('a', 7), [], now);
  assert.equal(s.status, 'due');
  assert.equal(s.nextCheck, null);
  assert.equal(s.lastWatered, null);
  assert.equal(s.daysSinceWatered, null);
});

test('due on the next check date, with days overdue after it', () => {
  const today = plantStatus(plant('a', 7), [W('a', 7)], now);
  assert.equal(today.status, 'due');
  assert.equal(today.daysOverdue, 0);
  const late = plantStatus(plant('a', 7), [W('a', 10)], now);
  assert.equal(late.status, 'due');
  assert.equal(late.daysOverdue, 3);
});

test('soon when the next check is tomorrow, fine otherwise', () => {
  assert.equal(plantStatus(plant('a', 7), [W('a', 6)], now).status, 'soon');
  assert.equal(plantStatus(plant('a', 7), [W('a', 5)], now).status, 'fine');
  assert.equal(plantStatus(plant('a', 7), [W('a', 0)], now).status, 'fine');
});

test('a skip resets the next check date', () => {
  const s = plantStatus(plant('a', 4), [W('a', 9), S('a', 1)], now);
  assert.equal(s.status, 'fine');
  assert.equal(s.nextCheck.getDate(), 13);
  assert.equal(s.daysSinceWatered, 9);
});

test('only skips: scheduled from the last skip, never watered', () => {
  const s = plantStatus(plant('a', 3), [S('a', 8), S('a', 2)], now);
  assert.equal(s.status, 'soon');
  assert.equal(s.lastWatered, null);
  assert.equal(s.daysSinceWatered, null);
  assert.equal(s.lastCheck.getDate(), 8);
});

test('previous-home checks set the next check date but not "watered"', () => {
  const prev = [{ checked_at: daysAgo(2), result: 'watered' }];
  const s = plantStatus(plant('a', 5), [], now, prev);
  assert.equal(s.status, 'fine');
  assert.equal(s.nextCheck.getDate(), 13);
  assert.equal(s.lastWatered, null);
  assert.equal(s.daysSinceWatered, null);
  // The owner's own later check wins.
  assert.equal(plantStatus(plant('a', 5), [S('a', 1)], now, prev).nextCheck.getDate(), 14);
  // An older previous-home check doesn't pull the date back.
  assert.equal(plantStatus(plant('a', 5), [S('a', 1)], now, [{ checked_at: daysAgo(30), result: 'watered' }]).nextCheck.getDate(), 14);
});

test('counts calendar days, not hours', () => {
  const s = plantStatus(plant('a', 2), [W('a', 1, 23)], now);
  assert.equal(s.daysSinceWatered, 1);
  assert.equal(s.status, 'soon');
});

test('ignores other plants’ checks', () => {
  assert.equal(plantStatus(plant('a', 7), [W('b', 0)], now).status, 'due');
});

test('sorts due first, never-checked and most overdue at the top', () => {
  const plants = [plant('fine', 10), plant('soon', 3), plant('late', 2), plant('never', 5), plant('today', 4)];
  const checks = [W('fine', 1), S('soon', 2), W('late', 6), W('today', 4)];
  const order = sortByUrgency(plants.map((p) => ({ plant: p, status: plantStatus(p, checks, now) }))).map((i) => i.plant.id);
  assert.deepEqual(order, ['never', 'late', 'today', 'soon', 'fine']);
});

/* Suggestion */

test('no suggestion with no checks, only skips, or one watering', () => {
  assert.equal(suggestInterval(plant('a', 7), []), null);
  assert.equal(suggestInterval(plant('a', 7), [S('a', 20), S('a', 10), S('a', 5), S('a', 1)]), null);
  assert.equal(suggestInterval(plant('a', 7), [W('a', 5), S('a', 1)]), null);
  assert.equal(suggestInterval(plant('a', 7), [W('a', 10), W('a', 5)]), null);
});

test('median gap between waterings once there are 3+', () => {
  const s = suggestInterval(plant('a', 7), [W('a', 20), W('a', 15), W('a', 10), W('a', 4)]);
  assert.deepEqual(s.gaps, [5, 5, 6]);
  assert.equal(s.median, 5);
  assert.equal(s.suggested, 5);
});

test('skips between waterings are ignored', () => {
  const s = suggestInterval(plant('a', 3), [W('a', 20), S('a', 17), W('a', 14), S('a', 11), S('a', 9), W('a', 6)]);
  assert.deepEqual(s.gaps, [6, 8]);
  assert.equal(s.median, 7);
});

test('even number of gaps: averaged, halves round up (brief example 6, 7, 9, 8 → 7.5 → 8)', () => {
  const s = suggestInterval(plant('a', 5), [W('a', 30), W('a', 24), W('a', 17), W('a', 8), W('a', 0)]);
  assert.deepEqual(s.gaps, [6, 7, 9, 8]);
  assert.equal(s.median, 7.5);
  assert.equal(s.suggested, 8);
});

test('same-day waterings count once', () => {
  assert.equal(suggestInterval(plant('a', 7), [W('a', 10, 8), W('a', 10, 9), W('a', 5)]), null);
});

test('no suggestion when it matches the current interval', () => {
  assert.equal(suggestInterval(plant('a', 5), [W('a', 10), W('a', 5), W('a', 0)]), null);
});
