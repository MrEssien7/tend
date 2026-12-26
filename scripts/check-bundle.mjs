// Fails the build if anything secret ended up in dist/: any Supabase secret key (sb_secret_…),
// a legacy service_role JWT, or the exact value of SUPABASE_SECRET_KEY when it's set locally.
// Also if the privacy page has nobody to write to.
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CONTACT } from '../src/about.js';

if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(CONTACT)) {
  console.error('The privacy page has no address to write to. Put one in CONTACT in src/about.js, then build again.');
  process.exit(1);
}

const secret = process.env.SUPABASE_SECRET_KEY;
const patterns = [/sb_secret_[A-Za-z0-9_-]+/, /"role"\s*:\s*"service_role"/];

async function* files(dir) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* files(p);
    else yield p;
  }
}

const leaks = [];
for await (const f of files('dist')) {
  const text = await readFile(f, 'latin1');
  if (secret && text.includes(secret)) leaks.push(`${f}: contains SUPABASE_SECRET_KEY`);
  // The page anyone can play with has no business knowing where the database is.
  if (/dist\/try\//.test(f) && /supabase\.co|sb_publishable_/.test(text)) leaks.push(`${f}: the try-out can reach the database`);
  for (const re of patterns) if (re.test(text)) leaks.push(`${f}: matches ${re}`);
  // Legacy keys are JWTs; decode any in the bundle and check their role.
  for (const jwt of text.match(/eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g) ?? []) {
    try {
      if (JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url')).role === 'service_role') leaks.push(`${f}: service_role JWT`);
    } catch {}
  }
}

if (leaks.length) {
  console.error('Secret found in the front-end bundle:\n' + leaks.join('\n'));
  process.exit(1);
}
console.log(`check-bundle: no secrets in dist/${secret ? '' : ' (SUPABASE_SECRET_KEY not set, pattern checks only)'}`);
