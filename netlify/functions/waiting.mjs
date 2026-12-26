// Somebody without a card wants to hear when they can join.
//   POST /api/waiting { email }
// Kept until they've been told or have joined, eight months at most. The answer never says whether the
// address was on the list already, or has an account.
import { admin, looksLikeEmail, readJson, reply } from '../shared.mjs';

export const config = { path: '/api/waiting', method: 'POST', rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ['ip', 'domain'] } };

export default async function handler(req, _context, deps = {}) {
  if (req.method !== 'POST') return reply(405, { error: 'method' }, { allow: 'POST' });
  const { email } = await readJson(req);
  const address = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!looksLikeEmail(address)) return reply(400, { error: 'email' });
  const { data, error } = await admin(deps).rpc('wait_for_opening', { p_email: address });
  if (error) {
    console.error('waiting failed:', error.message);
    return reply(503, { error: 'down' });
  }
  return data ? reply(200, { listed: true }) : reply(429, { error: 'listfull' });
}
