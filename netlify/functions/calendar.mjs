// GET /calendar/<token>.ics: the owner's private calendar feed. Uses the secret key server-side; the
// token is looked up by its SHA-256 hash inside calendar_feed(). Unknown and revoked tokens get the
// same 404.
import { createClient } from '@supabase/supabase-js';
import { buildCalendar, validTimeZone } from '../../src/calendar.js';

export const config = { path: '/calendar/:file' };

const notFound = () => new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });

export default async function handler(req, context, deps = {}) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('Method not allowed', { status: 405, headers: { allow: 'GET, HEAD' } });
  const file = context.params?.file ?? new URL(req.url).pathname.split('/').pop();
  const m = /^([0-9a-f]{64})\.ics$/.exec(file ?? '');
  if (!m) return notFound();

  const supabase =
    deps.supabase ??
    createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await supabase.rpc('calendar_feed', { p_token: m[1] });
  if (error) {
    console.error('calendar_feed failed:', error.message);
    return new Response('Calendar unavailable', { status: 503, headers: { 'cache-control': 'no-store', 'retry-after': '3600' } });
  }
  if (!data) return notFound();

  const timeZone = validTimeZone(data.timezone) ? data.timezone : 'UTC';
  const body = buildCalendar({ plants: data.plants, timeZone, now: deps.now ?? new Date(), appUrl: deps.appUrl ?? process.env.URL });
  return new Response(req.method === 'HEAD' ? null : body, {
    headers: {
      'content-type': 'text/calendar; charset=utf-8',
      'content-disposition': 'inline; filename="tend.ics"',
      // The URL is the secret: keep it out of shared caches and search engines.
      'cache-control': 'private, no-store',
      'x-robots-tag': 'noindex',
      'referrer-policy': 'no-referrer',
    },
  });
}
