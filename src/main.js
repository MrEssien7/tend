import './styles/fonts.css';
import './styles/tokens.css';
import './styles/app.css';
import './styles/week.css';
import * as store from './storage.js';
import { AUTH_METHOD, getSession, onAuthChange, signIn, signOut } from './auth.js';
import { KINDS, lookOf } from './look.js';
import { daysBetween } from './status.js';
import { Week, calm, itemsOf } from './ui/week.js';
import { archivedPage, formPage, howPage, messagePage, monthPage, plantPage, plantsPage, preview, settingsPage, signInPage } from './ui/pages.js';
import { esc } from './ui/html.js';

/* ---------- The shell: the week stays put, other screens come and go on top of it ---------- */

const app = document.getElementById('app');
const toast = document.getElementById('toast');
app.innerHTML = `
  <a class="brand" href="#/">Tend</a>
  <section id="week" class="week" aria-label="Your week"></section>
  <main id="page"></main>
  <nav id="nav" aria-label="Main">
    <button type="button" class="round press undo" data-undo hidden>Undo</button>
    <div class="tabs"><i aria-hidden="true"></i><a href="#/" data-tab="week">Week</a><a href="#/plants" data-tab="plants">Plants</a></div>
    <a class="round press add" href="#/new" aria-label="Add a plant"><svg width="20" height="20" viewBox="0 0 20 20" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M10 2v16M2 10h16"/></svg></a>
  </nav>`;
const page = document.getElementById('page');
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
const scrolled = new Map();

const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const feedUrl = (token) => `${location.origin}/calendar/${token}.ics`;
const items = () => itemsOf(data, today);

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

/* ---------- Data ---------- */

async function load() {
  const me = who;
  try {
    const got = await store.getAll();
    if (me !== who) return; // somebody else signed in meanwhile
    data = got;
    today = new Date();
    week.setData(data, today);
  } catch (ex) {
    if (me !== who) return;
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
const back = (fallback) => (depth > 0 ? history.back() : instead(fallback));

// Which parts of the frame belong to the screen on show.
function dress() {
  const check = route?.startsWith('/check/') || week.mode === 'ask' || week.mode === 'after';
  const on = !session ? 'out' : /^\/(new|plant\/[\w-]+\/edit)$/.test(route ?? '') ? 'form' : route === '/' || check || route === null ? 'week' : 'page';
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
  if (!session) {
    show(signInPage({ magic: AUTH_METHOD === 'magic-link' }));
    return;
  }
  let m;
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
  if (route === '/how') return show(howPage(), { again });
  if (route === '/new') {
    show(formPage({ plants: data.plants }), { focus: false });
    if (matchMedia('(hover: hover)').matches) page.querySelector('[name="name"]').focus();
    return;
  }
  if ((m = route.match(/^\/plant\/([\w-]+)\/edit$/))) {
    const plant = data.plants.find((p) => p.id === m[1]);
    return plant ? show(formPage({ plants: data.plants, plant })) : missing();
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
    show(settingsPage({ link, fresh: Boolean(freshLink), feedUrl: freshLink && feedUrl(freshLink), timeZone: timeZone(), email: session?.user.email }), { again: more });
  if (!again) draw(null);
  try {
    const link = await store.getCalendarLink();
    if (route !== '/settings') return;
    draw(link, true);
    freshLink = null;
  } catch (ex) {
    say(ex.message);
  }
}

history.scrollRestoration = 'manual';
if (!history.state) history.replaceState({ depth }, '');
addEventListener('hashchange', () => {
  if (!history.state) history.replaceState({ depth: depth + 1, from: route }, '');
  depth = history.state.depth;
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
  const p = form.querySelector(`.wrong[data-about="${field}"]`);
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
  const form = e.target.closest('[data-form]');
  if (!form) return;
  if (e.target.name === 'name') e.target.value = e.target.value.replace(/\n/g, ' ');
  if (e.target.matches('textarea')) grow();
  if (e.target.name === 'name' || e.target.name === 'species') look(form);
  if (e.target.name === 'check_interval_days') days(form);
  for (const p of form.querySelectorAll('.wrong')) p.hidden = true;
});
page.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.matches('textarea[name="name"]')) {
    e.preventDefault();
    e.target.blur();
  }
});

/* ---------- Presses ---------- */

document.addEventListener('click', async (e) => {
  const on = (sel) => e.target.closest(sel);
  let b;
  if (on('a[href="#/"]') && route === '/') return week.home();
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
    await signOut();
  }
});

document.addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const button = form.querySelector('[type="submit"]');
  const input = Object.fromEntries(new FormData(form));
  if (form.matches('[data-signin]')) {
    button.disabled = true;
    try {
      const r = await signIn(input);
      if (r.sent) show(signInPage({ sent: true, email: input.email, magic: true }));
      // After a password sign-in, onAuthChange takes over.
    } catch (ex) {
      show(signInPage({ email: input.email, error: ex.message, magic: AUTH_METHOD === 'magic-link' }), { again: true });
      page.querySelector(AUTH_METHOD === 'magic-link' ? '[name="email"]' : '[name="password"]')?.focus();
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
  week.reset();
  hush();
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

onAuthChange((event, s) => begin(s));
dress();
getSession().then(begin);

// iOS only shows a press (:active) on pages that listen for touches.
document.addEventListener('touchstart', () => {}, { passive: true });
