// Pure check rules. No storage, no DOM, so the same code runs in the browser, in tests and in
// Netlify Functions. Field names match the database columns (snake_case) so rows need no mapping.

const DAY = 86400000;

function startOfDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

// Whole calendar days from a to b in local time. Rounding absorbs daylight-saving shifts.
export function daysBetween(a, b) {
  return Math.round((startOfDay(b) - startOfDay(a)) / DAY);
}

export function addDays(d, n) {
  const x = startOfDay(d);
  x.setDate(x.getDate() + n);
  return x;
}

// Checks for one plant, newest first.
export function checksFor(plantId, checks) {
  return checks
    .filter((c) => c.plant_id === plantId)
    .sort((a, b) => new Date(b.checked_at) - new Date(a.checked_at));
}

// Next check = last check (watered or skipped) + check interval. No checks yet = due now.
// `previous` holds a claimed plant's "previous home" checks ({ checked_at, result }, from
// previous_checks()). They count toward the next check date only: "Watered" and the interval
// suggestion use the current owner's own checks.
// due:  next check is today or earlier (daysOverdue says how late)
// soon: next check is tomorrow
// fine: otherwise
export function plantStatus(plant, checks, now = new Date(), previous = []) {
  const mine = checksFor(plant.id, checks);
  const times = [...mine, ...previous].map((c) => new Date(c.checked_at));
  const lastCheck = times.length ? new Date(Math.max(...times)) : null;
  const watered = mine.find((c) => c.result === 'watered');
  const lastWatered = watered ? new Date(watered.checked_at) : null;
  const daysSinceWatered = lastWatered ? daysBetween(lastWatered, now) : null;
  if (!lastCheck) {
    return { status: 'due', lastCheck, lastWatered, daysSinceWatered, nextCheck: null, daysUntilDue: null, daysOverdue: 0 };
  }
  const nextCheck = addDays(lastCheck, plant.check_interval_days);
  const daysUntilDue = daysBetween(now, nextCheck);
  const status = daysUntilDue <= 0 ? 'due' : daysUntilDue === 1 ? 'soon' : 'fine';
  return { status, lastCheck, lastWatered, daysSinceWatered, nextCheck, daysUntilDue, daysOverdue: Math.max(0, -daysUntilDue) };
}

const RANK = { due: 0, soon: 1, fine: 2 };

// Due first (never checked, then most overdue), then soon, then fine by next check date. Name breaks ties.
export function sortByUrgency(items) {
  return [...items].sort((a, b) => {
    const r = RANK[a.status.status] - RANK[b.status.status];
    if (r) return r;
    const ua = a.status.daysUntilDue ?? -Infinity;
    const ub = b.status.daysUntilDue ?? -Infinity;
    if (ua !== ub) return ua - ub;
    return a.plant.name.localeCompare(b.plant.name);
  });
}

function median(nums) {
  const s = [...nums].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// Learn the interval from the owner's own history: the median number of days between consecutive
// "watered" checks, rounded to whole days (halves round up). Skips are ignored. Needs 3+ waterings on
// distinct days; same-day repeats count once. Returns null when there isn't enough history or the
// suggestion equals the current interval.
export function suggestInterval(plant, checks) {
  const days = [];
  for (const c of checksFor(plant.id, checks).reverse()) {
    if (c.result !== 'watered') continue;
    const d = startOfDay(c.checked_at);
    if (!days.length || daysBetween(days[days.length - 1], d) > 0) days.push(d);
  }
  if (days.length < 3) return null;
  const gaps = days.slice(1).map((d, i) => daysBetween(days[i], d));
  const med = median(gaps);
  const suggested = Math.max(1, Math.round(med));
  if (suggested === plant.check_interval_days) return null;
  return { suggested, median: med, gaps, waterings: days.length };
}
