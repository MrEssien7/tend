// Scheduled: keeps the free Supabase project from pausing. Supabase pauses free projects after a
// week of low activity and says "a few user requests to the database each day" is enough, so this
// runs a real database query three times a day. If a daily reminder email is ever added, it goes
// here too.
import { createClient } from '@supabase/supabase-js';

export const config = { schedule: '0 */8 * * *' };

export default async function handler(_req, _context, deps = {}) {
  const supabase =
    deps.supabase ??
    createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { count, error } = await supabase.from('plants').select('id', { count: 'exact', head: true });
  if (error) {
    console.error('keep-awake query failed:', error.message);
    return new Response('failed', { status: 500 });
  }
  console.log(`keep-awake ok: ${count} plants`);
  return new Response('ok');
}
