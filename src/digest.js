// The daily reminder email: who gets one, when, and what it says. Pure, so tests and the scheduled
// function share it. Due uses the app's rule: next check today or earlier, or never checked.
import { addDaysYmd, daysBetweenYmd, feedEvents, ymdIn } from './calendar.js';

// Send from 08:00 local time. Later runs that morning catch up if 8 o'clock was missed; after noon
// the day is skipped rather than sending a "morning" email at night.
export const SEND_FROM_HOUR = 8;
export const SEND_UNTIL_HOUR = 12;

export function localHour(now, timeZone) {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' }).format(now));
}

export function inSendWindow(now, timeZone) {
  const h = localHour(now, timeZone);
  return h >= SEND_FROM_HOUR && h < SEND_UNTIL_HOUR;
}

export function duePlants(plants, timeZone, now) {
  const today = ymdIn(now, timeZone);
  return feedEvents(plants ?? [], timeZone, now)
    .filter((e) => e.neverChecked || e.nextCheck <= today)
    .sort((a, b) => b.overdue - a.overdue || Number(b.neverChecked) - Number(a.neverChecked) || a.name.localeCompare(b.name));
}

// How many days a plant has been waiting when Tend writes about it: on the day, three days later, and
// then once a week. After the last one it stays quiet until the plant is checked.
export const WRITE_AFTER = [0, 3, 10, 17, 24];
const LAST = WRITE_AFTER.at(-1);

// The plants worth an email today, or none. One that should have been written about on a day without an
// email (they were off, or the day's emails ran out) still counts the next morning.
export function worthWriting(plants, timeZone, now, lastSent = null) {
  const today = ymdIn(now, timeZone);
  const waiting = duePlants(plants, timeZone, now).map((e) => {
    const { since } = plants.find((p) => p.id === e.plantId);
    // A plant nobody has checked yet starts waiting the morning after it was added.
    const from = e.nextCheck ?? (since ? addDaysYmd(ymdIn(since, timeZone), 1) : today);
    return { ...e, from, waited: daysBetweenYmd(from, today) };
  });
  const calls = (e) => WRITE_AFTER.some((n) => n <= e.waited && (!lastSent || addDaysYmd(e.from, n) > lastSent));
  if (!waiting.some(calls)) return [];
  return waiting.filter((e) => e.waited >= 0 && (e.waited <= LAST || calls(e))).map((e) => ({ ...e, last: e.waited >= LAST }));
}

export const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const when = (e) => (e.neverChecked ? 'never checked' : e.overdue ? `${e.overdue} day${e.overdue === 1 ? '' : 's'} overdue` : 'due today');

// Every email looks the same: the app's ground, its ink, and one column.
export const frame = (inside) => `<!doctype html><html lang="en"><body style="margin:0;padding:28px 16px;background:#f6e3d3;color:#2a1c16;font-family:Onest,system-ui,-apple-system,'Segoe UI',sans-serif;font-size:17px;line-height:1.42">
<div style="max-width:520px;margin:0 auto">
${inside}
</div></body></html>`;

// quietUrl: where the person can stop these emails, without signing in.
export function renderDigest(due, appUrl, quietUrl = `${appUrl}/#/settings`) {
  const n = due.length;
  const over = due.filter((e) => e.last).map((e) => e.name);
  const bye = over.length ? `Tend won’t write about ${over.length > 1 ? `${over.slice(0, -1).join(', ')} or ${over.at(-1)}` : over[0]} again until you check it.` : '';
  const subject = n === 1 ? `Tend: check ${due[0].name} today` : `Tend: ${n} plants to check today`;
  const link = (e) => `${appUrl}/#/plant/${e.plantId}`;
  const text = [
    n === 1 ? '1 plant to check today:' : `${n} plants to check today:`,
    '',
    ...due.map((e) => `- ${e.name} (${when(e)}): ${link(e)}`),
    '',
    'Feel the soil, then tap Dry or Moist.',
    ...(bye ? [bye] : []),
    `Tend · ${appUrl}`,
    `Stop these emails: ${quietUrl}`,
  ].join('\n');
  const html = frame(`<p style="margin:0 6px 16px;font-size:23px;line-height:1.26;font-weight:600;letter-spacing:-.02em">${n === 1 ? '1 plant is' : `${n} plants are`} waiting today</p>
${due
  .map(
    (e) => `<a href="${escHtml(link(e))}" style="display:block;margin:0 0 10px;padding:16px 22px;border-radius:28px;background:#fffbf7;color:#2a1c16;text-decoration:none">
<span style="display:block;font-weight:600">${escHtml(e.name)}</span>
<span style="display:block;color:${e.overdue ? '#b4492a' : '#6f5a50'};font-size:15.5px">${escHtml(when(e))}</span></a>`,
  )
  .join('\n')}
<p style="margin:18px 6px 0;color:#6f5a50;font-size:15.5px">Feel the soil, then tap Dry or Moist.${bye ? ` ${escHtml(bye)}` : ''} <a href="${escHtml(quietUrl)}" style="color:#6f5a50">Stop these emails</a></p>`);
  return { subject, text, html };
}
