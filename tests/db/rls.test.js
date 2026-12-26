// Row Level Security tests against the real migrations (PGlite). Each request runs as the API role
// PostgREST would use, so these prove what the anon key and a signed-in user can and can't do.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb, createUser, as } from './harness.js';

let db, me, other, buyer, asMe, asOther, asBuyer, asAnon, asService;

before(async () => {
  db = await freshDb();
  me = await createUser(db, 'owner@test.invalid');
  other = await createUser(db, 'second@test.invalid');
  buyer = await createUser(db, 'buyer@test.invalid');
  asMe = as(db, me);
  asOther = as(db, other);
  asBuyer = as(db, buyer);
  asAnon = as(db, 'anon');
  asService = as(db, 'service_role');
});

const DENIED = /permission denied|row-level security/;

async function newPlant(run = asMe, name = 'RLS plant') {
  const { rows } = await run(
    `insert into plants (name, room, check_interval_days, notes) values ($1, 'Room', 5, 'private note') returning id`,
    [name],
  );
  return rows[0].id;
}
async function newCheck(run, plantId, result = 'watered', note = null) {
  const { rows } = await run('insert into checks (plant_id, result, note) values ($1, $2, $3) returning id', [plantId, result, note]);
  return rows[0].id;
}
const count = async (run, sql, params) => (await run(sql, params)).rows.length;

/* ---------- Structure ---------- */

test('RLS is enabled on every table in public', async () => {
  const { rows } = await db.query(`
    select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`);
  assert.deepEqual(rows, []);
});

test('anon can use no table and no function in public', async () => {
  const tables = await db.query(`
    select table_name, privilege_type from information_schema.role_table_grants
    where table_schema = 'public' and grantee in ('anon', 'PUBLIC')`);
  assert.deepEqual(tables.rows, []);
  const cols = await db.query(`
    select table_name, column_name from information_schema.column_privileges
    where table_schema = 'public' and grantee in ('anon', 'PUBLIC')`);
  assert.deepEqual(cols.rows, []);
  const fns = await db.query(`
    select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')`);
  assert.deepEqual(fns.rows, []);
});

test('signed-in users can call exactly the intended functions', async () => {
  const { rows } = await db.query(`
    select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and has_function_privilege('authenticated', p.oid, 'execute')
    order by 1`);
  assert.deepEqual(rows.map((r) => r.proname), ['create_claim_token', 'give_plant', 'keep_plant', 'make_tag', 'mark_sold', 'previous_checks', 'previous_checks_mine', 'rotate_calendar_token']);
});

/* ---------- Logged out ---------- */

test('logged-out requests get nothing and can write nothing', async () => {
  await newPlant();
  for (const t of ['profiles', 'plants', 'checks', 'calendar_tokens', 'claim_tokens', 'transfers', 'email_sends', 'code_sends', 'waiting', 'devices']) {
    await assert.rejects(asAnon(`select * from ${t}`), DENIED, `anon select ${t}`);
  }
  await assert.rejects(asAnon(`insert into plants (name, check_interval_days) values ('x', 3)`), DENIED);
  await assert.rejects(asAnon(`select previous_checks(gen_random_uuid())`), DENIED);
  await assert.rejects(asAnon(`select rotate_calendar_token()`), DENIED);
});

/* ---------- Profiles ---------- */

test('profiles: each user sees only their own and can only change display_name', async () => {
  const { rows } = await asMe('select id from profiles');
  assert.deepEqual(rows.map((r) => r.id), [me]);
  await asMe(`update profiles set display_name = 'Me'`);
  const changed = await asOther(`update profiles set display_name = 'hijack' where id = $1 returning id`, [me]);
  assert.equal(changed.rows.length, 0);
  await assert.rejects(asMe(`update profiles set kind = 'organization'`), DENIED);
});

/* ---------- Plants ---------- */

test('a second user cannot read, change or claim my plants', async () => {
  const id = await newPlant();
  assert.equal(await count(asOther, 'select 1 from plants where id = $1', [id]), 0);
  assert.equal((await asOther(`update plants set name = 'hijack' where id = $1 returning id`, [id])).rows.length, 0);
  assert.equal((await asOther(`update plants set archived_at = now() where id = $1 returning id`, [id])).rows.length, 0);
  const { rows } = await db.query('select name, archived_at from plants where id = $1', [id]);
  assert.deepEqual(rows[0], { name: 'RLS plant', archived_at: null });
});

test('nobody can set or change owner_id, sold_at or created_at directly', async () => {
  const id = await newPlant();
  await assert.rejects(asMe(`insert into plants (owner_id, name, check_interval_days) values ($1, 'x', 3)`, [other]), DENIED);
  await assert.rejects(asMe(`update plants set owner_id = $1 where id = $2`, [other, id]), DENIED);
  await assert.rejects(asMe(`update plants set sold_at = now() where id = $1`, [id]), DENIED);
  await assert.rejects(asMe(`update plants set created_at = now() where id = $1`, [id]), DENIED);
});

test('plants cannot be deleted, only archived', async () => {
  const id = await newPlant();
  await assert.rejects(asMe('delete from plants where id = $1', [id]), DENIED);
  assert.equal((await asMe('update plants set archived_at = now() where id = $1 returning id', [id])).rows.length, 1);
});

/* ---------- Checks ---------- */

test('a second user cannot read, log, or delete checks on my plants', async () => {
  const id = await newPlant();
  const c = await newCheck(asMe, id, 'watered', 'my note');
  assert.equal(await count(asOther, 'select 1 from checks where plant_id = $1', [id]), 0);
  await assert.rejects(newCheck(asOther, id), DENIED);
  assert.equal((await asOther('delete from checks where id = $1 returning id', [c])).rows.length, 0);
  assert.equal(await count(asMe, 'select 1 from checks where id = $1', [c]), 1);
});

test('checks: owner_id and checked_at come from the server', async () => {
  const id = await newPlant();
  await assert.rejects(asMe(`insert into checks (plant_id, owner_id, result) values ($1, $2, 'watered')`, [id, other]), DENIED);
  await assert.rejects(asMe(`insert into checks (plant_id, result, checked_at) values ($1, 'watered', '2020-01-01')`, [id]), DENIED);
  await assert.rejects(asMe(`update checks set result = 'skipped' where plant_id = $1`, [id]), DENIED);
});

test('checks: no logging on archived plants; undo deletes my own check', async () => {
  const id = await newPlant();
  const c = await newCheck(asMe, id);
  assert.equal((await asMe('delete from checks where id = $1 returning id', [c])).rows.length, 1);
  await asMe('update plants set archived_at = now() where id = $1', [id]);
  await assert.rejects(newCheck(asMe, id), DENIED);
});

test('checks: result must be watered or skipped', async () => {
  const id = await newPlant();
  await assert.rejects(newCheck(asMe, id, 'drowned'), /check constraint/);
});

/* ---------- Calendar tokens ---------- */

test('calendar tokens: hashed, rotated, private, never client-writable', async () => {
  const t1 = (await asMe('select rotate_calendar_token() as t')).rows[0].t;
  const t2 = (await asMe('select rotate_calendar_token() as t')).rows[0].t;
  assert.match(t1, /^[0-9a-f]{64}$/);
  const { rows } = await db.query('select token_hash, revoked_at from calendar_tokens where owner_id = $1 order by created_at, revoked_at nulls last', [me]);
  assert.equal(rows.length, 2);
  assert.ok(rows.every((r) => r.token_hash !== t1 && r.token_hash !== t2), 'plaintext never stored');
  assert.equal(rows.filter((r) => r.revoked_at === null).length, 1, 'one live token');
  await assert.rejects(asMe('select token_hash from calendar_tokens'), DENIED);
  assert.equal(await count(asOther, 'select id from calendar_tokens'), 0);
  await assert.rejects(asMe(`insert into calendar_tokens (token_hash) values ('x')`), DENIED);
});

/* ---------- Transfers ---------- */

async function soldPlantWithToken() {
  const id = await newPlant(asMe, 'For sale');
  await newCheck(asMe, id, 'watered', 'secret check note');
  const token = (await asMe('select create_claim_token($1) as t', [id])).rows[0].t;
  return { id, token };
}
const claim = (token, to = buyer) => asService('select claim_plant($1, $2) as id', [token, to]);

test('an inactive token cannot be claimed', async () => {
  const { id, token } = await soldPlantWithToken();
  await assert.rejects(claim(token), /token not active/);
  const { rows } = await db.query('select owner_id from plants where id = $1', [id]);
  assert.equal(rows[0].owner_id, me);
});

test('a sold but unclaimed plant is visible only to its owner', async () => {
  const { id } = await soldPlantWithToken();
  await asMe('select mark_sold($1)', [id]);
  assert.equal(await count(asMe, 'select 1 from plants where id = $1', [id]), 1);
  assert.equal(await count(asOther, 'select 1 from plants where id = $1', [id]), 0);
  assert.equal(await count(asBuyer, 'select 1 from plants where id = $1', [id]), 0);
  await assert.rejects(asAnon('select 1 from plants where id = $1', [id]), DENIED);
  assert.equal(await count(asBuyer, 'select * from previous_checks($1)', [id]), 0);
});

test('only the owner can make cards or mark sold; only the service role can claim', async () => {
  const { id, token } = await soldPlantWithToken();
  await assert.rejects(asOther('select create_claim_token($1)', [id]), /plant not found/);
  await assert.rejects(asOther('select mark_sold($1)', [id]), /plant not found/);
  await asMe('select mark_sold($1)', [id]);
  await assert.rejects(asBuyer('select claim_plant($1, $2)', [token, buyer]), DENIED);
  await assert.rejects(asAnon('select claim_plant($1, $2)', [token, buyer]), DENIED);
  await assert.rejects(asBuyer(`update claim_tokens set used_at = now()`), DENIED);
});

test('card expiry starts at sale, not when the card is made', async () => {
  const { id } = await soldPlantWithToken();
  const before = (await asMe('select activated, expires_at, valid_days from claim_tokens where plant_id = $1', [id])).rows[0];
  assert.deepEqual(before, { activated: false, expires_at: null, valid_days: 90 });
  await asMe('select mark_sold($1)', [id]);
  const { rows } = await db.query(
    `select activated, expires_at between now() + interval '90 days' - interval '1 minute' and now() + interval '90 days' as ninety
     from claim_tokens where plant_id = $1`, [id]);
  assert.deepEqual(rows[0], { activated: true, ninety: true });
});

test('claimable check: true only for a card that could be claimed now, and service role only', async () => {
  const { id, token } = await soldPlantWithToken();
  const claimable = async (t) => (await asService('select claim_token_claimable($1) as ok', [t])).rows[0].ok;
  assert.equal(await claimable(token), false, 'inactive');
  await asMe('select mark_sold($1)', [id]);
  assert.equal(await claimable(token), true);
  assert.equal(await claimable(token), true, 'checking does not use the token up');
  await assert.rejects(asBuyer('select claim_token_claimable($1)', [token]), DENIED);
  await assert.rejects(asAnon('select claim_token_claimable($1)', [token]), DENIED);
  await claim(token);
  assert.equal(await claimable(token), false, 'used');
  assert.equal(await claimable('f'.repeat(32)), false, 'unknown');
});

test('a claimed token cannot be reused', async () => {
  const { id, token } = await soldPlantWithToken();
  await asMe('select mark_sold($1)', [id]);
  assert.equal((await claim(token)).rows[0].id, id);
  await assert.rejects(claim(token, other), /token already used/);
  assert.equal((await claim(token)).rows[0].id, id, 'the same person pressing twice just gets their plant');
  const { rows } = await db.query('select owner_id from plants where id = $1', [id]);
  assert.equal(rows[0].owner_id, buyer);
});

test('expired, revoked and unknown tokens cannot be claimed', async () => {
  const { id, token } = await soldPlantWithToken();
  await asMe('select mark_sold($1)', [id]);
  await db.query(`update claim_tokens set expires_at = now() - interval '1 minute' where plant_id = $1`, [id]);
  await assert.rejects(claim(token), /token expired/);
  const fresh = (await asMe('select create_claim_token($1) as t', [id])).rows[0].t;
  await assert.rejects(claim(token), /token revoked/);
  assert.equal((await claim(fresh)).rows[0].id, id, 'new card on a sold plant is active at once');
  await assert.rejects(claim('0'.repeat(32)), /unknown token/);
});

test('claim hands over the plant: notes cleared, transfer recorded, old owner locked out', async () => {
  const { id, token } = await soldPlantWithToken();
  await asMe('select mark_sold($1)', [id]);
  await claim(token);

  const { rows } = await asBuyer('select owner_id, notes, room, sold_at from plants where id = $1', [id]);
  assert.deepEqual(rows, [{ owner_id: buyer, notes: '', room: '', sold_at: null }]);
  const tr = await db.query('select from_owner, to_owner from transfers where plant_id = $1', [id]);
  assert.deepEqual(tr.rows, [{ from_owner: me, to_owner: buyer }]);

  assert.equal(await count(asMe, 'select 1 from plants where id = $1', [id]), 0);
  await assert.rejects(newCheck(asMe, id), DENIED);
  // The old owner still has their own checks, but can't delete them now the plant has moved on.
  assert.equal((await asMe('delete from checks where plant_id = $1 returning id', [id])).rows.length, 0);
  assert.equal(await count(asMe, 'select 1 from checks where plant_id = $1', [id]), 1);

  const c = await newCheck(asBuyer, id, 'skipped');
  assert.ok(c);
});

test('the new owner cannot read previous notes or owner ids through any API path', async () => {
  const { id, token } = await soldPlantWithToken();
  await asMe('select mark_sold($1)', [id]);
  await claim(token);

  // Tables
  assert.equal(await count(asBuyer, 'select * from checks where plant_id = $1', [id]), 0);
  assert.equal(await count(asBuyer, 'select * from profiles where id = $1', [me]), 0);
  assert.equal(await count(asBuyer, 'select id, plant_id from claim_tokens'), 0);
  await assert.rejects(asBuyer('select token_hash from claim_tokens'), DENIED);
  await assert.rejects(asBuyer('select * from transfers'), DENIED);
  const plant = (await asBuyer('select * from plants where id = $1', [id])).rows[0];
  assert.equal(plant.notes, '');
  assert.ok(!Object.values(plant).includes(me), 'no previous owner id on the plant row');

  // The one sanctioned path: date + result + label, nothing else.
  const prev = await asBuyer('select * from previous_checks($1)', [id]);
  assert.deepEqual(prev.fields.map((f) => f.name), ['checked_at', 'result', 'source']);
  assert.equal(prev.rows.length, 1);
  assert.equal(prev.rows[0].result, 'watered');
  assert.equal(prev.rows[0].source, 'previous home');
  const flat = JSON.stringify(prev.rows);
  assert.ok(!flat.includes(me) && !flat.includes('secret check note'));

  // Every relation and function the buyer's role can touch in public, scanned for the old owner's
  // id and the old notes. Catches any future table, view or function that leaks them.
  const rels = await db.query(`
    select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'v', 'm')
      and has_any_column_privilege('authenticated', c.oid, 'select')`);
  assert.deepEqual(rels.rows.map((r) => r.relname).sort(), ['calendar_tokens', 'checks', 'claim_tokens', 'plants', 'profiles']);
  for (const { relname } of rels.rows) {
    const cols = await db.query(
      `select column_name from information_schema.column_privileges
       where table_schema = 'public' and table_name = $1 and grantee = 'authenticated' and privilege_type = 'SELECT'`,
      [relname],
    );
    const list = cols.rows.map((r) => `"${r.column_name}"`).join(', ');
    const dump = JSON.stringify((await asBuyer(`select ${list} from ${relname}`)).rows);
    assert.ok(!dump.includes(me), `${relname} exposes the previous owner id`);
    assert.ok(!dump.includes('private note') && !dump.includes('secret check note'), `${relname} exposes previous notes`);
  }
});

test('previous_checks returns nothing to anyone but the current owner', async () => {
  const { id, token } = await soldPlantWithToken();
  await asMe('select mark_sold($1)', [id]);
  await claim(token);
  assert.equal(await count(asMe, 'select * from previous_checks($1)', [id]), 0);
  assert.equal(await count(asOther, 'select * from previous_checks($1)', [id]), 0);
});

test('previous_checks_mine: all my plants at once, same four safe columns, nothing from others', async () => {
  const { id, token } = await soldPlantWithToken();
  await asMe('select mark_sold($1)', [id]);
  await claim(token);
  const mine = await asBuyer('select * from previous_checks_mine()');
  assert.deepEqual(mine.fields.map((f) => f.name), ['plant_id', 'checked_at', 'result', 'source']);
  assert.ok(mine.rows.length >= 1 && mine.rows.every((r) => r.source === 'previous home'));
  const flat = JSON.stringify(mine.rows);
  assert.ok(!flat.includes(me) && !flat.includes('secret check note'));
  assert.equal(await count(asOther, 'select * from previous_checks_mine()'), 0);
  assert.equal(await count(asMe, 'select * from previous_checks_mine() where plant_id = $1', [id]), 0);
  await assert.rejects(asAnon('select * from previous_checks_mine()'), DENIED);
});

/* ---------- Calendar feed ---------- */

test('calendar_feed: owner’s active plants only, previous-home checks count, revoked token gets nothing', async () => {
  const keep = await newPlant(asOther, 'Feed keep');
  await newCheck(asOther, keep);
  const gone = await newPlant(asOther, 'Feed archived');
  await asOther('update plants set archived_at = now() where id = $1', [gone]);
  await asOther(`update profiles set timezone = 'America/Detroit'`);
  const t1 = (await asOther('select rotate_calendar_token() as t')).rows[0].t;

  const feed = (await asService('select calendar_feed($1) as f', [t1])).rows[0].f;
  assert.equal(feed.timezone, 'America/Detroit');
  assert.deepEqual(feed.plants.map((p) => p.name), ['Feed keep']);
  assert.deepEqual(Object.keys(feed.plants[0]).sort(), ['check_interval_days', 'id', 'last_checked_at', 'name']);
  assert.ok(feed.plants[0].last_checked_at);

  // A claimed plant: the buyer's feed dates it from the previous owner's last check.
  const { id, token } = await soldPlantWithToken();
  await asMe('select mark_sold($1)', [id]);
  await claim(token);
  const bt = (await asBuyer('select rotate_calendar_token() as t')).rows[0].t;
  const bf = (await asService('select calendar_feed($1) as f', [bt])).rows[0].f;
  assert.ok(bf.plants.find((p) => p.id === id).last_checked_at, 'previous-home check moves the date');
  assert.ok(!JSON.stringify(bf).includes('private note') && !JSON.stringify(bf).includes(me));

  await asOther('select rotate_calendar_token()');
  assert.equal((await asService('select calendar_feed($1) as f', [t1])).rows[0].f, null, 'revoked');
  assert.equal((await asService('select calendar_feed($1) as f', ['0'.repeat(64)])).rows[0].f, null, 'unknown');
  await assert.rejects(asOther('select calendar_feed($1)', [t1]), DENIED);
  await assert.rejects(asAnon('select calendar_feed($1)', [t1]), DENIED);
});

test('profiles: users can set their own timezone only', async () => {
  await asMe(`update profiles set timezone = 'Europe/London'`);
  assert.equal((await asOther(`update profiles set timezone = 'Asia/Tokyo' where id = $1 returning id`, [me])).rows.length, 0);
  assert.equal((await db.query('select timezone from profiles where id = $1', [me])).rows[0].timezone, 'Europe/London');
});

/* ---------- Daily email ---------- */

test('daily_digest_candidates: service role only; plants, timezone and email, never notes', async () => {
  const rows = (await asService('select daily_digest_candidates() as d')).rows[0].d;
  const mine = rows.find((r) => r.owner_id === me);
  assert.equal(mine.email, 'owner@test.invalid');
  assert.ok(mine.plants.length > 0);
  assert.ok(mine.plants.every((p) => Object.keys(p).sort().join() === 'check_interval_days,id,last_checked_at,name,since'));
  assert.ok(!JSON.stringify(rows).includes('private note'));
  await assert.rejects(asMe('select daily_digest_candidates()'), DENIED);
  await assert.rejects(asAnon('select daily_digest_candidates()'), DENIED);
});

test('email_sends: no client access; one row per owner per day', async () => {
  await assert.rejects(asMe('select * from email_sends'), DENIED);
  await assert.rejects(asMe(`insert into email_sends (owner_id, local_date) values ($1, '2026-10-10')`, [me]), DENIED);
  await asService(`insert into email_sends (owner_id, local_date) values ($1, '2026-10-10')`, [me]);
  await assert.rejects(asService(`insert into email_sends (owner_id, local_date) values ($1, '2026-10-10')`, [me]), /duplicate key/);
});
