// Scheduled, hourly. Three jobs:
// 1. Keep the free Supabase project awake: every run queries the database. Supabase pauses free
//    projects after a week of low activity; "a few user requests to the database each day" is enough.
// 2. Reminders: in each owner's 08:00–11:59 window, if a plant is worth an email today, send one via
//    Resend. email_sends makes it at most one per owner per local day, even across retries.
// 3. Forget what has run out, such as addresses that asked for a code a week ago and never used it.
import { admin, appUrl as urlOf, sendEmail } from '../shared.mjs';
import { ymdIn, validTimeZone } from '../../src/calendar.js';
import { inSendWindow, renderDigest, worthWriting } from '../../src/digest.js';

export const config = { schedule: '0 * * * *' };

// Of the 100 emails a day on Resend's free plan, 40 are kept for people signing in. Who doesn't get a
// reminder today gets it tomorrow.
const REMINDERS = 60;

export default async function handler(_req, _context, deps = {}) {
  const supabase = admin(deps);
  const now = deps.now ?? new Date();
  const apiKey = deps.resendKey ?? process.env.RESEND_API_KEY;
  const appUrl = urlOf(deps);

  const { data: owners, error } = await supabase.rpc('daily_digest_candidates');
  if (error) {
    console.error('daily: database query failed:', error.message);
    return new Response('db failed', { status: 500 });
  }
  const used = await supabase.rpc('emails_today');
  if (used.error) console.error('daily: emails_today failed:', used.error.message);
  let room = REMINDERS - (used.data ?? 0);
  const log = { owners: owners.length, sent: 0, skipped: 0, waiting: 0, failed: 0, cleaned: 0 };

  for (const o of owners) {
    const tz = validTimeZone(o.timezone) ? o.timezone : 'UTC';
    if (!inSendWindow(now, tz)) continue;
    const due = worthWriting(o.plants, tz, now, o.last_sent);
    if (!due.length) continue;
    if (!apiKey) {
      log.skipped++;
      continue;
    }
    if (room <= 0) {
      log.waiting++;
      continue;
    }
    // Claim today's send first; a duplicate key means this owner already got today's email.
    const today = ymdIn(now, tz);
    const claim = await supabase.from('email_sends').insert({ owner_id: o.owner_id, local_date: today });
    if (claim.error) {
      if (claim.error.code !== '23505') console.error('daily: claim failed:', claim.error.message);
      continue;
    }
    try {
      const quiet = `${appUrl}/api/quiet?key=${o.quiet_key}`;
      // Mail apps show their own Unsubscribe button for these two headers.
      const headers = { 'List-Unsubscribe': `<${quiet}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' };
      await sendEmail({ to: [o.email], headers, ...renderDigest(due, appUrl, quiet) }, { ...deps, resendKey: apiKey });
      log.sent++;
      room--;
    } catch (ex) {
      // Release the claim so the next hourly run retries.
      await supabase.from('email_sends').delete().eq('owner_id', o.owner_id).eq('local_date', today);
      console.error('daily: send failed:', ex.message);
      log.failed++;
    }
  }

  if (log.waiting) console.error(`daily: ${log.waiting} reminders wait for tomorrow. Time for a bigger Resend plan.`);

  const stale = await supabase.rpc('sweep');
  if (stale.error) console.error('daily: sweep failed:', stale.error.message);
  for (const { id } of stale.data ?? []) {
    const { error: kept } = await supabase.auth.admin.deleteUser(id);
    if (kept) console.error('daily: could not delete an unused address:', kept.message);
    else log.cleaned++;
  }
  console.log(`daily: ${JSON.stringify(log)}${apiKey ? '' : ' (RESEND_API_KEY not set, no emails)'}`);
  return new Response(JSON.stringify(log), { headers: { 'content-type': 'application/json' } });
}
