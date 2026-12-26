// RLS and auth settings, tested through the real Supabase API (REST, RPC, GraphQL, Auth).
// Needs .env.local with VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY and SUPABASE_SECRET_KEY.
// Creates throwaway users on example.com addresses (no email is ever sent) and deletes everything
// it made at the end. Run with: npm run test:api
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const URL_ = process.env.VITE_SUPABASE_URL;
const ANON = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const SERVICE = process.env.SUPABASE_SECRET_KEY;
const skip = !(URL_ && ANON && SERVICE) && 'set VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY and SUPABASE_SECRET_KEY in .env.local';

const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const run = randomBytes(4).toString('hex');
const email = (who) => `tend-rls-${run}-${who}@example.com`;
const made = { users: [], plants: [] };
let admin, anon, a, b, aId, bId, plantId, token;

async function signedIn(who) {
  const password = randomBytes(24).toString('base64url');
  const { data, error } = await admin.auth.admin.createUser({ email: email(who), password, email_confirm: true });
  if (error) throw error;
  made.users.push(data.user.id);
  const client = createClient(URL_, ANON, opts);
  const { error: e2 } = await client.auth.signInWithPassword({ email: email(who), password });
  if (e2) throw e2;
  return [client, data.user.id];
}

async function graphql(client, query) {
  const { data } = await client.auth.getSession();
  const res = await fetch(`${URL_}/graphql/v1`, {
    method: 'POST',
    headers: { apikey: ANON, 'content-type': 'application/json', ...(data.session && { authorization: `Bearer ${data.session.access_token}` }) },
    body: JSON.stringify({ query }),
  });
  const body = await res.text();
  // If pg_graphql is off there is no GraphQL path at all; say so rather than pass silently.
  if (body.includes('pg_graphql extension is not enabled')) graphqlOff = true;
  return { status: res.status, body };
}
let graphqlOff = false;

before(async () => {
  if (skip) return;
  admin = createClient(URL_, SERVICE, opts);
  anon = createClient(URL_, ANON, opts);
  [a, aId] = await signedIn('a');
  [b, bId] = await signedIn('b');
  const { data, error } = await a.from('plants').insert({ name: 'API test plant', check_interval_days: 5, notes: 'a-private-note' }).select().single();
  if (error) throw error;
  plantId = data.id;
  made.plants.push(plantId);
  const c = await a.from('checks').insert({ plant_id: plantId, result: 'watered', note: 'a-check-note' });
  if (c.error) throw c.error;
});

after(async () => {
  if (skip || !admin) return;
  console.log(graphqlOff ? '# GraphQL: pg_graphql is disabled on this project, so there is no GraphQL path to test.' : '# GraphQL: enabled and checked.');
  for (const t of ['transfers', 'claim_tokens', 'checks']) await admin.from(t).delete().in('plant_id', made.plants);
  await admin.from('plants').delete().in('id', made.plants);
  await admin.from('calendar_tokens').delete().in('owner_id', made.users);
  for (const id of made.users) await admin.auth.admin.deleteUser(id);
});

test('sign-ups are disabled for the public', { skip }, async () => {
  const s = await anon.auth.signUp({ email: email('signup'), password: randomBytes(24).toString('base64url') });
  assert.ok(s.error, 'signUp must fail');
  assert.match(s.error.code ?? s.error.message, /signup_disabled|not allowed/i);
  const o = await anon.auth.signInWithOtp({ email: email('otp'), options: { shouldCreateUser: true } });
  assert.ok(o.error, 'magic link for an unknown address must not create a user');
});

test('admin invites still work with sign-ups disabled (no email sent)', { skip }, async () => {
  const { data, error } = await admin.auth.admin.generateLink({ type: 'invite', email: email('invite') });
  assert.equal(error, null);
  made.users.push(data.user.id);
  assert.ok(data.properties.action_link);
  const p = await admin.from('profiles').select('id').eq('id', data.user.id);
  assert.equal(p.data.length, 1, 'profile created by trigger');
});

test('logged out: every table and function is refused or empty', { skip }, async () => {
  for (const t of ['profiles', 'plants', 'checks', 'calendar_tokens', 'claim_tokens', 'transfers', 'code_sends', 'waiting', 'devices', 'email_sends']) {
    const { data, error } = await anon.from(t).select('*');
    assert.ok(error || data.length === 0, `anon read ${t}`);
  }
  const ins = await anon.from('plants').insert({ name: 'x', check_interval_days: 3 });
  assert.ok(ins.error);
  const rpc = await anon.rpc('previous_checks', { p_plant: plantId });
  assert.ok(rpc.error || rpc.data.length === 0);
  const gql = await graphql(anon, '{ plantsCollection { edges { node { id name notes } } } }');
  assert.ok(!gql.body.includes('API test plant'), `anon GraphQL: ${gql.status}`);
});

test('a second user cannot read or write my plants or checks', { skip }, async () => {
  assert.deepEqual((await b.from('plants').select('*').eq('id', plantId)).data, []);
  assert.deepEqual((await b.from('checks').select('*').eq('plant_id', plantId)).data, []);
  const upd = await b.from('plants').update({ name: 'hijack' }).eq('id', plantId).select();
  assert.deepEqual(upd.data ?? [], []);
  const arch = await b.from('plants').update({ archived_at: new Date().toISOString() }).eq('id', plantId).select();
  assert.deepEqual(arch.data ?? [], []);
  assert.ok((await b.from('checks').insert({ plant_id: plantId, result: 'skipped' })).error);
  const del = await b.from('checks').delete().eq('plant_id', plantId).select();
  assert.deepEqual(del.data ?? [], []);
  assert.ok((await b.from('plants').insert({ name: 'x', check_interval_days: 3, owner_id: aId })).error);
  const gql = await graphql(b, '{ plantsCollection { edges { node { id name notes } } } checksCollection { edges { node { id note } } } }');
  assert.ok(!gql.body.includes('API test plant') && !gql.body.includes('a-check-note'), `B GraphQL: ${gql.status}`);
  const mine = await a.from('plants').select('name, archived_at').eq('id', plantId).single();
  assert.deepEqual(mine.data, { name: 'API test plant', archived_at: null });
});

test('transfer: inactive token refused, claim works once, new owner sees no notes or owner ids', { skip }, async () => {
  token = (await a.rpc('create_claim_token', { p_plant: plantId })).data;
  assert.match(token, /^[0-9a-f]{32}$/);

  const early = await admin.rpc('claim_plant', { p_token: token, p_new_owner: bId });
  assert.match(early.error?.message ?? '', /not active/);
  assert.ok((await b.rpc('claim_plant', { p_token: token, p_new_owner: bId })).error, 'users cannot call claim_plant');
  assert.deepEqual((await b.from('plants').select('id').eq('id', plantId)).data, [], 'sold-but-unclaimed plant hidden');

  assert.equal((await a.rpc('mark_sold', { p_plant: plantId })).error, null);
  const ok = await admin.rpc('claim_plant', { p_token: token, p_new_owner: bId });
  assert.equal(ok.error, null);
  const again = await admin.rpc('claim_plant', { p_token: token, p_new_owner: aId });
  assert.match(again.error?.message ?? '', /already used/);

  const plant = (await b.from('plants').select('*').eq('id', plantId).single()).data;
  assert.equal(plant.notes, '');
  assert.equal(plant.owner_id, bId);
  assert.deepEqual((await b.from('checks').select('*').eq('plant_id', plantId)).data, []);
  assert.deepEqual((await b.from('profiles').select('*').eq('id', aId)).data, []);
  assert.ok((await b.from('transfers').select('*')).error);
  assert.deepEqual((await b.from('claim_tokens').select('id')).data, []);

  const prev = await b.rpc('previous_checks', { p_plant: plantId });
  assert.equal(prev.error, null);
  assert.equal(prev.data.length, 1);
  assert.deepEqual(Object.keys(prev.data[0]).sort(), ['checked_at', 'result', 'source']);
  assert.equal(prev.data[0].source, 'previous home');

  const all = await b.rpc('previous_checks_mine');
  assert.equal(all.error, null);
  assert.deepEqual(Object.keys(all.data[0]).sort(), ['checked_at', 'plant_id', 'result', 'source']);
  assert.ok(all.data.every((r) => r.plant_id === plantId));
  assert.deepEqual((await a.rpc('previous_checks_mine')).data, [], 'old owner gets nothing back');
  assert.ok((await anon.rpc('previous_checks_mine')).error, 'logged out refused');

  const gql = await graphql(b, `{
    plantsCollection { edges { node { id owner_id notes } } }
    checksCollection { edges { node { owner_id note } } }
    profilesCollection { edges { node { id } } }
  }`);
  const everything = JSON.stringify([plant, prev.data]) + gql.body;
  assert.ok(!everything.includes(aId), 'previous owner id leaked');
  assert.ok(!everything.includes('a-private-note') && !everything.includes('a-check-note'), 'previous notes leaked');

  assert.deepEqual((await a.from('plants').select('id').eq('id', plantId)).data, [], 'old owner locked out');
});

/* ---------- Tags, cards, codes and leaving ---------- */

test('what only the server may do is refused to everybody else', { skip }, async () => {
  const calls = {
    tag_face: { p_code: 'abcdefgh' },
    card_face: { p_token: '0'.repeat(32) },
    claim_plant: { p_token: '0'.repeat(32), p_new_owner: bId },
    code_slot: { p_email: email('b') },
    code_slot_free: { p_email: email('b') },
    account_for: { p_email: email('a') },
    device_add: { p_user: bId, p_hash: 'x' },
    device_back: { p_hash: 'x' },
    erase_account: { p_user: aId },
    unused_invites: {},
    daily_digest_candidates: {},
  };
  for (const [fn, args] of Object.entries(calls)) {
    assert.ok((await b.rpc(fn, args)).error, `signed in: ${fn}`);
    assert.ok((await anon.rpc(fn, args)).error, `logged out: ${fn}`);
  }
  for (const [fn, args] of Object.entries({ make_tag: { p_plant: plantId }, give_plant: { p_plant: plantId, p_name: 'x' }, keep_plant: { p_plant: plantId } })) {
    assert.ok((await a.rpc(fn, args)).error, `not your plant any more: ${fn}`);
    assert.ok((await anon.rpc(fn, args)).error, `logged out: ${fn}`);
  }
  for (const t of ['code_sends', 'waiting', 'devices', 'email_sends']) assert.ok((await b.from(t).select('*')).error, `signed in reads ${t}`);
  assert.equal((await b.from('profiles').select('quiet_key')).data.length, 1, 'only your own stop-these-emails key');
});

test('a tag shows the public words and nothing else; a card moves the plant once', { skip }, async () => {
  const { data: plant } = await b.from('plants').insert({ name: 'b-private-name', species: 'Pothos', room: 'b-room', notes: 'b-note', check_interval_days: 7 }).select().single();
  made.plants.push(plant.id);
  const code = (await b.rpc('make_tag', { p_plant: plant.id })).data;
  assert.match(code, /^[a-hjkmnp-z2-9]{8}$/);
  assert.equal((await b.rpc('make_tag', { p_plant: plant.id })).data, code, 'a printed tag keeps working');
  const { token: card } = (await b.rpc('give_plant', { p_plant: plant.id, p_name: 'Golden pothos', p_grower: 'B' })).data;
  const tag = (await admin.rpc('tag_face', { p_code: code })).data;
  assert.deepEqual(tag, { name: 'Golden pothos', grower: 'B', species: 'Pothos' });
  const face = (await admin.rpc('card_face', { p_token: card })).data;
  assert.equal(face.state, 'ready');
  assert.doesNotMatch(JSON.stringify([tag, face]), /private|b-room|b-note/);

  assert.equal((await admin.rpc('claim_plant', { p_token: card, p_new_owner: aId })).data, plant.id);
  assert.equal((await admin.rpc('claim_plant', { p_token: card, p_new_owner: aId })).data, plant.id, 'pressing twice');
  assert.match((await admin.rpc('claim_plant', { p_token: card, p_new_owner: bId })).error.message, /already used/);
  const mine = (await a.from('plants').select('name, notes, room').eq('id', plant.id).single()).data;
  assert.deepEqual(mine, { name: 'Golden pothos', notes: '', room: '' });
});

// What netlify/functions/card.mjs and account.mjs rely on, read in the source of supabase/auth and
// tried here for real. No email goes out: generateLink only returns the code.
test('codes: an invite makes an account, a sign-in code never does, and both are 8 numbers', { skip }, async () => {
  const stranger = await admin.auth.admin.generateLink({ type: 'recovery', email: email('stranger') });
  assert.ok(stranger.error, 'no code for an address without an account');
  assert.equal((await admin.rpc('account_for', { p_email: email('stranger') })).data, null, 'and no account made');

  const invite = await admin.auth.admin.generateLink({ type: 'invite', email: email('new') });
  assert.equal(invite.error, null);
  made.users.push(invite.data.user.id);
  assert.match(invite.data.properties.email_otp, /^\d{8}$/);
  const phone = createClient(URL_, ANON, opts);
  assert.ok((await phone.auth.verifyOtp({ email: email('new'), token: '00000000', type: 'email' })).error);
  const first = await phone.auth.verifyOtp({ email: email('new'), token: invite.data.properties.email_otp, type: 'email' });
  assert.equal(first.error, null, 'a new person signs in with the code');
  assert.equal(first.data.user.id, invite.data.user.id);

  assert.equal((await admin.auth.admin.generateLink({ type: 'invite', email: email('new') })).error?.code, 'email_exists');
  const again = await admin.auth.admin.generateLink({ type: 'recovery', email: email('new') });
  assert.equal(again.error, null);
  const laptop = createClient(URL_, ANON, opts);
  const second = await laptop.auth.verifyOtp({ email: email('new'), token: again.data.properties.email_otp, type: 'email' });
  assert.equal(second.error, null, 'and so does somebody who has an account');

  const back = await admin.auth.admin.generateLink({ type: 'recovery', email: email('new') });
  const forgotten = createClient(URL_, ANON, opts);
  const third = await forgotten.auth.verifyOtp({ token_hash: back.data.properties.hashed_token, type: 'email' });
  assert.equal(third.error, null, 'a remembered browser comes back');
});

test('leaving: everything is gone, and the plant given away keeps only its days', { skip }, async () => {
  const [c, cId] = await signedIn('c');
  const { data: kept } = await c.from('plants').insert({ name: 'c-private-name', notes: 'c-note', check_interval_days: 7 }).select().single();
  const { data: given } = await c.from('plants').insert({ name: 'c-gave-this', check_interval_days: 7 }).select().single();
  made.plants.push(kept.id, given.id);
  for (const p of [kept, given]) assert.equal((await c.from('checks').insert({ plant_id: p.id, result: 'watered', note: 'c-check-note' })).error, null);
  const { token: card } = (await c.rpc('give_plant', { p_plant: given.id, p_name: 'Snake plant', p_grower: 'C' })).data;
  assert.equal((await admin.rpc('claim_plant', { p_token: card, p_new_owner: aId })).error, null);

  assert.equal((await admin.rpc('erase_account', { p_user: cId })).error, null);
  assert.equal((await admin.auth.admin.deleteUser(cId)).error, null);
  assert.deepEqual((await admin.from('plants').select('id').eq('id', kept.id)).data, []);
  assert.equal((await admin.rpc('account_for', { p_email: email('c') })).data, null);
  const left = JSON.stringify([(await admin.from('plants').select('*').eq('id', given.id)).data, (await admin.from('checks').select('*').eq('plant_id', given.id)).data, (await admin.from('transfers').select('*').eq('plant_id', given.id)).data]);
  assert.ok(!left.includes(cId) && !/c-gave|c-check|"grower":"C"/.test(left), left);
  assert.equal((await a.rpc('previous_checks', { p_plant: given.id })).data.length, 1, 'the new owner still sees the day it was checked');
});
