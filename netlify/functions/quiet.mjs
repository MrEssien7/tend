// Turns off somebody's reminder emails from the link in one of them, without signing in.
//   POST /api/quiet?key=…   what a mail app's own Unsubscribe button does (RFC 8058), and the page below
//   GET  /api/quiet?key=…   shows a page with the button. Mail scanners open links, so opening changes nothing
import { admin, appUrl, reply } from '../shared.mjs';

export const config = { path: '/api/quiet' };

export default async function handler(req, _context, deps = {}) {
  const key = new URL(req.url).searchParams.get('key') ?? '';
  const real = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(key);
  if (req.method === 'GET') return new Response(null, { status: 302, headers: { location: `${appUrl(deps)}/#/quiet/${real ? key : ''}`, 'cache-control': 'no-store' } });
  if (req.method !== 'POST') return reply(405, { error: 'method' }, { allow: 'GET, POST' });
  if (!real) return reply(404, { error: 'unknown' });
  const { data, error } = await admin(deps).from('profiles').update({ reminders: false }).eq('quiet_key', key).select('id');
  if (error) {
    console.error('quiet failed:', error.message);
    return reply(503, { error: 'down' });
  }
  return data.length ? reply(200, { off: true }) : reply(404, { error: 'unknown' });
}
