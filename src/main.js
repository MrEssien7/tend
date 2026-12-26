import { LOGO } from './logo.js';
import './styles/fonts.css';
import './styles/tokens.css';
import './styles/app.css';
import './styles/week.css';
import './styles/tag.css';
import * as store from './storage.js';
import * as api from './api.js';
import { enterCode, getSession, leave, onAuthChange, sendCode, signIn, signOut, signOutEverywhere } from './auth.js';
import { AGAIN_AFTER, Arrival } from './arrive.js';
import { toCsv } from './copy.js';
import { KINDS, lookOf } from './look.js';
import { qr } from './qr.js';
import { daysBetween } from './status.js';
import { Week, calm, itemsOf } from './ui/week.js';
import { archivedPage, formPage, howPage, joinPage, leavePage, messagePage, monthPage, plantPage, plantsPage, preview, privacyPage, settingsPage, signInPage } from './ui/pages.js';
import { cardOutPage, cardPaper, givePage, kindOf, myTagPage, tagPage, tagPaper, wordsPage } from './ui/tag.js';
import { esc } from './ui/html.js';

/* ---------- The shell: the week stays put, other screens come and go on top of it ---------- */

const app = document.getElementById('app');
const toast = document.getElementById('toast');
app.innerHTML = `
  <a class="brand" href="#/" aria-label="Tend">${LOGO}</a>
  <section id="week" class="week" aria-label="Your week"></section>
  <main id="page"></main>
  <nav id="nav" aria-label="Main">
    <button type="button" class="round press undo" data-undo hidden>Undo</button>
    <div class="tabs"><i aria-hidden="true"></i><a href="#/" data-tab="week">Week</a><a href="#/plants" data-tab="plants">Plants</a></div>
    <a class="round press add" href="#/new" aria-label="Add a plant"><svg width="20" height="20" viewBox="0 0 20 20" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M10 2v16M2 10h16"/></svg></a>
  </nav>`;
const page = document.getElementById('page');
const paper = document.getElementById('paper'); // what the printer gets, hidden on screen
const nav = document.getElementById('nav');
const undoButton = nav.querySelector('[data-undo]');

let session = null;
let who; // whose plants these are: undefined until we know, null for nobody
let data = null;
let today = new Date();
let route = null; // the screen showing now
let depth = history.state?.depth ?? 0; // how many screens deep, kept with each one, so Back never leaves the app by accident
let leaving = Promise.resolve(); // stepping back takes the browser a moment; the next step waits for it
let month = null; // the month on show in the calendar
let freshLink = null; // a just-made calendar link, shown once
let tzSynced = false;
let me = null; // whether reminders are on, for Settings
const scrolled = new Map();
const faces = new Map(); // tags already looked up: code -> what they show
const cards = new Map(); // cards made just now: plant id -> { token, expires_at }. Shown once, never stored
const SITE = import.meta.env.VITE_SITE ?? location.origin; // the demo stands somewhere else than the real site

const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const feedUrl = (token) => `${SITE}/calendar/${token}.ics`;
const tagUrl = (code) => `${SITE}/t/${code}`;
const cardUrl = (token) => `${SITE}/#/c/${token}`; // after the #, so it never ends up in a server's log
const items = () => itemsOf(data, today);

// Anyone may see these, signed in or not: a tag, a card, the way to stop reminders, and what Tend keeps.
const isOpen = (r) => /^\/(t|c|quiet)\/|^\/(privacy|how|join)$/.test(r ?? '');
// While trying Tend out there's no account behind it, so a tag or a card made here would lead nowhere.
const notHere = (r) => import.meta.env.TRY && /^\/(t|c|quiet)\/|^\/(settings|leave|join)$|\/(tag|give)\b/.test(r);
const hashRoute = () => location.hash.replace(/^#/, '') || '/';

const week = new Week(document.getElementById('week'), {
  data: () => data,
  async check(plant, result, note) {
    const check = await store.logCheck(plant.id, result, note);
    data.checks.push(check);
    if (route === `/plant/${plant.id}`) showPlant(plant.id, false, true); // you went back while it was saving
    return check;
  },
  async undo(check) {
    await store.deleteCheck(check.id);
    data.checks = data.checks.filter((c) => c.id !== check.id);
  },
  failed: (ex) => say(`That didn’t save. ${ex.message}`),
  ask: (id) => leaving.then(() => (location.hash = `#/check/${id}`)),
  open: (id) => (location.hash = `#/plant/${id}`),
  add: () => (location.hash = '#/new'),
  retry: () => load().then(() => data && go()),
  // Leaving a check. After an answer the week is already moving, so only the address changes.
  home() {
    if (week.mode === 'ask') return back('#/');
    if (route?.startsWith('/check/')) {
      const { from } = history.state ?? {};
      route = '/';
      // Opened from the week, so step back to it. Putting a second week on top would make Back do nothing once.
      if (from === '/') {
        leaving = new Promise((done) => addEventListener('hashchange', done, { once: true }));
        history.back();
      } else history.replaceState({ depth, from }, '', '#/');
      dress();
    }
  },
  painted: () => dress(),
});

const arrival = new Arrival({
  api,
  enterCode,
  page,
  show: (html) => show(html),
  me: () => session?.user.email ?? null,
  here: (card) => route === `/c/${card}`,
  async yours(id) {
    if (!data) await load();
    instead(`#/plant/${id}`);
  },
  async done(id) {
    await load();
    instead('#/');
    if (data) week.welcome(id);
  },
});

/* ---------- Data ---------- */

let loads = 0;
async function load() {
  const asked = who;
  const n = ++loads;
  try {
    const got = await store.getAll();
    if (asked !== who || n !== loads) return; // somebody else signed in meanwhile, or something newer was asked for
    data = got;
    today = new Date();
    week.setData(data, today);
  } catch (ex) {
    if (asked !== who || n !== loads) return;
    if (data) say(ex.message);
    else week.setError(ex.message);
    return;
  }
  if (tzSynced) return;
  // The calendar feed is worked out on a server, so it needs to know which day it is here.
  store.syncTimezone(timeZone()).then(
    () => (tzSynced = true),
    () => {},
  );
}

const put = (plant) => {
  const i = data.plants.findIndex((p) => p.id === plant.id);
  if (i < 0) data.plants.push(plant);
  else data.plants[i] = plant;
  week.setData(data, today);
};

/* ---------- Moving between screens ---------- */

// Go somewhere without leaving the screen you're on in the way of Back.
const instead = (hash) => {
  history.replaceState({ depth }, '', hash);
  go();
};
// Once per press: a second one before the first has arrived would go two screens back, or out of Tend.
let going = null;
const back = (fallback) => {
  if (depth === 0) return instead(fallback);
  if (going) return;
  going = setTimeout(() => (going = null), 1000);
  history.back();
};

// Which parts of the frame belong to the screen on show.
function dress() {
  const check = route?.startsWith('/check/') || week.mode === 'ask' || week.mode === 'after';
  const on = !session ? 'out' : /^\/(new$|plant\/[\w-]+\/(edit|tag|give)|c\/|leave$)/.test(route ?? '') ? 'form' : route === '/' || check || route === null ? 'week' : 'page';
  document.body.dataset.view = on === 'week' && check ? 'check' : on;
  week.el.inert = on !== 'week';
  nav.inert = on === 'out' || on === 'form' || check;
  const tab = /^\/(plants|plant\/|archived|settings)/.test(route ?? '') ? 'plants' : 'week';
  nav.dataset.on = tab;
  for (const a of nav.querySelectorAll('[data-tab]')) {
    if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  undoButton.hidden = !(on === 'week' && week.canUndo());
  if (week.last) undoButton.setAttribute('aria-label', `Undo: ${week.last.result === 'watered' ? 'watered' : 'left'} ${week.last.name}`);
}

// again: the same screen with newer data, so it stays where it was scrolled to.
function show(html, { shared, again = false, top = again ? window.scrollY : 0, focus = true } = {}) {
  const from = shared && page.querySelector(`[data-shared="${CSS.escape(shared)}"]`);
  const swap = () => {
    page.innerHTML = html;
    // A page that a plant travels to doesn't make an entrance of its own, then or when the plant has landed.
    page.firstElementChild.classList.toggle('again', again || Boolean(from && !calm()));
    window.scrollTo(0, top);
    const title = page.querySelector('h1')?.textContent;
    document.title = title && title !== 'Tend' ? `${title} · Tend` : 'Tend';
    dress();
    grow();
    middle(page.querySelector('.kind[aria-pressed="true"]'), 'auto');
    if (focus && !again) page.querySelector('h1')?.focus({ preventScroll: true });
  };
  if (!from || calm() || !document.startViewTransition) return swap();
  // The plant you touched is the one that travels to the next screen.
  from.style.viewTransitionName = 'plant';
  const t = document.startViewTransition(() => {
    swap();
    const to = page.querySelector(`[data-shared="${CSS.escape(shared)}"]`);
    if (to) to.style.viewTransitionName = 'plant';
  });
  t.finished.finally(() => {
    page.querySelectorAll('[data-shared]').forEach((el) => (el.style.viewTransitionName = ''));
  });
}

const missing = () => show(messagePage('It isn’t here', 'That plant doesn’t exist, or it isn’t yours.'));

function go() {
  const before = route;
  if (before !== null) scrolled.set(before, window.scrollY);
  route = location.hash.replace(/^#/, '') || '/';
  const again = before === route && page.childElementCount > 0;
  let m;
  clearInterval(watching);
  if (notHere(route)) return show(messagePage('Not while you’re trying', 'Tags, cards and settings come with your own account.'));
  if (isOpen(route)) {
    if (week.mode === 'ask') week.close();
    else week.settle();
    if (route === '/privacy') return show(privacyPage(), { again });
    if (route === '/join') return show(joinPage(), { again });
    if (route === '/how') return show(howPage(), { again });
    if ((m = route.match(/^\/c\/(\w+)$/))) return arrival.open(m[1]);
    if ((m = route.match(/^\/t\/(\w+)$/))) return showTag(m[1], again);
    return showQuiet(route.slice(7));
  }
  arrival.close();
  if (!session) return showSignIn();
  const plantId = (r) => r?.match(/^\/plant\/([\w-]+)$/)?.[1];
  if (route !== '/' && !route.startsWith('/check/')) {
    if (!data) return dress();
    if (week.mode === 'ask') week.close();
    else week.settle();
  }
  if (route === '/') {
    document.title = 'Tend';
    page.innerHTML = '';
    if (week.mode === 'ask') week.close();
    dress();
    return;
  }
  if ((m = route.match(/^\/check\/([\w-]+)$/))) {
    if (!data) return dress();
    if (!week.open(m[1])) {
      route = '/missing'; // not a check after all, so the week goes away behind the message
      return missing();
    }
    page.innerHTML = '';
    dress();
    return;
  }
  if (route === '/month') {
    if (!again) month = today;
    return showMonth(again);
  }
  if (route === '/plants') {
    return show(plantsPage({ items: items(), archived: data.plants.filter((p) => p.archived_at).length, today }), {
      again,
      shared: plantId(before),
      top: again || plantId(before) ? (scrolled.get('/plants') ?? 0) : 0,
    });
  }
  if (route === '/archived') return show(archivedPage(data), { again, shared: plantId(before) });
  if (route === '/settings') return showSettings();
  if (route === '/leave') {
    const live = data.plants.filter((p) => p.sold_at && !p.archived_at).length;
    return show(leavePage({ plants: data.plants.length, checks: data.checks.length, out: live }), { again });
  }
  if (route === '/new') {
    show(formPage({ plants: data.plants }), { focus: false });
    if (matchMedia('(hover: hover)').matches) page.querySelector('[name="name"]').focus();
    return;
  }
  if ((m = route.match(/^\/plant\/([\w-]+)\/edit$/))) {
    const plant = data.plants.find((p) => p.id === m[1]);
    return plant ? show(formPage({ plants: data.plants, plant })) : missing();
  }
  if ((m = route.match(/^\/plant\/([\w-]+)\/(tag|give)(\/words|\/again)?$/))) {
    const plant = data.plants.find((p) => p.id === m[1] && !p.archived_at);
    if (!plant) return missing();
    return m[2] === 'tag' ? showMyTag(plant, m[3], before) : showGive(plant, m[3], before);
  }
  if ((m = route.match(/^\/plant\/([\w-]+)$/))) return showPlant(m[1], /^\/(plants|archived)$/.test(before ?? ''), again);
  show(messagePage('It isn’t here', 'There’s nothing at that address.'));
}

function showPlant(id, travel = false, again = false) {
  const plant = data.plants.find((p) => p.id === id);
  if (!plant) return missing();
  const previous = data.previous.filter((c) => c.plant_id === id).sort((a, b) => new Date(b.checked_at) - new Date(a.checked_at));
  show(plantPage({ plant, checks: data.checks, previous, today }), { shared: travel ? id : undefined, again });
}

const showMonth = (again) => show(monthPage({ items: items(), checks: data.checks, today, month, reach: week.n }), { again });

async function showSettings(again = false) {
  const draw = (link, more) =>
    show(settingsPage({ link, me, fresh: Boolean(freshLink), feedUrl: freshLink && feedUrl(freshLink), timeZone: timeZone(), email: session?.user.email }), { again: more });
  if (!again) draw(null);
  try {
    const [link, mine] = await Promise.all([store.getCalendarLink(), store.getMe()]);
    if (route !== '/settings') return;
    me = mine;
    draw(link, true);
    freshLink = null;
  } catch (ex) {
    say(ex.message);
  }
}

/* ---------- Tags, cards and codes ---------- */

// Somebody scanned a pot. Everyone gets the care page; on your own plant it leads to the check.
async function showTag(code, again) {
  const here = route;
  if (!faces.has(code)) {
    try {
      faces.set(code, await api.tagFace(code));
    } catch (ex) {
      if (route === here) show(messagePage('This tag didn’t load', ex.message, '<button type="button" class="act main press" data-look-again>Try again</button>'));
      return;
    }
    if (route !== here) return;
  }
  const face = faces.get(code);
  const mine = data && items().find((it) => it.plant.tag_code === code);
  if (face) return show(tagPage({ face, mine, signedIn: Boolean(session), today }), { again });
  show(messagePage('No plant on this tag', 'Its owner may have left Tend. The soil still tells you what to do.', '<a class="act main press" href="#/how">How to check the soil</a>'));
}

async function showMyTag(plant, words, before) {
  const shared = before === `/plant/${plant.id}` ? plant.id : undefined;
  if (words || !plant.tag_code || !plant.public_name) return show(wordsPage({ plant }), { shared, focus: false });
  const here = route;
  const drawn = await qr(tagUrl(plant.tag_code));
  if (route === here) show(myTagPage({ plant, qr: drawn, address: tagUrl(plant.tag_code).replace(/^https?:\/\//, '') }), { shared });
}

let watching = null; // looks every few seconds whether the card on screen has been used
async function showGive(plant, more, before) {
  const shared = before === `/plant/${plant.id}` ? plant.id : undefined;
  const card = cards.get(plant.id);
  const here = route;
  if (more || (!card && !plant.sold_at)) return show(wordsPage({ plant, giving: true }), { shared, focus: false });
  try {
    if (!card) {
      const known = await store.newestCard(plant.id);
      if (route === here) show(cardOutPage({ plant, ends: known && new Date(known.expires_at), today }), { shared });
    } else {
      const drawn = await qr(cardUrl(card.token));
      if (route === here) show(givePage({ plant, qr: drawn, ends: new Date(card.expires_at), today }), { shared });
    }
  } catch (ex) {
    return say(ex.message);
  }
  if (route !== here) return;
  clearInterval(watching);
  watching = setInterval(async () => {
    if (document.visibilityState !== 'visible') return;
    const now = await store.newestCard(plant.id).catch(() => null);
    if (!now?.used_at || route !== here) return;
    clearInterval(watching);
    cards.delete(plant.id);
    await load();
    if (route === here) show(messagePage('It has a new home', `${plant.public_name} is on somebody else’s week now, and the days you checked it went along.`));
  }, 3000);
}

function showQuiet(key) {
  show(messagePage('Stop the reminders?', 'Tend won’t email you on days a plant needs checking. You can turn them back on in Settings.', `<button type="button" class="act main press" data-quiet="${esc(key)}">Stop the emails</button>`));
}

// Printing waits for the pictures, or the paper comes out without the plant.
async function print(kind, plant) {
  const card = cards.get(plant.id);
  paper.innerHTML =
    kind === 'tag'
      ? tagPaper(plant, await qr(tagUrl(plant.tag_code)), tagUrl(plant.tag_code).replace(/^https?:\/\//, ''))
      : cardPaper(plant, await qr(cardUrl(card.token)), new Date(card.expires_at), today);
  await Promise.all([...paper.querySelectorAll('img')].map((im) => im.decode().catch(() => {})));
  window.print();
}

// The way you signed in last time is the one you're offered first.
const WAY = 'tend-way';
// Never signed in here? Then you're most likely new, so you're shown around before you're asked for anything.
let door = { step: 'ask', way: 'code', first: true };
try {
  const known = localStorage.getItem(WAY);
  door.way = known === 'password' ? 'password' : 'code';
  door.first = !known;
} catch {}
let doorTimer = null;
function showSignIn(changes = {}, again = false) {
  door = { ...door, error: '', ...changes };
  const wait = (door.sentAt ?? 0) + AGAIN_AFTER - Date.now();
  show(signInPage({ ...door, again: wait <= 0 }), { again });
  clearTimeout(doorTimer);
  if (door.step === 'code' && wait > 0) doorTimer = setTimeout(() => page.querySelector('[data-code="again"]')?.removeAttribute('disabled'), wait);
}
async function askCode(email) {
  try {
    const { digits } = await sendCode(email);
    showSignIn({ step: 'code', email, digits, sentAt: Date.now() });
  } catch (ex) {
    if (ex.code === 'soon') return showSignIn({ step: 'code', email, sentAt: door.sentAt ?? Date.now() });
    // Until emails are set up, a password is the only way in.
    if (ex.code === 'noemail') return showSignIn({ step: 'ask', way: 'password', email, error: `${ex.message} Sign in with your password.` }, true);
    showSignIn({ email, error: ex.message }, true);
  }
}

// A printed tag says /t/…, so a server can see which page is wanted. In here everything lives after the #.
const path = location.pathname.match(/^\/(t\/\w+|privacy)\/?$/)?.[1];
if (path) history.replaceState(history.state, '', `/#/${path}`);

history.scrollRestoration = 'manual';
if (!history.state) history.replaceState({ depth }, '');
addEventListener('hashchange', () => {
  if (!history.state) history.replaceState({ depth: depth + 1, from: route }, '');
  depth = history.state.depth;
  clearTimeout(going);
  going = null;
  go();
});

/* ---------- Messages ---------- */

let toastTimer = null;
function say(message) {
  clearTimeout(toastTimer);
  toast.innerHTML = `<span>${esc(message)}</span><button type="button" data-dismiss>OK</button>`;
  toast.hidden = false;
  toastTimer = setTimeout(hush, 12000);
}
function hush() {
  clearTimeout(toastTimer);
  toast.hidden = true;
  toast.innerHTML = '';
}

/* ---------- The add and edit form ---------- */

// Long names wrap instead of scrolling out of sight.
function grow() {
  for (const t of page.querySelectorAll('textarea')) {
    t.style.height = 'auto';
    t.style.height = `${t.scrollHeight}px`;
  }
}

// Brings the chosen kind to the middle of its row, without moving the page.
function middle(b, behavior = calm() ? 'auto' : 'smooth') {
  b?.parentElement.scrollTo({ left: b.offsetLeft - (b.parentElement.clientWidth - b.offsetWidth) / 2, behavior });
}

function look(form) {
  const kind = lookOf({ species: form.species.value, name: form.name.value });
  if (form.dataset.kind === kind) return;
  form.dataset.kind = kind;
  const spot = form.querySelector('[data-preview]');
  spot.innerHTML = preview(kind);
  spot.classList.remove('turn');
  spot.getBoundingClientRect();
  spot.classList.add('turn');
  for (const b of form.querySelectorAll('[data-kind]')) {
    const on = b.dataset.kind === kind;
    b.setAttribute('aria-pressed', on);
    if (on) middle(b);
  }
}

// Says what's wrong beside the field it's about, and takes you there.
function wrong(form, field, message) {
  const p = form.querySelector(`.wrong[data-about="${field}"]`) ?? form.querySelector('.wrong');
  p.textContent = message;
  p.hidden = false;
  if (field) form.elements[field].focus({ preventScroll: true });
  p.scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' });
}

function days(form, n) {
  const input = form.check_interval_days;
  if (n !== undefined) input.value = Math.max(1, Math.min(365, n));
  const now = input.value;
  input.dataset.size = now.length;
  form.querySelector('.unit').textContent = Number(now) === 1 ? 'day' : 'days';
}

// A press on + or - counts once, when it's let go. Holding it runs on, faster and faster.
let holding = null;
let held = false;
const step = (b) => days(b.closest('form'), (Number(b.closest('form').check_interval_days.value) || 0) + Number(b.dataset.step));
const run = (b, ms) => {
  held = true;
  step(b);
  holding = setTimeout(run, ms, b, Math.max(45, ms * 0.85));
};
document.addEventListener('pointerdown', (e) => {
  held = false;
  const b = e.target.closest('[data-step]');
  if (b) holding = setTimeout(run, 420, b, 170);
});
for (const t of ['pointerup', 'pointercancel', 'blur']) addEventListener(t, () => clearTimeout(holding));

page.addEventListener('input', (e) => {
  const t = e.target;
  if (t.name === 'code') return typeCode(t);
  if (t.name === 'public_name') {
    t.value = t.value.replace(/\n/g, ' ');
    return grow();
  }
  const form = e.target.closest('[data-form]');
  if (!form) return;
  if (e.target.name === 'name') e.target.value = e.target.value.replace(/\n/g, ' ');
  if (e.target.matches('textarea')) grow();
  if (e.target.name === 'name' || e.target.name === 'species') look(form);
  if (e.target.name === 'check_interval_days') days(form);
  for (const p of form.querySelectorAll('.wrong')) p.hidden = true;
});
// Shown in two halves, like in the email. The last number sends it.
function typeCode(input) {
  const digits = Number(input.dataset.digits);
  const code = input.value.replace(/\D/g, '').slice(0, digits);
  const half = Math.ceil(digits / 2);
  input.value = code.length > half ? `${code.slice(0, half)} ${code.slice(half)}` : code;
  for (const p of input.form.querySelectorAll('.wrong')) p.hidden = true;
  if (code.length === digits && !input.form.querySelector('[type="submit"]').disabled) input.form.requestSubmit();
}
page.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.matches('textarea[name="name"], textarea[name="public_name"]')) {
    e.preventDefault();
    e.target.blur();
  }
});

/* ---------- Presses ---------- */

document.addEventListener('click', async (e) => {
  const on = (sel) => e.target.closest(sel);
  let b;
  if (on('a[href="#/"]') && route === '/') return week.home();
  if (on('[data-back]') && depth > 0) {
    e.preventDefault();
    return back();
  }
  if (on('[data-look-again]')) return go();
  if (on('[data-take]')) return arrival.take();
  if ((b = on('[data-code]'))) {
    const again = b.dataset.code === 'again';
    b.disabled = true;
    if (route.startsWith('/c/')) return again ? arrival.ask(arrival.email) : arrival.go('email');
    return again ? askCode(door.email) : showSignIn({ step: 'ask' });
  }
  if (on('[data-door]')) {
    showSignIn({ first: false }, true);
    return page.querySelector('[name="email"]').focus();
  }
  if ((b = on('[data-way]'))) {
    showSignIn({ way: b.dataset.way, email: page.querySelector('[name="email"]').value }, true);
    return page.querySelector('[name="email"]').focus();
  }
  if ((b = on('[data-print]'))) return print(b.dataset.print, data.plants.find((p) => p.id === b.closest('[data-plant]').dataset.plant));
  if ((b = on('[data-keep]'))) {
    const id = b.dataset.keep;
    b.disabled = true;
    try {
      await store.keepPlant(id);
    } catch (ex) {
      b.disabled = false;
      return say(ex.message);
    }
    cards.delete(id);
    put({ ...data.plants.find((p) => p.id === id), sold_at: null });
    return back(`#/plant/${id}`);
  }
  if ((b = on('[data-reminders]'))) {
    const reminders = b.dataset.reminders === 'on';
    b.disabled = true;
    try {
      await store.saveMe({ reminders });
    } catch (ex) {
      b.disabled = false;
      return say(ex.message);
    }
    return showSettings(true);
  }
  if ((b = on('[data-quiet]'))) {
    b.disabled = true;
    try {
      const done = await api.stopReminders(b.dataset.quiet);
      return show(done ? messagePage('No more emails', 'You can turn them back on in Settings.', '<a class="act main press" href="#/">Open Tend</a>') : messagePage('That link is old', 'You can stop the reminders in Settings.', '<a class="act main press" href="#/settings">Open Settings</a>'));
    } catch (ex) {
      b.disabled = false;
      return say(ex.message);
    }
  }
  if (on('[data-save-copy]')) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([toCsv(data)], { type: 'text/csv' }));
    a.download = 'My plants from Tend.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    return;
  }
  if ((b = on('[data-erase]'))) {
    if (!b.dataset.sure) {
      b.dataset.sure = '1';
      b.textContent = 'Press again to delete it all. There’s no undo';
      b.disabled = true; // the second half of a double press isn't a yes
      setTimeout(() => (b.disabled = false), 700);
      return;
    }
    b.disabled = true;
    b.textContent = 'Deleting';
    try {
      await leave();
    } catch (ex) {
      b.disabled = false;
      b.textContent = 'Delete everything';
      delete b.dataset.sure;
      return say(ex.message);
    }
    show(messagePage('It’s all gone', 'Your plants, your checks and your address are deleted. Thanks for looking after them here.', ' '));
    return;
  }
  if (on('[data-undo]')) return week.undo();
  if (on('[data-dismiss]')) return hush();
  if ((b = on('[data-goday]'))) {
    const day = Number(b.dataset.goday);
    week.goDay(day);
    location.hash = '#/';
    return;
  }
  if ((b = on('[data-month]'))) {
    month = new Date(month.getFullYear(), month.getMonth() + Number(b.dataset.month), 1);
    showMonth(true);
    page.querySelector(`[data-month="${b.dataset.month}"]`)?.focus();
    return;
  }
  if ((b = on('[data-step]'))) {
    if (!held) step(b);
    held = false;
    return;
  }
  if ((b = on('button[data-kind]'))) {
    const form = b.closest('form');
    form.species.value = b.dataset.kind === 'leafy' ? '' : KINDS.find((k) => k.id === b.dataset.kind).name;
    look(form);
    return;
  }
  if ((b = on('[data-room]'))) {
    b.closest('form').room.value = b.dataset.room;
    return;
  }
  if ((b = on('[data-archive]'))) {
    const away = b.dataset.to === 'true';
    b.disabled = true;
    try {
      put(await store.setArchived(b.dataset.archive, away));
    } catch (ex) {
      b.disabled = false;
      return say(ex.message);
    }
    if (away) location.hash = '#/plants';
    else showPlant(b.dataset.archive, false, true);
    return;
  }
  if ((b = on('[data-apply-interval]'))) {
    const id = b.closest('[data-plant]').dataset.plant;
    b.disabled = true;
    try {
      put(await store.updatePlant(id, { check_interval_days: Number(b.dataset.applyInterval) }));
    } catch (ex) {
      b.disabled = false;
      return say(ex.message);
    }
    showPlant(id, false, true);
    window.scrollTo({ top: 0, behavior: calm() ? 'auto' : 'smooth' }); // the number that changed is up there
    return;
  }
  if ((b = on('[data-rotate]'))) {
    if (b.dataset.has && !b.dataset.sure) {
      b.dataset.sure = '1';
      b.textContent = 'Press again: the old link will stop working';
      return;
    }
    b.disabled = true;
    try {
      freshLink = await store.rotateCalendarLink();
    } catch (ex) {
      b.disabled = false;
      return say(ex.message);
    }
    return showSettings(true);
  }
  if ((b = on('[data-copy]'))) {
    try {
      await navigator.clipboard.writeText(b.dataset.copy);
      b.textContent = 'Copied';
    } catch {
      page.querySelector('[data-select-all]')?.select();
      b.textContent = 'Now press copy on your keyboard';
    }
    return;
  }
  if (on('[data-select-all]')) return e.target.select();
  if ((b = on('[data-signout]'))) {
    b.disabled = true;
    door = { step: 'ask', way: door.way };
    try {
      await (b.dataset.signout === 'all' ? signOutEverywhere() : signOut());
    } catch (ex) {
      b.disabled = false;
      say(ex.message);
    }
  }
});

document.addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const button = form.querySelector('[type="submit"]');
  const input = Object.fromEntries(new FormData(form));
  if (form.matches('[data-arrive]')) {
    if (button.disabled) return;
    button.disabled = true;
    return form.dataset.arrive === 'email' ? arrival.ask(input.email) : arrival.enter(input.code.replace(/\D/g, ''));
  }
  if (form.matches('[data-join]')) {
    if (button.disabled) return;
    const email = input.email.trim();
    if (!email) return wrong(form, 'email', 'Type your email address first.');
    button.disabled = true;
    try {
      await api.tellMe(email);
      if (route === '/join') show(joinPage({ done: email }));
    } catch (ex) {
      button.disabled = false;
      wrong(form, 'email', ex.message);
    }
    return;
  }
  if (form.matches('[data-signin]')) {
    if (button.disabled) return;
    button.disabled = true;
    const way = form.dataset.signin;
    if (way === 'code') return input.email.trim() ? askCode(input.email.trim()) : showSignIn({ error: 'Type your email address first.' }, true);
    try {
      if (way === 'enter') await enterCode(door.email, input.code.replace(/\D/g, ''));
      else await signIn(input);
      try {
        localStorage.setItem(WAY, way === 'enter' ? 'code' : 'password');
      } catch {}
      door.step = 'ask'; // onAuthChange takes over
    } catch (ex) {
      showSignIn({ ...(way === 'enter' ? {} : { email: input.email }), error: ex.message }, true);
      page.querySelector(way === 'enter' ? '[name="code"]' : '[name="password"]')?.focus();
    }
    return;
  }
  if (form.matches('[data-words]')) {
    if (button.disabled) return;
    const id = form.dataset.words;
    const giving = Boolean(form.dataset.giving);
    const words = { public_name: input.public_name.trim(), grower: input.grower.trim() || null };
    if (!words.public_name) return wrong(form, 'public_name', 'Give it a name first.');
    button.disabled = true;
    try {
      const now = () => data.plants.find((p) => p.id === id);
      put({ ...now(), ...(await store.setWords(id, { ...words, species: kindOf(now()) })) });
      if (giving) {
        cards.set(id, await store.givePlant(id, words));
        put({ ...now(), sold_at: new Date().toISOString() });
      } else put({ ...now(), tag_code: await store.makeTag(id) });
      faces.clear();
      instead(`#/plant/${id}/${giving ? 'give' : 'tag'}`);
    } catch (ex) {
      button.disabled = false;
      wrong(form, '', ex.message);
    }
    return;
  }
  if (!form.matches('[data-form]') || button.disabled) return;
  const n = Number(input.check_interval_days);
  if (!input.name.trim()) return wrong(form, 'name', 'Give it a name first.');
  if (!Number.isInteger(n) || n < 1 || n > 365) return wrong(form, 'check_interval_days', 'Pick a whole number, from 1 to 365.');
  button.disabled = true;
  try {
    const id = form.dataset.form;
    const plant = id ? await store.updatePlant(id, input) : await store.createPlant(input);
    put(plant);
    if (id) return back(`#/plant/${id}`);
    week.goDay(0);
    week.sel = plant.id;
    week.paint();
    instead('#/');
  } catch (ex) {
    button.disabled = false;
    wrong(form, '', ex.message);
  }
});

/* ---------- Staying right ---------- */

const busy = () => week.mode !== 'idle' || page.querySelector('form') || page.contains(document.activeElement?.closest?.('input, textarea'));

// Fresh data when you come back to it, and a new day at midnight on a screen left open.
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible' || !session) return;
  // A check left open overnight would answer for yesterday.
  if (week.mode === 'ask' && daysBetween(today, new Date())) back('#/');
  else if (busy()) return;
  await load();
  if (data && !busy() && route !== '/' && route !== '/settings') go();
});
const midnight = () => {
  const n = new Date();
  setTimeout(async () => {
    if (session && !busy()) await load();
    midnight();
  }, new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1, 0, 0, 2) - n);
};
midnight();

async function begin(next) {
  const id = next?.user.id ?? null;
  session = next;
  if (id === who) return; // a refreshed token, or the same news twice
  who = id;
  tzSynced = false;
  data = null;
  freshLink = null;
  me = null;
  cards.clear();
  week.reset();
  hush();
  // A tag, a card or the privacy page stays where it is; it only learns whose plants are whose.
  if (isOpen(route ?? hashRoute())) {
    if (route === null) go();
    else dress();
    if (!session) return;
    await load();
    if (who === id && route.startsWith('/c/')) return arrival.signedIn();
    // A tag reads differently on your own plant, and you may have moved on while your plants loaded.
    if (data && (route.startsWith('/t/') || !isOpen(route))) go();
    return;
  }
  if (route === '/leave' && !session) return dress(); // the last screen after leaving
  if (!session) {
    if (location.hash && location.hash !== '#/') history.replaceState({ depth }, '', '#/');
    return go();
  }
  page.innerHTML = '';
  route = '/';
  dress();
  await load();
  if (data) go();
}

onAuthChange((s) => void begin(s));
dress();
if (isOpen(hashRoute())) go(); // these don't have to wait to know who you are
getSession().then(begin);

// iOS only shows a press (:active) on pages that listen for touches.
document.addEventListener('touchstart', () => {}, { passive: true });
