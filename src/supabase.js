// The browser's Supabase client. Only public values: the project URL and the publishable key.
// Row Level Security in the database is what protects the data.
import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
if (!url || !key) throw new Error('Missing VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY');

export const supabase = createClient(url, key, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    // PKCE returns magic-link sign-ins as ?code=… rather than #access_token=…, which would
    // collide with the app's #/ routes.
    flowType: 'pkce',
    detectSessionInUrl: true,
  },
});
