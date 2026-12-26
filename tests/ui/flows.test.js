// Plays the demo build (the real app with made-up plants) in Chrome and checks what happened.
// npm run test:ui          uses installed Chrome, or CHROME_PATH
// SIZE=360x640 REDUCE=1    another screen, or reduced motion
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const [width, height] = (process.env.SIZE ?? '393x749').split('x').map(Number);
const calm = Boolean(process.env.REDUCE);
const touch = width < 900;
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', webp: 'image/webp', woff2: 'font/woff2', svg: 'image/svg+xml' };
const root = new URL('../../dist-demo/', import.meta.url);
let server;
let browser;

before(async () => {
  server = createServer(async (req, res) => {
    const path = req.url.split('?')[0].slice(1) || 'index.html';
    try {
      const body = await readFile(new URL(path, root));
      res.writeHead(200, { 'content-type': TYPES[path.split('.').pop()] ?? 'application/octet-stream' }).end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((r) => server.listen(0, r));
  browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] } : { channel: 'chrome' });
});
after(async () => {
  await browser?.close();
  server?.close();
});

// Opens one situation of the demo and hands over a few short verbs.
const flow = (name, scene, play) =>
  test(name, async () => {
    const context = await browser.newContext({ viewport: { width, height }, isMobile: touch, hasTouch: touch, reducedMotion: calm ? 'reduce' : 'no-preference', locale: 'en-CA', permissions: ['clipboard-read', 'clipboard-write'] });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await page.goto(`http://localhost:${server.address().port}/?scene=${scene}`);
    await page.waitForFunction(() => document.querySelector('.say h2')?.textContent || document.body.dataset.view === 'out');
    const t = {
      page,
      press: (sel) => (touch ? page.locator(sel).first().tap() : page.locator(sel).first().click()),
      text: (sel) => page.locator(sel).first().innerText(),
      go: (hash) => page.evaluate((h) => void (location.hash = h), hash),
      see: (sel, want) => page.locator(sel).filter({ hasText: want }).first().waitFor({ timeout: 9000 }),
      idle: () => page.waitForFunction(() => document.getElementById('week').dataset.mode === 'idle', null, { timeout: 9000 }),
      ask: async () => {
        await t.press('.act');
        await page.waitForFunction(() => document.getElementById('week').dataset.mode === 'ask');
        await page.waitForTimeout(800); // the guard against a double press
      },
    };
    await play(t);
    assert.deepEqual(errors, []);
    await context.close();
  });

flow('dry: watered, moves on, and Undo survives leaving the screen', 'due', async (t) => {
  await t.see('.say h2', 'White Champion Anthurium');
  await t.ask();
  await t.press('[data-answer=watered]');
  await t.see('.asked h2', 'Watered.');
  await t.see('.say h2', 'Done for today');
  await t.go('#/plants');
  await t.see('.page h1', 'Plants');
  assert.equal(await t.page.locator('[data-undo]').isVisible(), false);
  await t.go('#/');
  await t.press('[data-undo]');
  await t.see('.say h2', 'White Champion Anthurium');
});

flow('Undo works from the first moment, and goes back to the question', 'due', async (t) => {
  await t.ask();
  await t.press('[data-r=addnote]');
  await t.page.keyboard.type('Leaning again');
  await t.press('[data-answer=watered]');
  await t.see('.asked h2', 'Watered.');
  await t.press('[data-r=takeback]');
  await t.see('.asked h2', 'How does it feel?');
  assert.equal(await t.page.locator('[data-r=note]').inputValue(), 'Leaning again');
  await t.page.waitForTimeout(3000);
  assert.equal(await t.page.locator('#week').getAttribute('data-mode'), 'ask', 'it stays there');
  await t.press('[data-answer=skipped]');
  await t.see('.say h2', 'Done for today');
  await t.go('#/plants');
  await t.press('.shelf a:has-text("White Champion")');
  await t.see('.history li', 'Leaning again');
  assert.equal(await t.page.locator('.history li').count(), 6, 'only the second answer is on record');
});

flow('an empty day shows the next plant looking in, and it takes you to its day', 'one', async (t) => {
  await t.see('.say h2', 'Nothing to do today');
  assert.equal(await t.page.locator('.plant').count(), 1);
  const [plant, card] = [await t.page.locator('.plant .hopper > img').boundingBox(), await t.page.locator('.stage').boundingBox()];
  assert.ok(plant.x < card.x + card.width && plant.x + plant.width > card.x + card.width, 'only part of it is in the card');
  await t.page.mouse.click(card.x + card.width - 14, card.y + card.height * 0.7);
  await t.see('.act', 'Check it now');
});

flow('a double press on the way to another day opens nothing', 'one', async (t) => {
  await t.page.waitForTimeout(600);
  const box = await t.page.locator('.act').boundingBox();
  for (let i = 0; i < 2; i++) {
    await t.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await t.page.waitForTimeout(120);
  }
  await t.page.waitForTimeout(700);
  assert.equal(await t.page.locator('#week').getAttribute('data-mode'), 'idle');
  await t.see('.act', 'Check it now');
});

flow('checks leave nothing behind for Back to stumble over', 'three', async (t) => {
  for (const left of ['2 plants today', 'Watered ten days ago', 'Done for today']) {
    await t.page.waitForTimeout(600);
    await t.ask();
    await t.press('[data-answer=watered]');
    await t.idle();
    await t.see('.say', left);
  }
  assert.equal(await t.page.evaluate(() => history.state.depth), 0);
});

flow('how to check: opens from the question, and the note is still there after', 'due', async (t) => {
  await t.ask();
  await t.press('[data-r=addnote]');
  await t.page.keyboard.type('Wilting');
  await t.go('#/how');
  await t.see('.page h1', 'How to check the soil');
  await t.page.goBack();
  await t.see('.asked h2', 'How does it feel?');
  assert.equal(await t.page.locator('[data-r=note]').inputValue(), 'Wilting');
});

flow('more plants than fit: the last place leads to all of them', 'many', async (t) => {
  await t.press('.more');
  await t.see('.page h1', 'Plants');
  assert.equal(await t.page.locator('.shelf li').count(), 16);
  const [strip, track] = await t.page.evaluate(() => [document.querySelector('.strip').scrollWidth, document.querySelector('.track').offsetWidth]);
  assert.equal(strip, track, 'the strip ends where its days end');
});

flow('archiving the only plant does not pretend you never had one', 'one', async (t) => {
  await t.go('#/plants');
  await t.press('.shelf a');
  await t.press('[data-archive]');
  await t.see('.page h1', 'Plants');
  await t.go('#/');
  await t.see('.say h2', 'No plants on your week');
});

flow('moist: left, with a note that shows in the history', 'due', async (t) => {
  await t.ask();
  await t.press('[data-r=addnote]');
  await t.page.keyboard.type('Two new leaves');
  await t.press('[data-answer=skipped]');
  await t.see('.asked h2', 'Still moist, so you left it.');
  await t.idle();
  await t.go('#/plants');
  await t.press('.shelf a:has-text("White Champion")');
  await t.see('.history li', 'Two new leaves');
});

flow('a double press opens the check and does not answer it', 'due', async (t) => {
  const box = await t.page.locator('.act').first().boundingBox();
  for (let i = 0; i < 3; i++) {
    await t.page.mouse.click(box.x + box.width / 3, box.y + box.height / 2);
    await t.page.waitForTimeout(110);
  }
  await t.page.waitForTimeout(900);
  assert.equal(await t.page.locator('#week').getAttribute('data-mode'), 'ask');
});

flow('going back closes the check instead of leaving the app', 'due', async (t) => {
  await t.ask();
  await t.page.goBack();
  await t.idle();
  await t.ask();
  const box = await t.page.locator('.notnow').boundingBox();
  for (let i = 0; i < 2; i++) await t.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await t.idle();
  await t.page.waitForTimeout(400);
  assert.equal(await t.page.evaluate(() => document.body.dataset.view), 'week', 'a double press doesn’t open the month');
  await t.see('.say h2', 'White Champion Anthurium');
  // Two presses before the first has gone anywhere: still only one step back, not out of Tend.
  await t.ask();
  await t.page.evaluate(() => ['', ''].forEach(() => document.querySelector('.notnow').click()));
  await t.page.waitForTimeout(500);
  await t.idle();
  await t.go('#/plants');
  await t.press('.shelf a');
  await t.page.locator('[data-back]').waitFor();
  await t.page.evaluate(() => ['', ''].forEach(() => document.querySelector('[data-back]').click()));
  await t.see('.page h1', 'Plants');
});

flow('no connection: it says so, keeps the question, and works the second time', 'due', async (t) => {
  await t.ask();
  await t.page.evaluate(() => void (globalThis.demoOffline = true));
  await t.press('[data-answer=watered]');
  await t.see('#toast', 'didn’t save');
  assert.equal(await t.page.locator('#week').getAttribute('data-mode'), 'ask');
  await t.page.evaluate(() => void (globalThis.demoOffline = false));
  await t.press('[data-dismiss]');
  await t.page.waitForTimeout(500); // the question is new again, so the guard against a double press is too
  await t.press('[data-answer=watered]');
  await t.see('.say h2', 'Done for today');
});

flow('three on one day: one at a time, and the count goes down', 'three', async (t) => {
  await t.see('.say p', '3 plants today');
  await t.press('[aria-label^="White Champion"][data-stand]');
  await t.see('.say h2', 'White Champion Anthurium');
  await t.ask();
  await t.press('[data-answer=watered]');
  await t.see('.say p', '2 plants today');
});

flow('adding a plant: the picture follows the name, and it waits today', 'none', async (t) => {
  await t.press('.act');
  await t.press('[type=submit]');
  await t.see('.wrong', 'Give it a name first.');
  await t.page.waitForFunction(() => {
    const at = document.querySelector('.wrong:not([hidden])').getBoundingClientRect();
    return at.top > 0 && at.bottom < innerHeight; // it brings the message onto the screen
  });
  await t.page.locator('[name=name]').fill('Golden pothos');
  assert.equal(await t.text('.kind[aria-pressed=true]'), 'Pothos');
  await t.press('.kind[data-kind=snake]');
  assert.equal(await t.page.locator('[name=species]').inputValue(), 'Snake plant');
  await t.press('[data-step="1"]');
  assert.equal(await t.page.locator('[name=check_interval_days]').inputValue(), '8');
  await t.press('[type=submit]');
  await t.see('.say p', 'New here. Feel its soil to start.');
});

flow('one plant: take the suggestion, edit it, archive it, bring it back', 'due', async (t) => {
  await t.go('#/plants');
  await t.press('.shelf a:has-text("White Champion")');
  await t.see('.better h2', 'every 12 days');
  await t.press('[data-apply-interval]');
  await t.see('.rhythm b', '12');
  await t.press('text=Edit');
  await t.page.locator('[name=name]').fill('Champ');
  await t.press('[type=submit]');
  await t.see('.page h1', 'Champ');
  await t.press('[data-archive]');
  await t.press('.links a[href="#/archived"]');
  await t.press('.shelf a:has-text("Champ")');
  await t.press('text=Bring it back');
  await t.see('.next a', 'Check');
});

flow('settings: a calendar link shown once, then out and in again', 'due', async (t) => {
  await t.go('#/settings');
  await t.press('[data-rotate]');
  await t.page.locator('#feed').waitFor();
  await t.press('[data-copy]');
  await t.see('[data-copy]', 'Copied');
  await t.go('#/plants');
  await t.go('#/settings');
  await t.see('.settings section', 'made on');
  assert.equal(await t.page.locator('#feed').count(), 0);
  await t.press('[data-signout]');
  await t.see('.page h1', 'Tend');
  await t.press('[data-way]'); // a password, for accounts that have one
  await t.page.locator('[name=email]').fill('a@example.com');
  await t.page.locator('[name=password]').fill('x');
  await t.press('[type=submit]');
  await t.page.waitForFunction(() => document.body.dataset.view === 'week');
});

flow('unknown addresses say so', 'due', async (t) => {
  for (const hash of ['#/plant/nope', '#/check/nope', '#/anything']) {
    await t.go(hash);
    await t.see('.page h1', 'It isn’t here');
  }
});

/* ---------- Tags, cards, and the way in and out ---------- */

flow('a tag: the warning first on a plant that can kill a cat, and no account needed', 'lily', async (t) => {
  await t.see('.tag h1', 'Easter lily');
  assert.match(await t.text('.facts div'), /^Pets/, 'before the water');
  assert.equal(await t.page.locator('.nav, [data-tab]').first().isVisible(), false);
  await t.press('.sheet .act');
  await t.see('.page h1', 'How to check the soil');
  await t.press('[data-back]');
  await t.see('.tag h1', 'Easter lily');
});

flow('handed a plant: the plant first, then an address, then a code, and it stands on its day', 'card', async (t) => {
  await t.see('.tag h1', 'Golden pothos');
  assert.equal(await t.page.locator('.sheet input').count(), 0, 'no form before you know what it is');
  await t.see('.sheet', 'Tend will email you that morning.');
  await t.press('[data-take]');
  await t.press('.sheet [type=submit]');
  await t.see('.sheet .wrong', 'Type your email address first.');
  await t.page.locator('[name=email]').fill('maya@example.com');
  await t.press('.sheet [type=submit]');
  await t.see('.sheet h2', 'Type the code');
  await t.page.locator('.demo-mail b').waitFor();
  const code = (await t.text('.demo-mail b')).replace(/\D/g, '');
  await t.press('.demo-mail');
  assert.equal(await t.page.locator('[data-code=again]').isDisabled(), true, 'one code at a time');
  await t.page.locator('[name=code]').pressSequentially(code.slice(0, 5));
  assert.equal(await t.page.locator('[name=code]').inputValue(), `${code.slice(0, 4)} ${code[4]}`);
  await t.page.locator('[name=code]').pressSequentially(code.slice(5)); // the last number sends it
  await t.see('.say h2', 'Golden pothos');
  await t.see('.say p', 'It’s yours.');
  assert.equal(await t.page.evaluate(() => history.state.depth), 0, 'the card isn’t behind Back');
});

// A code half covered by a panel can't be scanned, and that has happened once.
const inTheOpen = (t) =>
  t.page.evaluate(() => {
    const svg = document.querySelector('.ticket .qr');
    const b = svg.getBoundingClientRect();
    const spots = [[0.05, 0.05], [0.95, 0.05], [0.05, 0.95], [0.95, 0.95], [0.5, 0.5]];
    return b.top >= 0 && b.bottom <= innerHeight && spots.every(([x, y]) => svg.contains(document.elementFromPoint(b.left + b.width * x, b.top + b.height * y)));
  });

flow('giving a plant away: the whole code is in the open, and the plant can stay after all', 'give', async (t) => {
  await t.press('.pair a:last-child');
  await t.press('.writing [type=submit]');
  await t.see('.ticket .name', 'Pothos is yours');
  await t.page.waitForTimeout(700);
  assert.equal(await inTheOpen(t), true);
  await t.press('[data-back]');
  await t.see('.plant-page', 'Its card is out');
  await t.press('.pair a:last-child');
  await t.see('.ticket .name', 'Pothos is yours');
  await t.press('[data-keep]');
  await t.page.locator('.plant-page').waitFor();
  assert.doesNotMatch(await t.text('.plant-page'), /Its card is out/);
});

flow('its tag: the words are suggested, and both sides go to the printer', 'give', async (t) => {
  await t.press('.pair a:first-child');
  assert.equal(await t.page.locator('[name=public_name]').inputValue(), 'Pothos', 'the kind, not your own name for it');
  await t.page.locator('[name=public_name]').fill('');
  await t.press('.writing [type=submit]');
  await t.see('.wrong', 'name');
  await t.page.locator('[name=public_name]').fill('Golden pothos');
  await t.page.locator('[name=grower]').fill('Edima');
  await t.press('.writing [type=submit]');
  await t.press('[data-print=tag]');
  await t.page.locator('.demo-paper .tag').first().waitFor();
  assert.equal(await t.page.locator('.demo-paper .tag').count(), 2);
  const [a, b] = await t.page.locator('.demo-paper .tag').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
  assert.ok(Math.abs(a - b) < 1, 'folded, the edges meet');
});

flow('signing in with a code, and a wrong one first', 'out', async (t) => {
  await t.press('[data-door]');
  await t.see('.page h1', 'Tend');
  await t.press('[type=submit]');
  await t.see('.wrong', 'Type your email address first.');
  await t.page.locator('[name=email]').fill('you@example.com');
  await t.press('[type=submit]');
  await t.page.locator('.demo-mail b').waitFor();
  const code = (await t.text('.demo-mail b')).replace(/\D/g, '');
  await t.press('.demo-mail');
  await t.page.locator('[name=code]').pressSequentially(String(99999999 - Number(code)).padStart(8, '0'));
  await t.see('.wrong', 'doesn’t match');
  await t.page.locator('[name=code]').fill('');
  await t.page.locator('[name=code]').pressSequentially(code);
  await t.page.waitForFunction(() => document.body.dataset.view === 'week');
});

flow('leaving: a double press isn’t a yes, a second one is', 'due', async (t) => {
  await t.go('#/settings');
  await t.press('a[href="#/leave"]');
  await t.see('.page', 'your 6 plants');
  await t.page.locator('[data-erase]').dblclick({ force: true });
  await t.see('[data-erase]', 'Press again');
  await t.page.waitForTimeout(900);
  await t.press('[data-erase]');
  await t.see('.page h1', 'It’s all gone');
});

flow('moving on from a card before your plants have loaded still gets you there', 'card', async (t) => {
  await t.see('.tag h1', 'Golden pothos');
  await t.page.evaluate(() => demoStart('give')); // signed in, still on the card, and off to a plant in the same breath
  await t.see('.plant-page h1', 'Golden pothos');
  await t.page.evaluate(() => demoStart('tag'));
  await t.see('.tag h1', 'Golden pothos');
  await t.page.evaluate(() => demoStart('due'));
  await t.page.waitForFunction(() => document.body.dataset.view === 'week' && document.querySelector('.say h2')?.textContent);
});

flow('from a video: the front door, trying it, and back', 'new', async (t) => {
  await t.press('a[href="/try"]');
  await t.see('#try', 'Nothing is saved');
  await t.see('.say h2', 'White Champion Anthurium');
  await t.ask();
  await t.press('[data-answer=watered]');
  await t.see('#try-word', 'That’s all there is to it');
  await t.press('#try-word button');
  assert.equal(await t.page.locator('#try-word').isVisible(), false);
  await t.press('#try button');
  await t.see('.hello', 'I have an account');
  assert.equal(await t.page.locator('#try').count(), 0);
});

flow('an answer taken back isn’t the end of trying', 'new', async (t) => {
  await t.press('a[href="/try"]');
  await t.see('.say h2', 'White Champion Anthurium');
  await t.ask();
  await t.press('[data-answer=watered]');
  await t.see('.asked h2', 'Watered.');
  await t.press('[data-r=takeback]');
  await t.see('.asked h2', 'How does it feel?');
  await t.page.waitForTimeout(3500);
  assert.equal(await t.page.locator('#try-word').innerText(), '');
});

flow('no card: hearing when you can join, from the end of trying', 'new', async (t) => {
  await t.press('a[href="/try"]');
  await t.see('.say h2', 'White Champion Anthurium');
  await t.ask();
  await t.press('[data-answer=watered]');
  await t.press('#try-word a');
  await t.see('.page h2', 'Hear when you can join');
  await t.press('[type=submit]');
  await t.see('.wrong', 'Type your email address first');
  await t.page.locator('[name=email]').fill('kim');
  await t.press('[type=submit]');
  await t.see('.wrong', 'doesn’t look right');
  await t.page.locator('[name=email]').fill('kim@example.com');
  await t.press('[type=submit]');
  await t.see('.page h2', 'You’re on the list');
  await t.see('.page p', 'kim@example.com');
});
