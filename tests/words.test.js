import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ago, dueText, every, fullDate, fullDay, historyText, lastText, nextLabel, onDay } from '../src/words.js';
import { plantStatus } from '../src/status.js';

const today = new Date(2026, 11, 25, 9);
const day = (n) => new Date(2026, 11, 25 + n, 9);
const check = (n, result = 'watered') => ({ plant_id: 'a', result, checked_at: day(-n).toISOString() });
const plant = { id: 'a', name: 'Pothos', room: 'Kitchen', check_interval_days: 7 };

test('days are named the way people say them', () => {
  assert.equal(fullDay(new Date(2027, 0, 3)), 'Sunday, January 3');
  assert.equal(onDay(day(0), today), 'today');
  assert.equal(onDay(day(1), today), 'tomorrow');
  assert.equal(onDay(day(2), today), 'on Sunday');
  assert.equal(onDay(day(6), today), 'on Thursday');
  assert.equal(onDay(day(9), today), 'on January 3');
  assert.equal(onDay(day(-2), today), 'today', 'a late plant waits today');
  assert.deepEqual([0, 1, 2, 10, 11].map(ago), ['today', 'yesterday', 'two days ago', 'ten days ago', '11 days ago']);
  assert.equal(fullDate(day(10), today), 'Monday, January 4');
  assert.equal(fullDate(day(365), today), 'Saturday, December 25, 2027', 'a date a year off says which year');
  assert.equal(onDay(day(365), today), 'on December 25, 2027');
  assert.equal(every(1), 'every day');
  assert.equal(every(10), 'every 10 days');
});

test('the line under a plant that is due', () => {
  const line = (checks, previous = []) => dueText(plant, plantStatus(plant, checks, today, previous), checks, today, previous);
  assert.equal(line([]), 'Kitchen. New here. Feel its soil to start.');
  assert.equal(line([check(7)]), 'Kitchen. Watered seven days ago.');
  assert.equal(line([check(7, 'skipped')]), 'Kitchen. Still moist seven days ago.');
  assert.equal(line([check(8)]), 'Kitchen. One day late.');
  assert.equal(line([check(20)]), 'Kitchen. 13 days late.');
  assert.equal(line([], [{ checked_at: day(-7).toISOString(), result: 'watered' }]), 'Kitchen. Last checked seven days ago, in its last home.');
  assert.equal(dueText({ ...plant, room: '' }, plantStatus(plant, [], today), [], today), 'New here. Feel its soil to start.');
});

test('next day labels and history lines', () => {
  assert.equal(nextLabel(plantStatus(plant, [], today), today), 'Today');
  assert.equal(nextLabel(plantStatus(plant, [check(9)], today), today), 'Today');
  assert.equal(nextLabel(plantStatus(plant, [check(6)], today), today), 'Tomorrow');
  assert.equal(nextLabel(plantStatus(plant, [check(3)], today), today), 'Tuesday');
  assert.equal(nextLabel(plantStatus(plant, [check(0)], today), today), 'January 1');
  const all = [check(0), check(3, 'skipped'), check(9), check(9)];
  assert.equal(historyText(all[0], all.slice(1)), 'Nine days after the last time');
  assert.equal(historyText(all[1], all.slice(2)), 'Still moist, so you left it');
  assert.equal(historyText(all[2], all.slice(3)), 'Again on the same day');
  assert.equal(historyText(all[3], []), 'Your first watering');
  assert.equal(lastText([], today), 'Not checked yet.');
});
