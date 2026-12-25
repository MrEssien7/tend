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
});

flow('no connection: it says so, keeps the question, and works the second time', 'due', async (t) => {
  await t.ask();
  await t.page.evaluate(() => void (globalThis.demoOffline = true));
  await t.press('[data-answer=watered]');
  await t.see('#toast', 'didn’t save');
  assert.equal(await t.page.locator('#week').getAttribute('data-mode'), 'ask');
  await t.page.evaluate(() => void (globalThis.demoOffline = false));
  await t.press('[data-dismiss]');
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
