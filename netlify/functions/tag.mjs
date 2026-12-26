// GET /api/tag/<code>: what anyone who scans a pot's tag may see. The plant's public name, who grew it
// if they agreed, and which drawing and care facts belong to it. Never who has it, or when it was watered.
import { admin, reply } from '../shared.mjs';
import { careIdOf } from '../../src/care.js';
import { lookOf } from '../../src/look.js';

export const config = { path: '/api/tag/:code', method: 'GET' };

export default async function handler(req, context, deps = {}) {
  const code = context.params?.code ?? new URL(req.url).pathname.split('/').pop();
  if (!/^[a-hjkmnp-z2-9]{8}$/.test(code)) return reply(404, { error: 'unknown' });
  const { data, error } = await admin(deps).rpc('tag_face', { p_code: code });
  if (error) {
    console.error('tag_face failed:', error.message);
    return reply(503, { error: 'down' });
  }
  if (!data) return reply(404, { error: 'unknown' });
  // The same for everybody, so Netlify can answer the next scan without asking the database.
  return reply(200, { name: data.name, grower: data.grower, look: lookOf(data), care: careIdOf(data) }, {
    'cache-control': 'public, max-age=0, must-revalidate',
    'netlify-cdn-cache-control': 'public, max-age=60, stale-while-revalidate=600',
  });
}
