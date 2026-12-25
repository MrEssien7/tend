// Every sentence Tend says about days and checks, in one place. Pure: dates in, words out.
import { daysBetween } from './status.js';

const LOCALE = 'en-CA'; // the app speaks English; Canadian order gives "Sunday, January 3"
const NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

export const number = (n) => NUMBERS[n] ?? String(n);
export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export const weekday = (d, width = 'long') => d.toLocaleDateString(LOCALE, { weekday: width }).replace('.', '');
export const monthName = (d, width = 'long') => d.toLocaleDateString(LOCALE, { month: width }).replace('.', '');
export const monthDay = (d) => `${monthName(d)} ${d.getDate()}`;
export const fullDay = (d) => `${weekday(d)}, ${monthDay(d)}`;
// A date close to a year away needs its year, or it reads as the one that just went by.
const year = (d, today) => (daysBetween(today, d) > 300 ? `, ${d.getFullYear()}` : '');
export const fullDate = (d, today) => fullDay(d) + year(d, today);

// "today", "tomorrow", "on Tuesday" inside a week, "on January 13" after that. A past day is today:
// a late plant is waiting now.
export function onDay(d, today) {
  const n = daysBetween(today, d);
  if (n <= 0) return 'today';
  if (n === 1) return 'tomorrow';
  return `on ${n < 7 ? weekday(d) : monthDay(d) + year(d, today)}`;
}

export function ago(n) {
  if (n <= 0) return 'today';
  if (n === 1) return 'yesterday';
  return `${number(n)} days ago`;
}

// What the last check was, for the line under a plant's name. `checks` are the owner's own, newest first.
export function lastText(checks, today, previous = []) {
  const last = checks[0];
  if (!last) {
    if (!previous.length) return 'Not checked yet.';
    return `Last checked ${ago(daysBetween(new Date(previous[0].checked_at), today))}, in its last home.`;
  }
  const when = ago(daysBetween(new Date(last.checked_at), today));
  return last.result === 'watered' ? `Watered ${when}.` : `Still moist ${when}.`;
}

// The line under the name of a plant that is waiting today.
export function dueText(plant, status, checks, today, previous = []) {
  const room = plant.room ? `${plant.room}. ` : '';
  if (status.nextCheck === null) return `${room}New here. Feel its soil to start.`;
  if (status.daysOverdue > 0) return `${room}${capital(number(status.daysOverdue))} day${status.daysOverdue === 1 ? '' : 's'} late.`;
  return `${room}${lastText(checks, today, previous)}`;
}

export const every = (days) => (days === 1 ? 'every day' : `every ${days} days`);

// When a plant is next felt, as a label: "Today", "Tomorrow", "Tuesday", "January 13".
export function nextLabel(status, today) {
  if (status.nextCheck === null || status.daysUntilDue <= 0) return 'Today';
  return capital(onDay(status.nextCheck, today).replace(/^on /, ''));
}

// One line of a plant's history. `older` are the checks before it, newest first.
export function historyText(check, older) {
  if (check.result !== 'watered') return 'Still moist, so you left it';
  const before = older.find((c) => c.result === 'watered');
  if (!before) return 'Your first watering';
  const gap = daysBetween(new Date(before.checked_at), new Date(check.checked_at));
  if (gap === 0) return 'Again on the same day';
  return `${capital(number(gap))} day${gap === 1 ? '' : 's'} after the last time`;
}
