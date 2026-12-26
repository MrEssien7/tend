import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WRITE_AFTER, duePlants, inSendWindow, localHour, renderDigest, worthWriting } from '../src/digest.js';
import handler from '../netlify/functions/daily.mjs';

const TZ = 'America/New_York';
const at = (iso) => new Date(iso);
const p = (id, name, d, last) => ({ id, name, check_interval_days: d, last_checked_at: last });

test('send window is 08:00 to 11:59 in the owner’s timezone', () => {
  assert.equal(localHour(at('2026-10-10T12:00:00Z'), TZ), 8); // EDT = UTC-4
  assert.equal(inSendWindow(at('2026-10-10T11:59:00Z'), TZ), false); // 07:59
  assert.equal(inSendWindow(at('2026-10-10T12:00:00Z'), TZ), true); // 08:00
  assert.equal(inSendWindow(at('2026-10-10T15:59:00Z'), TZ), true); // 11:59
  assert.equal(inSendWindow(at('2026-10-10T16:00:00Z'), TZ), false); // 12:00
  assert.equal(inSendWindow(at('2026-12-10T13:00:00Z'), TZ), true, '08:00 EST in winter');
});

test('due = next check today or earlier, or never checked; most overdue first', () => {
  const now = at('2026-10-10T12:30:00Z');
  const due = duePlants(
    [p('f', 'Fine', 7, '2026-10-08T15:00:00Z'), p('t', 'Today', 3, '2026-10-07T15:00:00Z'), p('l', 'Late', 2, '2026-10-01T15:00:00Z'), p('n', 'Never', 5, null)],
    TZ,
    now,
  );
  assert.deepEqual(due.map((e) => e.name), ['Late', 'Never', 'Today']);
});

test('email lists each due plant with a link to its check screen, names escaped', () => {
  const due = duePlants([p('a1', 'Fern <b>', 3, null), p('b2', 'Monstera', 7, '2026-10-01T15:00:00Z')], TZ, at('2026-10-10T12:30:00Z'));
  const { subject, text, html } = renderDigest(due, 'https://plants.edimaessien.dev');
  assert.equal(subject, 'Tend: 2 plants to check today');
  assert.match(text, /Monstera \(2 days overdue\): https:\/\/plants\.edimaessien\.dev\/#\/plant\/b2/);
  assert.match(html, /href="https:\/\/plants\.edimaessien\.dev\/#\/plant\/a1"/);
  assert.ok(html.includes('Fern &lt;b&gt;') && !html.includes('Fern <b>'));
  assert.equal(renderDigest(due.slice(0, 1), 'x').subject, 'Tend: check Monstera today');
});

/* ---------- Scheduled function with fakes ---------- */

function fakeDb(owners, already = 0) {
  const sends = new Set();
  return {
    sends,
    rpc: async (name) => ({
      data: {
        daily_digest_candidates: owners.map((o) => ({ ...o, last_sent: [...sends].filter((k) => k.startsWith(`${o.owner_id}|`)).map((k) => k.split('|')[1]).sort().at(-1) ?? null })),
        emails_today: already,
        sweep: [],
      }[name],
      error: null,
    }),
    from: (table) => {
      assert.equal(table, 'email_sends');
      return {
        insert: async ({ owner_id, local_date }) => {
          const k = `${owner_id}|${local_date}`;
          if (sends.has(k)) return { error: { code: '23505', message: 'duplicate' } };
          sends.add(k);
          return { error: null };
        },
        delete: () => ({ eq: (_c, o) => ({ eq: async (_c2, d) => (sends.delete(`${o}|${d}`), { error: null }) }) }),
      };
    },
  };
}
const owner = { owner_id: 'o1', email: 'me@test.invalid', timezone: TZ, plants: [{ ...p('a', 'Monstera', 3, null), since: '2026-10-09T15:00:00Z' }] };
const run = (db, now, fetchImpl, resendKey = 'rk') =>
  handler(new Request('https://x.test/'), {}, { supabase: db, now: at(now), resendKey, appUrl: 'https://plants.edimaessien.dev', fetch: fetchImpl }).then((r) => r.json());

test('sends once in the window, never twice the same day', async () => {
  const db = fakeDb([owner]);
  const sent = [];
  const fetchOk = async (url, init) => (sent.push({ url, body: JSON.parse(init.body), auth: init.headers.authorization }), new Response('{}'));
  assert.equal((await run(db, '2026-10-10T11:00:00Z', fetchOk)).sent, 0, '07:00: too early');
  assert.equal((await run(db, '2026-10-10T12:00:00Z', fetchOk)).sent, 1, '08:00: sends');
  assert.equal((await run(db, '2026-10-10T13:00:00Z', fetchOk)).sent, 0, '09:00: already sent');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, 'https://api.resend.com/emails');
  assert.equal(sent[0].auth, 'Bearer rk');
  assert.equal(sent[0].body.from, 'Tend <tend@mail.edimaessien.dev>');
  assert.deepEqual(sent[0].body.to, ['me@test.invalid']);
  assert.equal((await run(db, '2026-10-11T12:00:00Z', fetchOk)).sent, 0, 'and not again the next day');
});

test('somebody who stops answering gets five emails, then silence until they check', async () => {
  const last = '2026-10-01T15:00:00Z';
  const db = fakeDb([{ ...owner, plants: [p('a', 'Monstera', 7, last)] }]);
  const sent = [];
  for (let d = 0; d < 90; d++) {
    const day = new Date(Date.parse('2026-10-02T13:00:00Z') + d * 86400000);
    await run(db, day.toISOString(), async (_u, init) => (sent.push([Math.round((day - Date.parse('2026-10-08T13:00:00Z')) / 86400000), JSON.parse(init.body)]), new Response('{}')));
  }
  assert.deepEqual(sent.map(([d]) => d), WRITE_AFTER);
  assert.ok(sent.slice(0, -1).every(([, m]) => !/won’t write/.test(m.text)));
  assert.match(sent.at(-1)[1].text, /Tend won’t write about Monstera again until you check it\./);
});

test('a new plant going on the wait list doesn’t restart the others; a missed morning is made up', () => {
  const now = at('2026-10-20T13:00:00Z');
  const names = (plants, lastSent) => worthWriting(plants, TZ, now, lastSent).map((e) => e.name);
  const old = p('o', 'Forgotten', 7, '2026-08-01T15:00:00Z');
  const fresh = p('f', 'Fresh', 7, '2026-10-13T15:00:00Z');
  const missed = p('m', 'Missed', 7, '2026-10-12T15:00:00Z'); // due yesterday, when no email went out
  assert.deepEqual(names([old], '2026-09-02'), [], 'its last email has gone');
  assert.deepEqual(names([old, fresh], '2026-09-02'), ['Fresh'], 'and it stays out of the next one');
  assert.deepEqual(names([missed], '2026-10-18'), ['Missed']);
  assert.deepEqual(names([missed], '2026-10-19'), []);
  assert.deepEqual(names([old], null), ['Forgotten'], 'never written to: once');
  assert.deepEqual(names([{ ...p('n', 'New', 7, null), since: '2026-10-20T12:00:00Z' }], null), [], 'added this morning: they’re in the app');
  assert.deepEqual(names([{ ...p('n', 'New', 7, null), since: '2026-10-19T12:00:00Z' }], null), ['New']);
});

test('people signing in keep their share of the day’s emails', async () => {
  const many = Array.from({ length: 5 }, (_, i) => ({ ...owner, owner_id: `o${i}`, email: `o${i}@test.invalid` }));
  const db = fakeDb(many, 57);
  const r = await run(db, '2026-10-10T12:00:00Z', async () => new Response('{}'));
  assert.deepEqual([r.sent, r.waiting], [3, 2]);
});

test('nothing due: no email', async () => {
  const db = fakeDb([{ ...owner, plants: [p('a', 'Monstera', 7, '2026-10-09T15:00:00Z')] }]);
  const r = await run(db, '2026-10-10T12:00:00Z', async () => assert.fail('should not send'));
  assert.equal(r.sent, 0);
});

test('a failed send releases the claim so the next hour retries', async () => {
  const db = fakeDb([owner]);
  const r1 = await run(db, '2026-10-10T12:00:00Z', async () => new Response('down', { status: 500 }));
  assert.equal(r1.failed, 1);
  assert.equal(db.sends.size, 0);
  const r2 = await run(db, '2026-10-10T13:00:00Z', async () => new Response('{}'));
  assert.equal(r2.sent, 1);
});

test('without RESEND_API_KEY it still queries the database but sends nothing', async () => {
  const db = fakeDb([owner]);
  const r = await run(db, '2026-10-10T12:00:00Z', async () => assert.fail('no key, no send'), '');
  assert.deepEqual([r.owners, r.sent, r.skipped], [1, 0, 1]);
});
