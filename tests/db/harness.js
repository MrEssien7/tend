// Runs the real migrations in an in-process Postgres (PGlite) and lets tests act as a given user,
// the way PostgREST does: switch to the anon/authenticated/service_role role and set the JWT sub.
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readFile, readdir } from 'node:fs/promises';

const root = new URL('../../', import.meta.url);

export async function freshDb() {
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(await readFile(new URL('tests/db/supabase-stub.sql', root), 'utf8'));
  const dir = new URL('supabase/migrations/', root);
  for (const f of (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()) {
    await db.exec(await readFile(new URL(f, dir), 'utf8'));
  }
  return db;
}

// Creates an auth user (the trigger makes the profile) and returns its id.
export async function createUser(db, email) {
  const { rows } = await db.query('insert into auth.users (email) values ($1) returning id', [email]);
  return rows[0].id;
}

// Run SQL as a request from: a signed-in user (uuid), 'anon', or 'service_role'.
// Each call is its own transaction, like one API request.
export function as(db, who) {
  const role = who === 'anon' || who === 'service_role' ? who : 'authenticated';
  const sub = role === 'authenticated' ? who : '';
  return async (sql, params = []) =>
    db.transaction(async (tx) => {
      await tx.exec(`set local role ${role}`);
      await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [sub]);
      return tx.query(sql, params);
    });
}
