// The Netlify Functions, with the real supabase-js, the real migrations and a stand-in for the project.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { ANON, SECRET, startSupabase } from './stack/supabase.js';
import tag from '../netlify/functions/tag.mjs';
import card from '../netlify/functions/card.mjs';
import account from '../netlify/functions/account.mjs';
import quiet from '../netlify/functions/quiet.mjs';
import waiting from '../netlify/functions/waiting.mjs';
import daily from '../netlify/functions/daily.mjs';

const plain = { auth: { persistSession: false, autoRefreshToken: false } };
let sb, supabase, sam, mail, resend;
const quietly = console.error;

before(async () => {
  sb = await startSupabase();
  supabase = createClient(sb.url, SECRET, plain);
  const u = await sb.addUser('sam@test.invalid', 'pw');
  sam = createClient(sb.url, ANON, plain);
  await sam.auth.signInWithPassword({ email: 'sam@test.invalid', password: 'pw' });
  sam.id = u.id;
  console.error = () => {}; // failures are part of these tests
});
after(async () => {
  console.error = quietly;
  await sb.close();
});

const deps = (more) => ({ supabase, resendKey: 'rk', appUrl: 'https://tend.test', steady: 0, pause: 1, fetch: (url, init) => resend(url, init), ...more });
const fresh = () => {
  mail = [];
  resend = async (_url, init) => (mail.push(JSON.parse(init.body)), new Response('{}'));
};
const post = async (fn, path, body, { jwt, cookie, ...more } = {}) => {
  const req = new Request(`https://tend.test/api/${path}`, { method: 'POST', body: body && JSON.stringify(body), headers: { ...(jwt && { authorization: `Bearer ${jwt}` }), ...(cookie && { cookie }) } });
  const res = await fn(req, { params: { step: path.split('/').pop() } }, deps(more));
  const text = await res.text();
  return { status: res.status, cookies: res.headers.getSetCookie(), type: res.headers.get('content-type'), cache: res.headers.get('cache-control'), ...(text ? JSON.parse(text) : {}) };
};
const codeIn = (m) => m.subject.match(/^([\d ]+) is/)[1].replace(' ', '');
const later = (by) => sb.db.query('update code_sends set sent_at = sent_at - $1::interval', [by]);
async function give(name = 'Golden pothos', grower = 'Sam', client = sam) {
  const { data: plant } = await client.from('plants').insert({ name: 'Private name', species: 'Golden pothos', check_interval_days: 7, notes: 'private' }).select().single();
  await client.from('checks').insert({ plant_id: plant.id, result: 'watered', note: 'private too' });
  const { data } = await client.rpc('give_plant', { p_plant: plant.id, p_name: name, p_grower: grower });
  return { id: plant.id, card: data.token };
}
async function arrive(email, theCard) {
  fresh();
  assert.equal((await post(card, 'card/code', { card: theCard, email })).status, 200);
  const client = createClient(sb.url, ANON, plain);
  const { data, error } = await client.auth.verifyOtp({ email, token: codeIn(mail[0]), type: 'email' });
  assert.equal(error, null);
  client.id = data.user.id;
  client.jwt = data.session.access_token;
  return client;
}

/* ---------- Tags ---------- */

test('a tag: public words only, kept by the CDN for a minute; anything else is a 404', async () => {
  const { id } = await give();
  const { data: code } = await sam.rpc('make_tag', { p_plant: id });
  const get = (c, d = deps()) => tag(new Request(`https://tend.test/api/tag/${c}`), { params: { code: c } }, d);
  const res = await get(code);
  assert.deepEqual(await res.json(), { name: 'Golden pothos', grower: 'Sam', look: 'pothos', care: 'pothos' });
  assert.match(res.headers.get('netlify-cdn-cache-control'), /max-age=60/);
  for (const c of ['zzzzzzzz', 'ABCDEFGH', 'x', "a';drop"]) assert.equal((await get(c)).status, 404, c);
  assert.equal((await get(code, deps({ supabase: createClient('http://127.0.0.1:1', SECRET, plain) }))).status, 503);
});

/* ---------- Cards ---------- */

test('a new person: looks, asks for a code, signs in, takes the plant', async () => {
  fresh();
  const { id, card: token } = await give();
  const look = await post(card, 'card/look', { card: token });
  assert.deepEqual([look.state, look.name, look.grower, look.look, look.care, look.every, look.checks, look.last_result], ['ready', 'Golden pothos', 'Sam', 'pothos', 'pothos', 7, 1, 'watered']);
  assert.ok(!JSON.stringify(look).match(/private|species/i));
  assert.equal(look.cache, 'no-store');

  const asked = await post(card, 'card/code', { card: token, email: ' Maya@Test.invalid ' });
  assert.deepEqual([asked.status, asked.digits], [200, 8]);
  assert.equal(mail.length, 1);
  assert.deepEqual(mail[0].to, ['maya@test.invalid']);
  assert.match(mail[0].subject, /^\d{4} \d{4} is your Tend code$/);
  assert.doesNotMatch(mail[0].text + mail[0].html, /https?:/, 'no link in it');

  const maya = createClient(sb.url, ANON, plain);
  assert.ok((await maya.auth.verifyOtp({ email: 'maya@test.invalid', token: '00000000', type: 'email' })).error);
  const { data } = await maya.auth.verifyOtp({ email: 'maya@test.invalid', token: codeIn(mail[0]), type: 'email' });
  const jwt = data.session.access_token;
  assert.equal((await post(card, 'card/take', { card: token })).status, 401, 'not without signing in');
  assert.deepEqual((await post(card, 'card/take', { card: token }, { jwt })).plant, id);
  assert.deepEqual((await post(card, 'card/take', { card: token }, { jwt })).plant, id, 'twice is fine');
  const mine = await maya.from('plants').select('*');
  assert.deepEqual(mine.data.map((p) => [p.name, p.notes]), [['Golden pothos', '']]);
  assert.equal((await post(card, 'card/look', { card: token }, { jwt })).state, 'yours');
  assert.equal((await post(card, 'card/look', { card: token })).state, 'used');
  const samJwt = (await sam.auth.getSession()).data.session.access_token;
  assert.deepEqual([(await post(card, 'card/take', { card: token }, { jwt: samJwt })).state], ['used']);
});

test('somebody who already has an account gets a sign-in code for the same one', async () => {
  const theo = await arrive('theo@test.invalid', (await give()).card);
  const again = await arrive('Theo@test.invalid', (await give()).card).catch((e) => e);
  assert.ok(again instanceof Error, 'asked again within 40 seconds');
  await later('41 seconds');
  const second = await arrive('theo@test.invalid', (await give()).card);
  assert.equal(second.id, theo.id);
});

test('no card, no account: a used, called back or made-up card sends nothing and makes nobody', async () => {
  fresh();
  const people = async () => (await sb.db.query('select count(*)::int n from auth.users')).rows[0].n;
  const before = await people();
  const { id, card: token } = await give();
  await sam.rpc('keep_plant', { p_plant: id });
  assert.deepEqual([(await post(card, 'card/code', { card: token, email: 'x@test.invalid' })).status], [409]);
  assert.equal((await post(card, 'card/code', { card: 'f'.repeat(32), email: 'x@test.invalid' })).state, 'unknown');
  for (const bad of ['', 'short', 'F'.repeat(32), { $ne: 1 }, null]) assert.equal((await post(card, 'card/code', { card: bad, email: 'x@test.invalid' })).state, 'unknown');
  const good = (await give()).card;
  for (const email of ['', 'nope', 'a@b', 'a b@test.invalid', 'a@test.invalid,b@test.invalid', '<a@test.invalid>', `${'a'.repeat(250)}@test.invalid`, 5]) {
    assert.deepEqual([(await post(card, 'card/code', { card: good, email })).error], ['email'], String(email));
  }
  assert.equal((await post(card, 'card/code', { card: good, email: 'x@test.invalid' }, { resendKey: '' })).error, 'noemail');
  assert.equal(mail.length, 0);
  assert.equal(await people(), before);
});

test('email trouble: says what kind, and lets you ask again at once', async () => {
  const token = (await give()).card;
  const ask = () => post(card, 'card/code', { card: token, email: 'lee@test.invalid' });
  resend = async () => new Response('{"name":"daily_quota_exceeded"}', { status: 429 });
  assert.deepEqual([(await ask()).error], ['full']);
  resend = async () => new Response('down', { status: 500 });
  assert.deepEqual([(await ask()).error], ['send']);
  fresh();
  const ok = resend;
  let busy = 2;
  resend = async (...a) => (busy-- > 0 ? new Response('{"name":"rate_limit_exceeded"}', { status: 429 }) : ok(...a));
  assert.equal((await ask()).status, 200, 'too many in one second: waits and tries again');
  assert.equal(mail.length, 1);
  assert.equal((await ask()).error, 'soon');
});

/* ---------- Signing in ---------- */

test('a sign-in code goes only to people who have an account, and the answer doesn’t tell', async () => {
  await later('1 hour');
  fresh();
  const known = await post(account, 'account/code', { email: 'SAM@test.invalid' });
  const unknown = await post(account, 'account/code', { email: 'stranger@test.invalid' });
  assert.deepEqual({ ...known }, { ...unknown });
  assert.deepEqual(mail.map((m) => m.to[0]), ['sam@test.invalid']);
  assert.equal(await sb.byEmail('stranger@test.invalid'), undefined, 'and never makes one');
  assert.equal((await post(account, 'account/code', { email: 'stranger@test.invalid' })).error, 'soon', 'asking twice looks the same too');
  const c = createClient(sb.url, ANON, plain);
  assert.equal((await c.auth.verifyOtp({ email: 'sam@test.invalid', token: codeIn(mail[0]), type: 'email' })).data.user.id, sam.id);
});

test('email down, used up or slow: still nothing that tells who has an account', async () => {
  const ways = [
    ['down', async () => new Response('no', { status: 500 })],
    ['used up', async () => new Response('{"message":"daily quota exceeded"}', { status: 429 })],
    ['slow', async (_u, i) => (await new Promise((r) => setTimeout(r, 500)), mail.push(JSON.parse(i.body)), new Response('{}'))],
  ];
  for (const [what, how] of ways) {
    await later('1 day');
    fresh();
    resend = how;
    const after = [];
    const time = async (email) => {
      const from = Date.now();
      const req = new Request('https://tend.test/api/account/code', { method: 'POST', body: JSON.stringify({ email }) });
      const res = await account(req, { params: { step: 'code' }, waitUntil: (p) => after.push(p) }, deps({ steady: 120 }));
      return { status: res.status, said: await res.text(), ms: Date.now() - from };
    };
    const [known, unknown] = [await time('sam@test.invalid'), await time('stranger@test.invalid')];
    assert.deepEqual([known.status, known.said], [unknown.status, unknown.said], what);
    assert.ok(Math.abs(known.ms - unknown.ms) < 60, `${what}: ${known.ms} and ${unknown.ms} ms`);
    await Promise.all(after);
    if (what === 'slow') assert.equal(mail.length, 1, 'and the email still goes out after the answer');
    else assert.equal((await supabase.rpc('code_slot', { p_email: 'sam@test.invalid' })).data, 'ok', `${what}: you can ask again at once`);
  }
});

test('signing out everywhere forgets every browser, and only yours', async () => {
  const lee = await arrive('everywhere@test.invalid', (await give()).card);
  const cookie = async (jwt) => (await post(account, 'account/stay', null, { jwt })).cookies[0].split(';')[0];
  const [phone, laptop] = [await cookie(lee.jwt), await cookie(lee.jwt)];
  const sams = await cookie((await sam.auth.getSession()).data.session.access_token);
  assert.equal((await post(account, 'account/forget', { everywhere: true }, { cookie: laptop })).status, 401, 'a cookie alone isn’t enough');
  assert.equal((await post(account, 'account/forget', { everywhere: true }, { cookie: laptop, jwt: lee.jwt })).status, 204);
  for (const c of [phone, laptop]) assert.equal((await post(account, 'account/back', null, { cookie: c })).status, 401);
  assert.equal((await post(account, 'account/back', null, { cookie: sams })).status, 200);
  await post(account, 'account/forget', null, { cookie: sams });
});

test('a remembered browser gets back in after its storage is wiped; a forgotten one doesn’t', async () => {
  const jwt = (await sam.auth.getSession()).data.session.access_token;
  assert.equal((await post(account, 'account/stay')).status, 401);
  const kept = await post(account, 'account/stay', null, { jwt });
  assert.equal(kept.status, 204);
  assert.equal(kept.cookies.length, 2);
  assert.match(kept.cookies[0], /^__Host-tend=[\w-]{43}; Path=\/; Max-Age=31536000; Secure; HttpOnly; SameSite=Strict$/);
  assert.match(kept.cookies[1], /^tend_here=1; .*SameSite=Lax$/);
  const cookie = `other=1; ${kept.cookies[0].split(';')[0]}; tend_here=1`;
  const token = cookie.match(/__Host-tend=([\w-]+)/)[1];
  assert.equal((await sb.db.query('select count(*)::int n from devices where token_hash = $1', [token])).rows[0].n, 0, 'only a hash is stored');

  const back = await post(account, 'account/back', null, { cookie });
  assert.equal(back.status, 200);
  const c = createClient(sb.url, ANON, plain);
  assert.equal((await c.auth.verifyOtp({ token_hash: back.key, type: 'email' })).data.user.id, sam.id);
  assert.ok((await c.auth.verifyOtp({ token_hash: back.key, type: 'email' })).error, 'that key works once');

  for (const bad of [undefined, '__Host-tend=short', `__Host-tend=${'A'.repeat(43)}`]) {
    const no = await post(account, 'account/back', null, { cookie: bad });
    assert.equal(no.status, 401);
    assert.match(no.cookies[0], /^__Host-tend=; .*Max-Age=0/);
  }
  assert.equal((await post(account, 'account/forget', null, { cookie })).status, 204);
  assert.equal((await post(account, 'account/back', null, { cookie })).status, 401);
});

test('ten browsers each: the one used longest ago makes room; a year unused is forgotten', async () => {
  for (let i = 0; i < 12; i++) {
    await supabase.rpc('device_add', { p_user: sam.id, p_hash: `h${i}` });
    await sb.db.query(`update devices set used_at = now() - (100 - $1::int) * interval '1 day' where token_hash = $2`, [i, `h${i}`]);
  }
  const left = (await sb.db.query('select token_hash h from devices where owner_id = $1 order by used_at', [sam.id])).rows.map((r) => r.h);
  assert.deepEqual(left, ['h2', 'h3', 'h4', 'h5', 'h6', 'h7', 'h8', 'h9', 'h10', 'h11']);
  await sb.db.query(`update devices set used_at = now() - interval '13 months' where token_hash = 'h2'`);
  assert.equal((await supabase.rpc('device_back', { p_hash: 'h2' })).data, null);
  assert.equal((await supabase.rpc('device_back', { p_hash: 'h3' })).data, 'sam@test.invalid');
});

/* ---------- Leaving ---------- */

test('erasing: only your own account, all of it, and pressing again after a failure finishes it', async () => {
  await later('1 day');
  const lee = await arrive('lee@test.invalid', (await give()).card);
  await lee.from('plants').insert({ name: 'Lee’s', check_interval_days: 3 });
  assert.equal((await post(account, 'account/erase')).status, 401);
  assert.equal((await post(account, 'account/erase', null, { jwt: 'made.up.token' })).status, 401);

  const broken = { ...supabase, rpc: (...a) => supabase.rpc(...a), auth: { getUser: (j) => supabase.auth.getUser(j), admin: { deleteUser: async () => ({ error: { message: 'down' } }) } } };
  assert.equal((await post(account, 'account/erase', null, { jwt: lee.jwt, supabase: broken })).status, 503);
  assert.ok(await sb.byEmail('lee@test.invalid'));
  const done = await post(account, 'account/erase', null, { jwt: lee.jwt });
  assert.equal(done.status, 204);
  assert.equal(done.type, null, 'nothing to read, so it doesn’t claim to be JSON');
  assert.match(done.cookies[0], /Max-Age=0/);
  assert.equal(await sb.byEmail('lee@test.invalid'), undefined);
  assert.equal((await sb.db.query('select count(*)::int n from plants where owner_id = $1', [lee.id])).rows[0].n, 0);
  assert.equal((await post(account, 'account/erase', null, { jwt: lee.jwt })).status, 401, 'an old session can’t do anything more');
  assert.ok(await sb.byEmail('sam@test.invalid'), 'nobody else is touched');
});

/* ---------- Reminders ---------- */

test('stopping reminders from an email: a mail app’s button works, a scanner opening the link changes nothing', async () => {
  fresh();
  const now = new Date();
  now.setUTCHours(13, 0, 0, 0);
  await sam.from('profiles').update({ timezone: 'America/Toronto' }).eq('id', sam.id);
  const { data: waiting } = await sam.from('plants').insert({ name: 'Waiting', check_interval_days: 3 }).select().single();
  await sb.db.query(`update plants set since = now() - interval '2 days' where id = $1`, [waiting.id]);
  await sb.db.query('delete from email_sends');
  await sb.db.query('delete from code_sends');
  await daily(new Request('https://tend.test/'), {}, deps({ now }));
  const letter = mail.find((m) => m.to[0] === 'sam@test.invalid');
  const link = letter.headers['List-Unsubscribe'].slice(1, -1);
  assert.equal(letter.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  assert.ok(letter.text.includes(link) && letter.html.includes(link));

  const on = async () => (await sam.from('profiles').select('reminders').single()).data.reminders;
  const opened = await quiet(new Request(link), {}, deps());
  assert.deepEqual([opened.status, opened.headers.get('location')], [302, `https://tend.test/#/quiet/${new URL(link).searchParams.get('key')}`]);
  assert.equal(await on(), true);
  const pressed = await quiet(new Request(link, { method: 'POST', body: 'List-Unsubscribe=One-Click' }), {}, deps());
  assert.equal(pressed.status, 200);
  assert.equal(await on(), false);
  await sb.db.query('delete from email_sends');
  fresh();
  await daily(new Request('https://tend.test/'), {}, deps({ now }));
  assert.ok(!mail.some((m) => m.to[0] === 'sam@test.invalid'));
  for (const key of ['', 'x', '00000000-0000-0000-0000-000000000000']) {
    assert.equal((await quiet(new Request(`https://tend.test/api/quiet?key=${key}`, { method: 'POST' }), {}, deps())).status, 404);
  }
});

test('an address that asked for a code and never used it is deleted after a week', async () => {
  await later('1 day');
  fresh();
  const token = (await give()).card;
  await post(card, 'card/code', { card: token, email: 'typo@test.invalid' });
  const run = () => daily(new Request('https://tend.test/'), {}, deps()).then((r) => r.json());
  assert.equal((await run()).cleaned, 0);
  await sb.db.query(`update auth.users set created_at = now() - interval '8 days'`);
  assert.equal((await run()).cleaned, 1);
  assert.equal(await sb.byEmail('typo@test.invalid'), undefined);
  assert.ok(await sb.byEmail('sam@test.invalid'));
});

test('hearing when you can join', async () => {
  fresh();
  const ask = (email, more) => post(waiting, 'waiting', { email }, more);
  assert.equal((await ask('Kim@test.invalid')).status, 200);
  const again = await ask('kim@test.invalid');
  const known = await ask('sam@test.invalid');
  assert.deepEqual([again.status, again.listed], [known.status, known.listed], 'an account gets the same answer');
  assert.equal(mail.length, 0);
  for (const bad of ['', 'kim', 'a@b.c, d@e.fg', null, { a: 1 }]) assert.equal((await ask(bad)).status, 400);
  assert.equal((await sb.db.query(`select count(*)::int n from waiting where email = 'kim@test.invalid'`)).rows[0].n, 1);
  assert.equal((await ask('new@test.invalid', { supabase: { rpc: async () => ({ error: { message: 'down' } }) } })).status, 503);
  assert.equal((await waiting(new Request('https://tend.test/api/waiting'), {}, deps())).status, 405);
});
