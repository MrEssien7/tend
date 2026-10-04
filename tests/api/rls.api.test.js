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
  for (const t of ['profiles', 'plants', 'checks', 'calendar_tokens', 'claim_tokens', 'transfers']) {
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
