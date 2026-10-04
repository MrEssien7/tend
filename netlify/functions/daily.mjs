// Scheduled, hourly. Two jobs:
// 1. Keep the free Supabase project awake: every run queries the database. Supabase pauses free
//    projects after a week of low activity; "a few user requests to the database each day" is enough.
// 2. Daily reminder: in each owner's 08:00–11:59 window, if any plant is due, send one email via
//    Resend. email_sends makes it at most one per owner per local day, even across retries.
import { createClient } from '@supabase/supabase-js';
import { ymdIn, validTimeZone } from '../../src/calendar.js';
import { duePlants, inSendWindow, renderDigest } from '../../src/digest.js';

export const config = { schedule: '0 * * * *' };

const FROM = 'Tend <tend@mail.edimaessien.dev>';

async function sendWithResend(apiKey, msg, fetchImpl) {
  const res = await fetchImpl('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
    body: JSON.stringify(msg),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

export default async function handler(_req, _context, deps = {}) {
  const supabase =
    deps.supabase ??
    createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const now = deps.now ?? new Date();
  const apiKey = deps.resendKey ?? process.env.RESEND_API_KEY;
  const appUrl = deps.appUrl ?? process.env.URL ?? 'https://plants.edimaessien.dev';
  const fetchImpl = deps.fetch ?? fetch;

  const { data: owners, error } = await supabase.rpc('daily_digest_candidates');
  if (error) {
    console.error('daily: database query failed:', error.message);
    return new Response('db failed', { status: 500 });
  }
  const log = { owners: owners.length, sent: 0, skipped: 0, failed: 0 };

  for (const o of owners) {
    const tz = validTimeZone(o.timezone) ? o.timezone : 'UTC';
    if (!inSendWindow(now, tz)) continue;
    const due = duePlants(o.plants, tz, now);
    if (!due.length) continue;
    if (!apiKey) {
      log.skipped++;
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
      const { subject, text, html } = renderDigest(due, appUrl);
      await sendWithResend(apiKey, { from: FROM, to: [o.email], subject, text, html }, fetchImpl);
      log.sent++;
    } catch (ex) {
      // Release the claim so the next hourly run retries.
      await supabase.from('email_sends').delete().eq('owner_id', o.owner_id).eq('local_date', today);
      console.error('daily: send failed:', ex.message);
      log.failed++;
    }
  }
  console.log(`daily: ${JSON.stringify(log)}${apiKey ? '' : ' (RESEND_API_KEY not set, no emails)'}`);
  return new Response(JSON.stringify(log), { headers: { 'content-type': 'application/json' } });
}
