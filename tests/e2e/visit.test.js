// A whole visit, with the real app, the real functions and the real database rules: Sam gives a plant
// away, Maya takes it home, a stranger scans the tag, and Maya leaves. No live project is touched.
// npm run test:e2e   (uses installed Chrome, or CHROME_PATH)
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { chromium } from 'playwright';
import { build } from 'vite';
import { ANON, SECRET, startSupabase } from '../stack/supabase.js';
import { startSite } from '../stack/site.js';

const PORT = 54399;
let sb, site, browser;
const errors = [];

before(async () => {
  sb = await startSupabase({ port: PORT });
  Object.assign(process.env, { VITE_SUPABASE_URL: sb.url, VITE_SUPABASE_PUBLISHABLE_KEY: ANON });
  await build({ logLevel: 'error', build: { outDir: 'dist-e2e', emptyOutDir: true }, envDir: 'tests' });
  site = await startSite({ dir: new URL('../../dist-e2e/', import.meta.url), supabase: createClient(sb.url, SECRET, { auth: { persistSession: false } }) });
  browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] } : { channel: 'chrome' });
  await sb.addUser('sam@test.invalid', 'secret');
});
after(async () => {
  await browser?.close();
  await site?.close();
  await sb?.close();
});

// Somebody with a phone of their own.
async function person(who) {
  const context = await browser.newContext({ viewport: { width: 393, height: 749 }, isMobile: true, hasTouch: true, locale: 'en-CA', timezoneId: 'America/Toronto' });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`${who}: ${e.stack ?? e}`));
  page.on('console', (m) => m.type() === 'error' && !/status of 4\d\d/.test(m.text()) && errors.push(`${who}: ${m.text()}`));
  return {
    page,
    context,
    open: (path) => page.goto(site.url + path),
    // A browser that never signed in is shown around first, so go through that door on the way to the form.
    async reach(sel) {
      const door = page.locator('[data-door]');
      await page.locator(`${sel}, [data-door]`).first().waitFor();
      if (await door.count()) await door.tap();
      return page.locator(sel).first();
    },
    async press(sel) {
      await (await this.reach(sel)).tap();
    },
    async type(sel, text) {
      await (await this.reach(sel)).fill(text);
    },
    see: (sel, want) => page.locator(sel).filter({ hasText: want }).first().waitFor({ timeout: 9000 }),
    text: () => page.locator('body').innerText(),
    // Safari, after a week without a visit
    wipe: () => page.evaluate(() => (localStorage.clear(), sessionStorage.clear())),
  };
}
const codeFor = async (address) => {
  for (let i = 0; i < 60; i++) {
    const at = site.mail.findLastIndex((m) => m.to[0] === address);
    if (at >= 0) return site.mail.splice(at, 1)[0].subject.match(/^([\d ]+) is/)[1].replace(' ', '');
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`no email for ${address}`);
};
const db = async (sql, params) => (await sb.db.query(sql, params)).rows;

let sam, maya, token, tagCode, plantId;

test('Sam signs in with a password, makes a tag and a card', async () => {
  sam = await person('Sam');
  await sam.open('/');
  await sam.see('.page h1', 'Tend');
  await sam.press('[data-way]');
  await sam.type('[name=email]', 'sam@test.invalid');
  await sam.type('[name=password]', 'secret');
  await sam.press('[type=submit]');
  await sam.see('.say h2', 'No plants yet');
  await sam.press('.act');
  await sam.type('[name=name]', 'Dad’s pothos');
  await sam.type('[name=species]', 'Golden pothos');
  await sam.type('[name=notes]', 'From the funeral');
  await sam.press('[type=submit]');
  await sam.see('.say p', 'New here');
  await sam.press('.act');
  await sam.page.waitForTimeout(700);
  await sam.press('[data-answer=watered]');
  await sam.see('.say h2', 'Done for today');

  [{ id: plantId }] = await db(`select id from plants where name = 'Dad’s pothos'`);
  await sam.open(`/#/plant/${plantId}`);
  await sam.press('.pair a:first-child');
  assert.equal(await sam.page.locator('[name=public_name]').inputValue(), 'Golden pothos', 'suggests the kind, not his own name for it');
  await sam.type('[name=grower]', 'Sam');
  await sam.press('[type=submit]');
  await sam.see('[data-print]', 'Print it');
  [{ tag_code: tagCode }] = await db('select tag_code from plants where id = $1', [plantId]);
  assert.ok((await sam.text()).includes(`/t/${tagCode}`));

  await sam.press('[data-back]');
  await sam.press('.pair a:last-child');
  const answer = sam.page.waitForResponse(/give_plant/);
  await sam.press('[type=submit]');
  token = (await (await answer).json()).token;
  await sam.see('.ticket .name', 'Golden pothos is yours');
  assert.equal(await sam.page.locator('.ticket .qr').count(), 1);
});

test('a stranger scans the tag: care only, nothing about Sam’s private words', async () => {
  const stranger = await person('stranger');
  await stranger.open(`/t/${tagCode}`);
  await stranger.see('.tag h1', 'Golden pothos');
  await stranger.see('.facts', 'not safe for cats or dogs');
  await stranger.see('.line', 'Sam');
  assert.doesNotMatch(await stranger.page.content(), /Dad|funeral|sam@test/);
  await stranger.press('.sheet .act');
  await stranger.see('.page h1', 'How to check the soil');
  await stranger.press('[data-back]');
  await stranger.see('.tag h1', 'Golden pothos');
  await stranger.open('/privacy');
  await stranger.see('.page h1', 'What Tend keeps');
  await stranger.open('/t/zzzzzzzz');
  await stranger.see('.page h1', 'No plant on this tag');
  await stranger.context.close();
});

test('Maya scans the card, signs up with a code, and the plant is on her week', async () => {
  maya = await person('Maya');
  await maya.open(`/#/c/${token}`);
  await maya.see('.tag h1', 'Golden pothos');
  await maya.see('.sheet', 'Watered today.');
  await maya.see('.sheet', 'Tend will email you that morning.');
  await maya.press('[data-take]');
  await maya.type('[name=email]', 'not an address');
  await maya.press('.sheet [type=submit]');
  await maya.see('.sheet .wrong', 'doesn’t look right');
  await maya.type('[name=email]', 'Maya@test.invalid');
  // Reads what Tend keeps first, and comes back to where she was.
  await maya.press('.sheet a[href="#/privacy"]');
  await maya.see('.page h1', 'What Tend keeps');
  await maya.press('[data-back]');
  await maya.type('[name=email]', 'Maya@test.invalid');
  await maya.press('.sheet [type=submit]');
  await maya.see('.sheet h2', 'Type the code');
  const code = await codeFor('maya@test.invalid');
  // Her phone throws the page away while she's in her mail.
  await maya.page.reload();
  await maya.see('.sheet', 'Maya@test.invalid');
  await maya.page.locator('[name=code]').pressSequentially('00000000');
  await maya.see('.sheet .wrong', 'doesn’t match');
  await maya.type('[name=code]', '');
  await maya.page.locator('[name=code]').pressSequentially(code);
  await maya.see('.say h2', 'Golden pothos');
  await maya.see('.say p', 'It’s yours.');
  assert.equal(await maya.page.evaluate(() => location.hash), '#/');
  const [plant] = await db('select p.name, p.notes, p.room, u.email from plants p join auth.users u on u.id = p.owner_id where p.id = $1', [plantId]);
  assert.deepEqual(plant, { name: 'Golden pothos', notes: '', room: '', email: 'maya@test.invalid' });
  assert.doesNotMatch(await maya.page.content(), /Dad|funeral|sam@test/);
  await maya.press('[data-tab=plants]');
  await maya.press('.shelf a');
  await maya.see('.history li', 'Watered in its last home');
});

test('Sam’s screen says it has a new home, and it’s gone from his plants', async () => {
  await sam.see('.page h1', 'It has a new home');
  await sam.open('/#/plants');
  await sam.see('.page', 'No plants yet');
  // The same card, once more, on his phone and on somebody else's.
  await sam.open(`/#/c/${token}`);
  await sam.see('.page h1', 'This card has been used');
  await maya.open(`/#/c/${token}`);
  await maya.see('.plant-page h1', 'Golden pothos');
});

test('the tag now opens the check for her', async () => {
  await maya.open(`/t/${tagCode}`);
  await maya.see('.sheet', 'is on your week');
  await maya.press('.sheet .act');
  await maya.see('.asked h2', 'How does it feel?');
});

test('Safari forgets her, the cookie doesn’t; signing out does', async () => {
  await maya.open('/');
  await maya.wipe();
  await maya.page.reload();
  await maya.see('.say', 'Golden pothos');
  assert.equal(await maya.page.evaluate(() => document.cookie), 'tend_here=1', 'a script can’t read the key');
  await maya.open('/#/settings');
  await maya.press('[data-signout]');
  await maya.see('.page h1', 'Tend');
  await maya.page.reload();
  await maya.page.waitForTimeout(800);
  await maya.see('.page h1', 'Tend');
  assert.equal((await db(`select count(*)::int n from devices d join auth.users u on u.id = d.owner_id where u.email = 'maya@test.invalid'`))[0].n, 0);
});

test('she signs in again with a code; a stranger’s address gets the same words and no email', async () => {
  await sb.db.query('delete from code_sends');
  await maya.type('[name=email]', 'nobody@test.invalid');
  await maya.press('[type=submit]');
  await maya.see('form h2', 'Type the code');
  assert.equal(site.mail.length, 0);
  await maya.press('[data-code=other]');
  await maya.type('[name=email]', 'maya@test.invalid');
  await maya.press('[type=submit]');
  await maya.see('form', 'maya@test.invalid');
  await maya.page.locator('[name=code]').pressSequentially(await codeFor('maya@test.invalid'));
  await maya.see('.say', 'Golden pothos');
});

test('reminders off in Settings, and on again', async () => {
  await maya.open('/#/settings');
  await maya.press('[data-reminders=off]');
  await maya.see('.settings', 'Tend isn’t emailing you.');
  const on = async () => (await db(`select reminders from profiles p join auth.users u on u.id = p.id where u.email = 'maya@test.invalid'`))[0].reminders;
  assert.equal(await on(), false);
  await maya.press('[data-reminders=on]');
  await maya.see('.settings', 'An email the morning a plant needs checking');
  assert.equal(await on(), true);
});

test('used the card in the camera app’s own browser? The normal one leads back to the plant', async () => {
  const other = await person('Maya, other browser');
  await other.open(`/#/c/${token}`);
  await other.see('.page', 'Was it you?');
  await other.press('.page .act'); // Sign in
  await sb.db.query('delete from code_sends');
  await other.type('[name=email]', 'maya@test.invalid');
  await other.press('[type=submit]');
  await other.see('form h2', 'Type the code');
  await other.page.locator('[name=code]').pressSequentially(await codeFor('maya@test.invalid'));
  await other.see('.say', 'Golden pothos');
  // And after Safari has wiped it, the cookie signs her in while the card says it's been used.
  await other.wipe();
  await other.open(`/?again#/c/${token}`);
  await other.see('.plant-page h1', 'Golden pothos');
  await other.context.close();
});

test('two plants, two tabs: signing in with one sorts out the other', async () => {
  const cards = [];
  for (const kind of ['Snake plant', 'Spider plant']) {
    const [{ id }] = await db(`insert into plants (owner_id, name, species, check_interval_days) select id, 'x', $1, 7 from auth.users where email = 'sam@test.invalid' returning id`, [kind]);
    cards.push((await sb.asUser((await sb.byEmail('sam@test.invalid')).id)('select give_plant($1, $2) g', [id, kind])).rows[0].g.token);
  }
  await sb.db.query('delete from code_sends');
  const noor = await person('Noor');
  await noor.open(`/#/c/${cards[0]}`);
  await noor.press('[data-take]');
  await noor.type('[name=email]', 'noor@test.invalid');
  await noor.press('.sheet [type=submit]');
  await noor.see('.sheet h2', 'Type the code');
  await codeFor('noor@test.invalid');
  const second = await noor.context.newPage();
  await second.goto(`${site.url}/#/c/${cards[1]}`);
  await sb.db.query('delete from code_sends');
  await second.locator('[data-take]').tap();
  await second.locator('[name=email]').fill('noor@test.invalid');
  await second.locator('.sheet [type=submit]').tap();
  await second.locator('[name=code]').pressSequentially(await codeFor('noor@test.invalid'));
  await second.locator('.say h2').filter({ hasText: 'Spider plant' }).waitFor({ timeout: 9000 });
  await noor.page.bringToFront();
  await noor.see('.sheet', 'It goes on the week of noor@test.invalid.');
  await noor.press('[data-take]');
  await noor.see('.say h2', 'Snake plant');
  await noor.context.close();
});

test('signing out everywhere reaches the other browser too', async () => {
  const other = await person('Maya’s lost phone');
  await sb.db.query('delete from code_sends');
  await other.open('/');
  await other.type('[name=email]', 'maya@test.invalid');
  await other.press('[type=submit]');
  await other.page.locator('[name=code]').pressSequentially(await codeFor('maya@test.invalid'));
  await other.see('.say', 'Golden pothos');
  await maya.open('/#/settings');
  await maya.press('[data-signout=all]');
  await maya.see('.page h1', 'Tend');
  await other.wipe(); // its session runs out within the hour; without the cookie it can't get a new one
  await other.page.reload();
  await other.see('.page h1', 'Tend');
  await other.context.close();
  await sb.db.query('delete from code_sends');
  await maya.type('[name=email]', 'maya@test.invalid');
  await maya.press('[type=submit]');
  await maya.page.locator('[name=code]').pressSequentially(await codeFor('maya@test.invalid'));
  await maya.see('.say', 'Golden pothos');
  await maya.open('/#/settings');
});

test('she deletes her account: gone from the database, the tag and this phone', async () => {
  await maya.press('a[href="#/leave"]');
  await maya.see('.page', 'your 1 plant');
  const saved = maya.page.waitForEvent('download');
  await maya.press('[data-save-copy]');
  assert.equal((await saved).suggestedFilename(), 'My plants from Tend.csv');
  await maya.press('[data-erase]');
  await maya.see('[data-erase]', 'Press again');
  await maya.page.waitForTimeout(800);
  await maya.press('[data-erase]');
  await maya.see('.page h1', 'It’s all gone');
  assert.equal(await sb.byEmail('maya@test.invalid'), undefined);
  assert.equal((await db('select count(*)::int n from plants where id = $1', [plantId]))[0].n, 0);
  assert.equal((await db('select count(*)::int n from transfers where plant_id is null'))[0].n, 1, 'that a plant found a home still counts');
  await maya.page.reload();
  await maya.open('/');
  await maya.see('.page h1', 'Tend');
  assert.equal(await maya.page.evaluate(() => document.cookie), '');
  await maya.open(`/t/${tagCode}?fresh`);
  await maya.see('.page h1', 'No plant on this tag');
});

test('nothing went wrong on anybody’s screen', () => assert.deepEqual(errors, []));

test('a stranger without a card leaves an address', async () => {
  const kim = await person('kim');
  await kim.open('/#/join');
  await kim.page.locator('[name=email]').fill('kim@test.invalid');
  await kim.page.locator('[type=submit]').tap();
  await kim.see('.page h2', 'You’re on the list');
  assert.equal((await db(`select count(*)::int n from waiting where email = 'kim@test.invalid'`))[0].n, 1);
});
