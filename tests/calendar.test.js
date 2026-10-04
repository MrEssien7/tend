import { test } from 'node:test';
import assert from 'node:assert/strict';
import ICAL from 'ical.js';
import { buildCalendar, feedEvents, ymdIn, addDaysYmd } from '../src/calendar.js';
import handler from '../netlify/functions/calendar.mjs';

const TZ = 'America/Detroit';
const now = new Date('2026-10-10T16:00:00Z'); // noon in Detroit, Oct 10
const p = (id, name, d, last) => ({ id, name, check_interval_days: d, last_checked_at: last });

test('dates are calendar days in the owner’s timezone, not UTC', () => {
  // 02:00 UTC on Oct 5 is still the evening of Oct 4 in Detroit.
  assert.equal(ymdIn('2026-10-05T02:00:00Z', TZ), '2026-10-04');
  const [e] = feedEvents([p('a', 'A', 7, '2026-10-05T02:00:00Z')], TZ, now);
  assert.equal(e.nextCheck, '2026-10-11');
  assert.equal(e.date, '2026-10-11');
});

test('never checked and overdue plants land on today', () => {
  const [never, late, todayDue] = feedEvents(
    [p('n', 'N', 3, null), p('l', 'L', 3, '2026-10-01T15:00:00Z'), p('t', 'T', 3, '2026-10-07T15:00:00Z')],
    TZ,
    now,
  );
  assert.deepEqual([never.date, never.neverChecked], ['2026-10-10', true]);
  assert.deepEqual([late.date, late.nextCheck, late.overdue], ['2026-10-10', '2026-10-04', 6]);
  assert.deepEqual([todayDue.date, todayDue.overdue], ['2026-10-10', 0]);
});

test('addDaysYmd crosses months and DST safely', () => {
  assert.equal(addDaysYmd('2026-10-30', 3), '2026-11-02');
  assert.equal(addDaysYmd('2026-03-07', 2), '2026-03-09');
});

test('feed parses as valid iCalendar with one all-day event per plant', () => {
  const ics = buildCalendar({
    plants: [p('11111111-1111-4111-8111-111111111111', 'Monstera', 7, '2026-10-08T15:00:00Z'), p('22222222-2222-4222-8222-222222222222', 'Fern, “big”; hall', 3, null)],
    timeZone: TZ,
    now,
    appUrl: 'https://plants.edimaessien.dev',
  });
  assert.ok(ics.includes('\r\n') && !/[^\r]\n/.test(ics), 'CRLF line endings');
  for (const line of ics.split('\r\n')) assert.ok(new TextEncoder().encode(line).length <= 75, `line too long: ${line}`);
  const cal = new ICAL.Component(ICAL.parse(ics));
  const events = cal.getAllSubcomponents('vevent').map((v) => new ICAL.Event(v));
  assert.equal(events.length, 2);
  const byName = Object.fromEntries(events.map((e) => [e.summary, e]));
  const m = byName['Check: Monstera'];
  assert.ok(m.startDate.isDate, 'all-day');
  assert.equal(m.startDate.toString(), '2026-10-15');
  assert.equal(m.endDate.toString(), '2026-10-16');
  assert.equal(m.uid, 'plant-11111111-1111-4111-8111-111111111111@plants.edimaessien.dev');
  assert.ok(byName['Check: Fern, “big”; hall'], 'commas and semicolons survive escaping');
  assert.match(m.description, /plants\.edimaessien\.dev\/#\/plant\/1111/);
});

test('long names are folded without breaking UTF-8 and unfold intact', () => {
  const name = 'Plante très très très longue avec des accents éèê et des emoji 🌿🌿🌿 encore';
  const ics = buildCalendar({ plants: [p('x', name, 3, null)], timeZone: TZ, now });
  const ev = new ICAL.Event(new ICAL.Component(ICAL.parse(ics)).getFirstSubcomponent('vevent'));
  assert.equal(ev.summary, `Check: ${name}`);
});

test('the feed never includes notes or rooms (calendar_feed doesn’t return them)', () => {
  const ics = buildCalendar({ plants: [{ ...p('x', 'A', 3, null), notes: 'SECRET', room: 'Bedroom' }], timeZone: TZ, now });
  assert.ok(!ics.includes('SECRET') && !ics.includes('Bedroom'));
});

/* ---------- Function ---------- */

const token = 'a'.repeat(64);
const call = (path, rpc, method = 'GET') =>
  handler(new Request(`https://x.test${path}`, { method }), { params: { file: path.split('/').pop() } }, {
    supabase: { rpc: async (name, args) => (assert.equal(name, 'calendar_feed'), rpc(args)) },
    now,
    appUrl: 'https://plants.edimaessien.dev',
  });

test('function: malformed paths 404 without touching the database', async () => {
  for (const path of ['/calendar/abc.ics', `/calendar/${token}`, `/calendar/${token.toUpperCase()}.ics`, `/calendar/${token}.ics.bak`]) {
    const res = await call(path, () => assert.fail('should not query'));
    assert.equal(res.status, 404, path);
  }
});

test('function: unknown or revoked token 404s; database error 503s', async () => {
  assert.equal((await call(`/calendar/${token}.ics`, async () => ({ data: null, error: null }))).status, 404);
  const err = await call(`/calendar/${token}.ics`, async () => ({ data: null, error: { message: 'down' } }));
  assert.equal(err.status, 503);
});

test('function: valid token returns a private, uncached calendar', async () => {
  const res = await call(`/calendar/${token}.ics`, async ({ p_token }) => {
    assert.equal(p_token, token);
    return { data: { timezone: TZ, plants: [p('a', 'Monstera', 7, '2026-10-08T15:00:00Z')] }, error: null };
  });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /^text\/calendar/);
  assert.match(res.headers.get('cache-control'), /no-store/);
  assert.equal(res.headers.get('x-robots-tag'), 'noindex');
  assert.match(await res.text(), /SUMMARY:Check: Monstera/);
});

test('function: a bad stored timezone falls back to UTC instead of failing', async () => {
  const res = await call(`/calendar/${token}.ics`, async () => ({ data: { timezone: 'Mars/Olympus', plants: [] }, error: null }));
  assert.equal(res.status, 200);
  assert.match(await res.text(), /X-WR-TIMEZONE:UTC/);
});
