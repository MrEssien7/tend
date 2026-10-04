// Builds the private iCalendar feed. Pure: no network, no clock unless passed in, so the Netlify
// Function and the tests share it. Dates are calendar days in the owner's timezone, the same rule
// as status.js: next check = last check + interval; never checked = today.

const DAY = 86400000;

// 'YYYY-MM-DD' for an instant, in a given IANA timezone.
export function ymdIn(instant, timeZone) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(instant));
}

export function addDaysYmd(ymd, n) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) + n * DAY).toISOString().slice(0, 10);
}

export function daysBetweenYmd(a, b) {
  const t = (s) => Date.UTC(...s.split('-').map((v, i) => (i === 1 ? v - 1 : +v)));
  return Math.round((t(b) - t(a)) / DAY);
}

export function validTimeZone(tz) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

// One event per active plant. Overdue plants are placed on today, so they stay visible instead of
// sliding into the past.
export function feedEvents(plants, timeZone, now = new Date()) {
  const today = ymdIn(now, timeZone);
  return plants.map((p) => {
    const next = p.last_checked_at ? addDaysYmd(ymdIn(p.last_checked_at, timeZone), p.check_interval_days) : null;
    const overdue = next ? Math.max(0, daysBetweenYmd(next, today)) : 0;
    return {
      plantId: p.id,
      name: p.name,
      date: next && next > today ? next : today,
      nextCheck: next,
      overdue,
      neverChecked: !next,
      intervalDays: p.check_interval_days,
      lastCheckedAt: p.last_checked_at,
    };
  });
}

/* ---------- iCalendar text (RFC 5545) ---------- */

const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const compactDate = (ymd) => ymd.replaceAll('-', '');
const stamp = (d) => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

// Lines longer than 75 octets are folded with CRLF + space, without splitting a UTF-8 character.
function fold(line) {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out = [];
  let cur = '';
  let len = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (len + n > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = '';
      len = 0;
    }
    cur += ch;
    len += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}

export function buildCalendar({ plants, timeZone, now = new Date(), appUrl }) {
  const events = feedEvents(plants, timeZone, now);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Tend//plants.edimaessien.dev//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Tend',
    'X-WR-CALDESC:When to check each plant. From plants.edimaessien.dev.',
    `X-WR-TIMEZONE:${timeZone}`,
    // Hints only. Google ignores these and refreshes on its own schedule.
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
  ];
  for (const e of events) {
    const why = e.neverChecked
      ? 'Never checked yet.'
      : e.overdue
        ? `Was due ${e.nextCheck} (${e.overdue} day${e.overdue === 1 ? '' : 's'} overdue).`
        : `Last checked ${ymdIn(e.lastCheckedAt, timeZone)}.`;
    lines.push(
      'BEGIN:VEVENT',
      // Stable per plant, so logging a check moves the event instead of adding another.
      `UID:plant-${e.plantId}@plants.edimaessien.dev`,
      `DTSTAMP:${stamp(now)}`,
      ...(e.lastCheckedAt ? [`LAST-MODIFIED:${stamp(e.lastCheckedAt)}`] : []),
      `DTSTART;VALUE=DATE:${compactDate(e.date)}`,
      `DTEND;VALUE=DATE:${compactDate(addDaysYmd(e.date, 1))}`,
      `SUMMARY:${esc(`Check: ${e.name}`)}`,
      `DESCRIPTION:${esc(`${why} Checked every ${e.intervalDays} day${e.intervalDays === 1 ? '' : 's'}.${appUrl ? ` Log it: ${appUrl}/#/plant/${e.plantId}` : ''}`)}`,
      ...(appUrl ? [`URL:${appUrl}/#/plant/${e.plantId}`] : []),
      'TRANSP:TRANSPARENT',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}
