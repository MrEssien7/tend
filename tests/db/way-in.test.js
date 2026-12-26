// Tags, cards, codes, staying signed in and leaving, against the real migrations (PGlite).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb, createUser, as } from './harness.js';

const DENIED = /permission denied|row-level security/;
let db, sam, maya, theo, asSam, asMaya, asTheo, asAnon, asService;

before(async () => {
  db = await freshDb();
  [sam, maya, theo] = [await createUser(db, 'sam@test.invalid'), await createUser(db, 'maya@test.invalid'), await createUser(db, 'theo@test.invalid')];
  [asSam, asMaya, asTheo] = [as(db, sam), as(db, maya), as(db, theo)];
  [asAnon, asService] = [as(db, 'anon'), as(db, 'service_role')];
});

const one = async (run, sql, params) => Object.values((await run(sql, params)).rows[0])[0];
const count = async (sql, params) => Number(await one((q, p) => db.query(q, p), sql, params));
const newPlant = (run, name = 'Dad’s pothos', species = 'Golden pothos') =>
  one(run, `insert into plants (name, species, room, check_interval_days, notes) values ($1, $2, 'Bedroom', 7, 'private note') returning id`, [name, species]);
const water = (run, id, note = 'private check note') => run(`insert into checks (plant_id, result, note) values ($1, 'watered', $2)`, [id, note]);
const give = (run, id, name = 'Golden pothos', grower = 'Sam') => one(run, 'select give_plant($1, $2, $3)', [id, name, grower]);
const face = (token, user = null) => one(asService, 'select card_face($1, $2)', [token, user]);
const claim = (token, user) => one(asService, 'select claim_plant($1, $2)', [token, user]);

/* ---------- Tags ---------- */

test('a tag’s code is made once and never changes', async () => {
  const id = await newPlant(asSam);
  const code = await one(asSam, 'select make_tag($1)', [id]);
  assert.match(code, /^[a-hjkmnp-z2-9]{8}$/);
  assert.equal(await one(asSam, 'select make_tag($1)', [id]), code);
  await assert.rejects(asMaya('select make_tag($1)', [id]), /plant not found/);
  await assert.rejects(asAnon('select make_tag($1)', [id]), DENIED);
  await assert.rejects(asSam(`update plants set tag_code = 'aaaaaaaa' where id = $1`, [id]), DENIED);
  await assert.rejects(asSam('update plants set since = now() where id = $1', [id]), DENIED);
});

test('two hundred tags, two hundred different codes', async () => {
  const ids = (await asSam(`insert into plants (name, check_interval_days) select 'P' || n, 7 from generate_series(1, 200) n returning id`)).rows;
  const codes = new Set();
  for (const { id } of ids) codes.add(await one(asSam, 'select make_tag($1)', [id]));
  assert.equal(codes.size, 200);
  await db.query('delete from plants where id = any($1)', [ids.map((r) => r.id)]);
});

test('a tag’s page gets the public words and the kind, and nothing private', async () => {
  const id = await newPlant(asSam);
  await water(asSam, id);
  await asSam(`update plants set public_name = 'Golden pothos', grower = 'Sam' where id = $1`, [id]);
  const code = await one(asSam, 'select make_tag($1)', [id]);
  const got = await one(asService, 'select tag_face($1)', [code]);
  assert.deepEqual(got, { name: 'Golden pothos', grower: 'Sam', species: 'Golden pothos' });
  assert.equal(await one(asService, `select tag_face('zzzzzzzz')`), null);
  await assert.rejects(asMaya('select tag_face($1)', [code]), DENIED);
  await assert.rejects(asAnon('select tag_face($1)', [code]), DENIED);
});

/* ---------- Cards ---------- */

test('giving a plant: the card works at once, for 90 days, and shows only public words', async () => {
  const id = await newPlant(asSam);
  await water(asSam, id);
  const { token, expires_at } = await give(asSam, id);
  assert.match(token, /^[0-9a-f]{32}$/);
  assert.ok(Math.abs(new Date(expires_at) - Date.now() - 90 * 86400000) < 60000);
  const card = await face(token);
  assert.deepEqual(Object.keys(card).sort(), ['checks', 'every', 'expires_at', 'grower', 'last_checked_at', 'last_result', 'name', 'species', 'state']);
  assert.deepEqual([card.state, card.name, card.grower, card.every, card.last_result, card.checks], ['ready', 'Golden pothos', 'Sam', 7, 'watered', 1]);
  const flat = JSON.stringify(card);
  for (const secret of ['Dad', 'private', 'Bedroom', sam, id]) assert.ok(!flat.includes(secret), `the card shows ${secret}`);
  assert.equal(await count('select count(*) from claim_tokens where token_hash = $1', [token]), 0, 'only a hash is stored');
  await assert.rejects(asMaya('select card_face($1)', [token]), DENIED);
  await assert.rejects(asMaya('select give_plant($1, $2)', [id, 'Mine now']), /plant not found/);
});

test('every state a card can be in', async () => {
  const id = await newPlant(asSam);
  const first = (await give(asSam, id)).token;
  assert.deepEqual(await face(first, sam), { state: 'own', plant: id });
  const second = (await give(asSam, id)).token;
  assert.deepEqual(await face(first), { state: 'back' }, 'a newer card replaces it');
  assert.equal((await face(second)).state, 'ready');
  await asSam('select keep_plant($1)', [id]);
  assert.deepEqual(await face(second), { state: 'back' }, 'called back');
  await assert.rejects(claim(second, maya), /token revoked/);
  assert.equal(await one(asSam, 'select sold_at from plants where id = $1', [id]), null);

  const third = (await give(asSam, id)).token;
  await db.query(`update claim_tokens set expires_at = now() - interval '1 second' where plant_id = $1 and revoked_at is null`, [id]);
  assert.equal((await face(third)).state, 'ended');
  const fourth = (await give(asSam, id)).token;
  await asSam('update plants set archived_at = now() where id = $1', [id]);
  assert.deepEqual(await face(fourth), { state: 'back' }, 'archived');
  await assert.rejects(give(asSam, id), /plant not found/, 'no card for an archived plant');
  await asSam('update plants set archived_at = null where id = $1', [id]);
  assert.equal((await face(fourth)).state, 'ready');
  await claim(fourth, maya);
  assert.deepEqual(await face(fourth), { state: 'used' });
  assert.deepEqual(await face(fourth, theo), { state: 'used' });
  assert.deepEqual(await face(fourth, maya), { state: 'yours', plant: id });
  assert.deepEqual(await face('f'.repeat(32)), { state: 'unknown' });

  const printed = await newPlant(asSam);
  const card = await one(asSam, 'select create_claim_token($1)', [printed]);
  assert.deepEqual(await face(card), { state: 'off' }, 'printed ahead, not switched on');
  await asSam('select mark_sold($1)', [printed]);
  assert.equal((await face(card)).state, 'ready');
});

test('the new owner gets the public name, the rhythm and the dates, and a fresh start date', async () => {
  const id = await newPlant(asSam);
  await db.query(`update plants set created_at = now() - interval '200 days', since = now() - interval '200 days' where id = $1`, [id]);
  await water(asSam, id);
  const { token } = await give(asSam, id);
  assert.equal(await claim(token, maya), id);
  assert.equal(await claim(token, maya), id, 'pressing twice is harmless');
  await assert.rejects(claim(token, theo), /token already used/);
  const plant = (await asMaya('select * from plants where id = $1', [id])).rows[0];
  assert.deepEqual([plant.name, plant.notes, plant.room, plant.check_interval_days, plant.sold_at], ['Golden pothos', '', '', 7, null]);
  assert.ok(Date.now() - plant.since < 60000);
  assert.equal(await one(asMaya, 'select count(*)::int from previous_checks($1)', [id]), 1);
  assert.equal(await count('select count(*) from transfers where plant_id = $1', [id]), 1);
  await asMaya(`update plants set name = 'Goldie' where id = $1`, [id]);
  assert.equal(await claim(token, maya), id, 'and doesn’t rename it back');
  assert.equal(await one(asMaya, 'select name from plants where id = $1', [id]), 'Goldie');
});

test('without a public name the kind is used, never the private name', async () => {
  for (const [species, name] of [['Snake plant', 'Snake plant'], [null, 'My plant']]) {
    const id = await newPlant(asSam, 'Dad’s funeral plant', species);
    const token = await one(asSam, 'select create_claim_token($1)', [id]);
    await asSam('select mark_sold($1)', [id]);
    assert.equal((await face(token)).name, null);
    await claim(token, maya);
    assert.equal(await one(asMaya, 'select name from plants where id = $1', [id]), name);
  }
});

test('a tag keeps working after the plant moves, and says nothing about its new owner', async () => {
  const id = await newPlant(asSam);
  const code = await one(asSam, 'select make_tag($1)', [id]);
  await claim((await give(asSam, id)).token, maya);
  await asMaya(`update profiles set display_name = 'Maya' where id = $1`, [maya]);
  await asMaya(`update plants set name = 'Maya’s baby', room = 'Room 12' where id = $1`, [id]);
  assert.deepEqual(await one(asService, 'select tag_face($1)', [code]), { name: 'Golden pothos', grower: 'Sam', species: 'Golden pothos' });
});

/* ---------- Codes ---------- */

test('codes: one at a time, five an hour and ten a day for an address, ten a day for a card', async () => {
  const slot = (email, token = null) => one(asService, 'select code_slot($1, $2)', [email, token]);
  const older = (email, by) => db.query(`update code_sends set sent_at = sent_at - $1::interval`, [by]);
  assert.equal(await slot('a@test.invalid'), 'ok');
  assert.equal(await slot(' A@test.invalid '), 'soon', 'the same address, however it’s typed');
  assert.equal(await slot('b@test.invalid'), 'ok', 'nobody else has to wait');
  await one(asService, `select 1 from (select code_slot_free('a@test.invalid')) x`);
  assert.equal(await slot('a@test.invalid'), 'ok', 'a failed email gives its place back');
  for (let i = 0; i < 4; i++) {
    await older(0, '41 seconds');
    assert.equal(await slot('a@test.invalid'), 'ok');
  }
  await older(0, '41 seconds');
  assert.equal(await slot('a@test.invalid'), 'enough');
  await older(0, '1 hour');
  assert.equal(await slot('a@test.invalid'), 'ok');
  for (let i = 0; i < 4; i++) {
    await older(0, '15 minutes');
    assert.equal(await slot('a@test.invalid'), 'ok');
  }
  await older(0, '1 hour');
  assert.equal(await slot('a@test.invalid'), 'enough', 'ten a day, so nobody’s inbox can be filled');

  const id = await newPlant(asSam);
  const { token } = await give(asSam, id);
  for (let i = 0; i < 10; i++) assert.equal(await slot(`c${i}@test.invalid`, token), 'ok');
  assert.equal(await slot('c10@test.invalid', token), 'enough', 'one card can’t write to everybody');
  await older(0, '1 day');
  assert.equal(await slot('c10@test.invalid', token), 'ok');
  assert.equal(await count('select count(*) from code_sends'), 1, 'yesterday’s rows are gone');
  assert.equal(await count(`select count(*) from code_sends where email_hash like '%@%'`), 0, 'no address is stored');
  for (const run of [asMaya, asAnon]) await assert.rejects(run(`select code_slot('x@test.invalid')`), DENIED);
});

test('codes: one person’s cards can’t use up everybody’s email, an event’s can; and the day has an end', async () => {
  const slot = (email, token = null) => one(asService, 'select code_slot($1, $2)', [email, token]);
  await db.query('delete from code_sends');
  await db.query('delete from email_sends');
  const pour = async (run, tag) => {
    const id = await newPlant(run);
    let sent = 0;
    for (let c = 0; c < 4; c++) {
      const { token } = await give(run, id); // a new card after every ten
      for (let i = 0; i < 10; i++) if ((await slot(`${tag}${c}${i}@test.invalid`, token)) === 'ok') sent++;
    }
    return sent;
  };
  assert.equal(await pour(asSam, 's'), 30);
  await db.query(`update profiles set kind = 'organization' where id = $1`, [theo]);
  assert.equal(await pour(asTheo, 't'), 40);
  assert.equal(await one(asService, 'select emails_today()'), 70);
  for (let i = 0; i < 30; i++) assert.equal(await slot(`nobody${i}@test.invalid`), 'ok');
  assert.equal(await one(asService, 'select emails_today()'), 70, 'an address without an account gets no email, so it isn’t counted');
  await db.query(`insert into email_sends (owner_id, local_date) select $1, date '2026-01-01' + i from generate_series(1, 25) i`, [maya]);
  for (const who of ['maya@test.invalid', 'a-stranger@test.invalid']) assert.equal(await slot(who), 'full', 'the same answer with an account or without');
  await db.query('delete from code_sends');
  await db.query('delete from email_sends');
  await db.query(`update profiles set kind = 'person' where id = $1`, [theo]);
});

test('the next owner learns the day, not the hour', async () => {
  const id = await newPlant(asSam);
  await db.query(`update profiles set timezone = 'America/Toronto' where id = any($1)`, [[sam, maya]]);
  await db.query(`insert into checks (plant_id, owner_id, result, checked_at) values ($1, $2, 'watered', '2026-12-20T09:59:00Z'), ($1, $2, 'watered', '2026-12-13T03:30:00Z')`, [id, sam]);
  const { token } = await give(asSam, id);
  assert.equal(new Date((await face(token)).last_checked_at).toISOString(), '2026-12-20T17:00:00.000Z', 'noon in Windsor');
  await claim(token, maya);
  const seen = (await asMaya('select checked_at from previous_checks($1)', [id])).rows.map((r) => new Date(r.checked_at).toISOString());
  assert.deepEqual(seen, ['2026-12-20T17:00:00.000Z', '2026-12-12T17:00:00.000Z'], 'and an evening keeps its own day');
  const all = (await asMaya('select checked_at from previous_checks_mine() where plant_id = $1', [id])).rows;
  assert.ok(all.every((r) => new Date(r.checked_at).toISOString().endsWith('T17:00:00.000Z')));
  await asMaya(`update profiles set timezone = 'Not/AZone' where id = $1`, [maya]);
  assert.equal((await asMaya('select * from previous_checks($1)', [id])).rows.length, 2, 'a zone nobody knows doesn’t break anything');
  await db.query(`update profiles set timezone = 'UTC' where id = $1`, [maya]);
});

test('account_for: finds an account however the address is typed, for the server only', async () => {
  assert.equal(await one(asService, `select account_for(' SAM@Test.invalid')`), sam);
  assert.equal(await one(asService, `select account_for('nobody@test.invalid')`), null);
  await assert.rejects(asMaya(`select account_for('sam@test.invalid')`), DENIED);
});

/* ---------- Reminders ---------- */

test('reminders: on to start with, off means no email, and nobody can switch off somebody else’s', async () => {
  const ids = async () => (await one(asService, 'select daily_digest_candidates()')).map((o) => o.owner_id);
  assert.ok((await ids()).includes(sam));
  assert.equal((await asMaya('update profiles set reminders = false where id = $1 returning id', [sam])).rows.length, 0);
  await asSam('update profiles set reminders = false where id = $1', [sam]);
  assert.ok(!(await ids()).includes(sam));
  await asSam('update profiles set reminders = true where id = $1', [sam]);
  await assert.rejects(asSam('update profiles set quiet_key = gen_random_uuid() where id = $1', [sam]), DENIED);
});

/* ---------- Leaving ---------- */

test('devices and code_sends are closed to everybody but the server', async () => {
  for (const t of ['devices', 'code_sends', 'tag_words']) {
    for (const run of [asSam, asAnon]) await assert.rejects(run(`select * from ${t}`), DENIED);
  }
});

test('leaving: everything of theirs goes, and what others hold loses their name', async () => {
  const lena = await createUser(db, 'lena@test.invalid');
  const asLena = as(db, lena);
  // One she keeps, one she gives to Maya, one Sam gave her, one with a card still out.
  const kept = await newPlant(asLena, 'Kept');
  await water(asLena, kept);
  const given = await newPlant(asLena, 'Given');
  await water(asLena, given, 'lena’s note');
  await claim((await give(asLena, given, 'Spider plant', 'Lena')).token, maya);
  const got = await newPlant(asSam, 'From Sam');
  await water(asSam, got, 'sam’s note');
  await claim((await give(asSam, got)).token, lena);
  await water(asLena, got);
  const out = (await give(asLena, kept)).token;
  await asLena('select rotate_calendar_token()');
  await asLena(`update profiles set display_name = 'Lena' where id = $1`, [lena]);
  await asService(`insert into devices (token_hash, owner_id) values ('h1', $1)`, [lena]);
  await asService(`insert into email_sends (owner_id, local_date) values ($1, '2026-12-26')`, [lena]);

  await assert.rejects(asLena('select erase_account($1)', [lena]), DENIED);
  await assert.rejects(asLena('select erase_account($1)', [sam]), DENIED);
  const before = await count('select count(*) from transfers');
  await assert.rejects(db.query('delete from auth.users where id = $1', [lena]), /foreign key/, 'plants can’t be orphaned');
  await asService('select erase_account($1)', [lena]);
  await db.query('delete from auth.users where id = $1', [lena]);

  // Nothing in the database points to her any more, in any column of any table.
  const cols = await db.query(`select table_name t, column_name c from information_schema.columns where table_schema = 'public' and data_type in ('uuid', 'text')`);
  for (const { t, c } of cols.rows) {
    assert.equal(await count(`select count(*) from "${t}" where "${c}"::text = $1`, [lena]), 0, `${t}.${c} still has her id`);
    assert.equal(await count(`select count(*) from "${t}" where "${c}"::text ilike '%lena%'`), 0, `${t}.${c} still has her name or note`);
  }
  assert.equal(await count('select count(*) from plants where id = any($1)', [[kept, got]]), 0);
  assert.deepEqual(await face(out), { state: 'unknown' }, 'the card that was out stops working');

  // Maya still has her plant and the day it was watered. Sam still has his own record of the one he gave.
  assert.equal(await one(asMaya, 'select count(*)::int from previous_checks($1)', [given]), 1);
  assert.equal(await one(asMaya, `select count(*)::int from previous_checks_mine() where plant_id = '${given}'`), 1);
  assert.equal(await one(asMaya, 'select grower from plants where id = $1', [given]), null);
  assert.equal(await one(asSam, `select count(*)::int from checks where note = 'sam’s note'`), 1);
  assert.equal(await count('select count(*) from transfers'), before, 'how many plants found a home still counts');
  assert.equal(await count('select count(*) from checks where owner_id is null and plant_id is null'), 0, 'no rows left that belong to nothing');
});

test('leaving takes your own words off a tag, never somebody else’s', async () => {
  const ann = await createUser(db, 'ann@test.invalid');
  const asAnn = as(db, ann);
  const first = await newPlant(asAnn, 'One');
  await claim((await give(asAnn, first, 'Pothos', 'Ann')).token, maya);
  assert.equal(await one(asMaya, 'select grower from plants where id = $1', [first]), 'Ann', 'it stays on the tag when the plant moves');
  const second = await newPlant(asAnn, 'Two');
  await claim((await give(asAnn, second, 'Snake plant', 'Ann')).token, maya);
  await asMaya(`update plants set grower = 'Maya' where id = $1`, [second]);
  await claim((await give(asMaya, second, 'Snake plant', 'Maya')).token, theo);
  await assert.rejects(asTheo('select * from tag_words'), DENIED, 'and the next owner can’t look up who wrote it');
  await one(asService, `select code_slot('ann@test.invalid')`);
  await asService('select erase_account($1)', [ann]);
  await db.query('delete from auth.users where id = $1', [ann]);
  assert.equal(await one(asMaya, 'select grower from plants where id = $1', [first]), null);
  assert.equal(await one(asTheo, 'select grower from plants where id = $1', [second]), 'Maya');
  assert.equal(await count(`select count(*) from code_sends where email_hash = encode(extensions.digest('ann@test.invalid', 'sha256'), 'hex')`), 0, 'not even a hash of the address is left');
});

test('leaving twice, or with nothing, is fine', async () => {
  const nobody = await createUser(db, 'empty@test.invalid');
  await asService('select erase_account($1)', [nobody]);
  await asService('select erase_account($1)', [nobody]);
  await db.query('delete from auth.users where id = $1', [nobody]);
});

test('the hourly sweep: addresses never used for a week, and lists that have run out', async () => {
  const old = `now() - interval '8 days'`;
  const mk = (email, set) => db.query(`insert into auth.users (email, created_at, email_confirmed_at, last_sign_in_at) values ($1, ${set}) returning id`, [email]).then((r) => r.rows[0].id);
  const stale = await mk('stale@test.invalid', `${old}, null, null`);
  await mk('fresh@test.invalid', 'now(), null, null');
  await mk('real@test.invalid', `${old}, ${old}, ${old}`);
  const planted = await mk('planted@test.invalid', `${old}, null, null`);
  await newPlant(as(db, planted));
  await db.query(`insert into code_sends (email_hash, mailed, sent_at) values ('old', true, now() - interval '25 hours'), ('new', true, now())`);
  await db.query(`insert into devices (token_hash, owner_id, used_at) values ('ancient', $1, now() - interval '13 months'), ('used', $1, now())`, [maya]);
  await db.query(`insert into email_sends (owner_id, local_date) values ($1, current_date - 61), ($1, current_date - 5)`, [maya]);
  const { rows } = await asService('select * from sweep()');
  assert.deepEqual(rows, [{ id: stale }]);
  assert.equal(await count(`select count(*) from code_sends where email_hash = 'old'`), 0);
  assert.equal(await count(`select count(*) from code_sends where email_hash = 'new'`), 1);
  assert.equal(await count(`select count(*) from devices where token_hash = 'ancient'`), 0);
  assert.equal(await count('select count(*) from email_sends where owner_id = $1', [maya]), 1);
  await assert.rejects(asMaya('select * from sweep()'), DENIED);
});

test('the rules about cards that were there before still hold', async () => {
  const { rows } = await db.query(`select conname, pg_get_constraintdef(oid) def from pg_constraint where conrelid = 'public.claim_tokens'::regclass and contype = 'c' order by 1`);
  const defs = rows.map((r) => r.def).join('\n');
  assert.match(defs, /activated = \(expires_at IS NOT NULL\)/);
  assert.match(defs, /valid_days >= 1/);
  assert.match(defs, /used_by IS NULL\) OR \(used_at IS NOT NULL/);
  assert.doesNotMatch(defs, /used_at IS NULL\) = \(used_by IS NULL/);
});

test('hearing when you can join: once per address, closed to everybody else, and gone in time', async () => {
  const ask = async (email) => (await asService('select wait_for_opening($1) ok', [email])).rows[0].ok;
  assert.equal(await ask(' Kim@Test.invalid '), true);
  assert.equal(await ask('kim@test.invalid'), true, 'asking twice is fine');
  assert.equal(await count(`select count(*) from waiting where email = 'kim@test.invalid'`), 1);
  await assert.rejects(asMaya(`select wait_for_opening('x@test.invalid')`), DENIED);
  await assert.rejects(asMaya('select * from waiting'), DENIED);

  await db.query(`insert into waiting (email, asked_at) values ('long@test.invalid', now() - interval '241 days'), ('joined@test.invalid', now())`);
  await db.query(`insert into auth.users (email, email_confirmed_at, last_sign_in_at) values ('Joined@test.invalid', now(), now())`);
  await asService('select * from sweep()');
  assert.deepEqual((await db.query('select email from waiting')).rows, [{ email: 'kim@test.invalid' }]);

  await db.query(`insert into waiting (email) select 'p' || n || '@test.invalid' from generate_series(1, 299) n`);
  assert.equal(await ask('one-more@test.invalid'), false);
  assert.equal(await ask('kim@test.invalid'), true, 'somebody already on it still gets a yes');
});
