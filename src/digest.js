// The daily reminder email: who gets one, when, and what it says. Pure, so tests and the scheduled
// function share it. Due uses the app's rule: next check today or earlier, or never checked.
import { feedEvents, ymdIn } from './calendar.js';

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

const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const when = (e) => (e.neverChecked ? 'never checked' : e.overdue ? `${e.overdue} day${e.overdue === 1 ? '' : 's'} overdue` : 'due today');

export function renderDigest(due, appUrl) {
  const n = due.length;
  const subject = n === 1 ? `Tend: check ${due[0].name} today` : `Tend: ${n} plants to check today`;
  const link = (e) => `${appUrl}/#/plant/${e.plantId}`;
  const text = [
    n === 1 ? '1 plant to check today:' : `${n} plants to check today:`,
    '',
    ...due.map((e) => `- ${e.name} (${when(e)}): ${link(e)}`),
    '',
    'Check the soil, then tap Dry, watered or Moist, skipped.',
    `Tend · ${appUrl}`,
  ].join('\n');
  const html = `<!doctype html><html><body style="margin:0;padding:24px 16px;background:#F4F1EA;color:#12354E;font-family:Geist,system-ui,-apple-system,'Segoe UI',sans-serif;font-size:16px;line-height:1.5">
<div style="max-width:520px;margin:0 auto">
<p style="margin:0 0 16px;font-weight:600">${n === 1 ? '1 plant' : `${n} plants`} to check today</p>
${due
  .map(
    (e) => `<a href="${escHtml(link(e))}" style="display:block;margin:0 0 10px;padding:14px 16px;border-radius:14px;background:#fff;border:1px solid ${e.overdue || e.neverChecked ? '#F9C1CE' : '#D8D0C0'};color:#12354E;text-decoration:none">
<span style="display:block;font-weight:600">${escHtml(e.name)}</span>
<span style="display:block;color:#4F6470;font-size:14px">${escHtml(when(e))} · tap to log</span></a>`,
  )
  .join('\n')}
<p style="margin:18px 0 0;color:#4F6470;font-size:13px">Check the soil, then tap Dry, watered or Moist, skipped. Sent by Tend because something is due today.</p>
</div></body></html>`;
  return { subject, text, html };
}
