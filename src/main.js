import './styles/fonts.css';
import './styles/tokens.css';
import './styles/app.css';
import * as store from './storage.js';
import { AUTH_METHOD, getSession, onAuthChange, signIn, signOut } from './auth.js';
import { plantStatus, sortByUrgency, suggestInterval, checksFor, daysBetween } from './status.js';

const app = document.getElementById('app');
const toastEl = document.getElementById('toast');
const UNDO_MS = 10000;

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const fmtDate = (d) => d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const fmtDateTime = (d) =>
  d.toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const isArchived = (p) => Boolean(p.archived_at);

function wateredText(s) {
  if (s.daysSinceWatered === null) return 'Not yet';
  if (s.daysSinceWatered === 0) return 'Today';
  if (s.daysSinceWatered === 1) return 'Yesterday';
  return `${s.daysSinceWatered} days ago`;
}

function nextText(s) {
  if (s.nextCheck === null) return 'Now · never checked';
  if (s.daysOverdue > 0) return `${fmtDate(s.nextCheck)} · ${plural(s.daysOverdue, 'day')} overdue`;
  if (s.daysUntilDue === 0) return 'Today';
  if (s.daysUntilDue === 1) return 'Tomorrow';
  return fmtDate(s.nextCheck);
}

// "Previous home" checks for one plant (claimed plants only; see previous_checks_mine()).
const previousFor = (data, plantId) =>
  (data.previous ?? []).filter((c) => c.plant_id === plantId).sort((a, b) => new Date(b.checked_at) - new Date(a.checked_at));
const statusOf = (data, plant) => plantStatus(plant, data.checks, new Date(), previousFor(data, plant.id));

const STATUS_LABEL = { due: 'Due', soon: 'Soon', fine: 'Fine' };
const badge = (status) => `<span class="badge ${status}">${STATUS_LABEL[status]}</span>`;
const metaLine = (p) => [p.room, p.species].filter(Boolean).map(esc).join(' · ');

/* ---------- Views ---------- */

function header(right = '') {
  return `<header class="top">
    <a class="brand" href="#/"><span class="drop" aria-hidden="true"></span>Tend</a>
    <div class="top-actions">${right}</div>
  </header>`;
}

function listView(data) {
  const { plants } = data;
  const active = plants.filter((p) => !isArchived(p));
  const archivedCount = plants.length - active.length;
  const items = sortByUrgency(active.map((plant) => ({ plant, status: statusOf(data, plant) })));
  const due = items.filter((i) => i.status.status === 'due').length;

  const summary = !items.length
    ? ''
    : due
      ? `<p class="summary"><b>${plural(due, 'plant')}</b> to check.</p>`
      : `<p class="summary">Nothing to check today.</p>`;

  const body = items.length
    ? `<ul class="plants">${items.map(card).join('')}</ul>`
    : `<section class="empty">
        <h2>No plants yet</h2>
        <p>Add each plant with how often you want to check its soil. Tend puts whatever is due first, and learns each plant's rhythm from what you log.</p>
        <a class="btn dark" href="#/new">Add your first plant</a>
      </section>`;

  return `${header(`<a class="btn dark small" href="#/new">Add plant</a>`)}
    <main class="wrap">
      <h1 class="display">Plants</h1>
      ${summary}
      ${body}
      <p class="foot-links">
        ${archivedCount ? `<a href="#/archived">${plural(archivedCount, 'archived plant')}</a>` : ''}
        <a href="#/settings">Settings</a>
        <button type="button" class="linkish" data-signout>Sign out</button>
      </p>
    </main>`;
}

function card({ plant, status: s }) {
  return `<li class="plant ${s.status}">
    <a class="plant-link" href="#/plant/${plant.id}">
      <div class="plant-head">
        <h2>${esc(plant.name)}</h2>
        ${badge(s.status)}
      </div>
      ${metaLine(plant) ? `<p class="meta">${metaLine(plant)}</p>` : ''}
      <dl class="facts">
        <div><dt>Watered</dt><dd>${wateredText(s)}</dd></div>
        <div><dt>Check</dt><dd>${nextText(s)}</dd></div>
      </dl>
      <span class="go">Check soil <span aria-hidden="true">→</span></span>
    </a>
  </li>`;
}

function plantView(data, plantId) {
  const { plants, checks } = data;
  const plant = plants.find((p) => p.id === plantId);
  if (!plant) return notFound();
  const archived = isArchived(plant);
  const s = statusOf(data, plant);
  const mine = checksFor(plant.id, checks);
  const previous = previousFor(data, plant.id);
  const suggestion = suggestInterval(plant, checks);

  // Previous-home checks are always older than this owner's, so they sit at the end.
  const previousRows = previous
    .map((c) => `<li class="${c.result === 'watered' ? 'watered' : 'skipped'} previous">
        <span class="tag">${c.result === 'watered' ? 'Watered' : 'Skipped'} · previous home</span>
        <time datetime="${esc(c.checked_at)}">${fmtDateTime(new Date(c.checked_at))}</time>
      </li>`)
    .join('');

  const history = mine.length || previous.length
    ? `<ol class="timeline">${mine
        .map((c, i) => {
          const t = new Date(c.checked_at);
          let detail = 'Soil still moist';
          if (c.result === 'watered') {
            const prev = mine.slice(i + 1).find((x) => x.result === 'watered');
            const gap = prev ? daysBetween(new Date(prev.checked_at), t) : null;
            detail = gap === null ? 'First logged watering' : gap === 0 ? 'Same day as previous watering' : `${plural(gap, 'day')} since previous watering`;
          }
          return `<li class="${c.result}">
            <span class="tag">${c.result === 'watered' ? 'Watered' : 'Skipped'}</span>
            <time datetime="${esc(c.checked_at)}">${fmtDateTime(t)}</time>
            <span class="sub">${detail}</span>
            ${c.note ? `<span class="note">${esc(c.note)}</span>` : ''}
          </li>`;
        })
        .join('')}${previousRows}</ol>${previous.length ? `<p class="muted small-print">Checks from its previous home move the next check date. The suggestion learns only from yours.</p>` : ''}`
    : `<p class="muted">No checks logged yet.</p>`;

  const suggest = suggestion
    ? `<section class="suggest" aria-labelledby="suggest-h">
        <h3 id="suggest-h">Suggested check interval: ${plural(suggestion.suggested, 'day')}</h3>
        <p>Gaps between your last ${suggestion.waterings} waterings: <b class="num">${suggestion.gaps.join(', ')}</b> days → median <b class="num">${suggestion.median}</b>${suggestion.median !== suggestion.suggested ? ` → <b class="num">${suggestion.suggested}</b>` : ''}. Currently every ${plural(plant.check_interval_days, 'day')}.</p>
        <button class="btn light small" type="button" data-apply-interval="${suggestion.suggested}">Accept ${plural(suggestion.suggested, 'day')}</button>
      </section>`
    : '';

  const checkPanel = archived
    ? ''
    : `<section class="check" aria-labelledby="check-h">
        <h2 id="check-h" class="label">How's the soil?</h2>
        <label class="check-note">Note <span class="opt">optional</span><input name="note" maxlength="200" autocomplete="off" /></label>
        <div class="check-buttons">
          <button class="result" type="button" data-check="watered">Dry, watered</button>
          <button class="result" type="button" data-check="skipped">Moist, skipped</button>
        </div>
      </section>`;

  return `${header(`<a class="btn ghost small" href="#/">All plants</a>`)}
    <main class="wrap narrow" data-plant="${plant.id}" data-name="${esc(plant.name)}">
      <div class="detail-head">
        <h1 class="display">${esc(plant.name)}</h1>
        ${archived ? '<span class="badge archived">Archived</span>' : badge(s.status)}
      </div>
      ${metaLine(plant) ? `<p class="meta">${metaLine(plant)}</p>` : ''}
      ${checkPanel}
      <dl class="facts big">
        <div><dt>Every</dt><dd>${plural(plant.check_interval_days, 'day')}</dd></div>
        <div><dt>Watered</dt><dd>${wateredText(s)}</dd></div>
        <div><dt>Check</dt><dd>${nextText(s)}</dd></div>
      </dl>
      ${plant.notes ? `<section class="notes"><h3 class="label">Notes</h3><p>${esc(plant.notes)}</p></section>` : ''}
      ${archived ? '' : suggest}
      <section class="history">
        <h3 class="label">History · ${plural(mine.length, 'check')}${previous.length ? ` + ${previous.length} from previous home` : ''}</h3>
        ${history}
      </section>
      <div class="row-actions">
        <a class="btn ghost small" href="#/plant/${plant.id}/edit">Edit</a>
        <button class="btn ghost small" type="button" data-archive="${plant.id}" data-to="${!archived}">${archived ? 'Restore' : 'Archive'}</button>
      </div>
      <p class="muted small-print">Added ${fmtDate(new Date(plant.created_at))}.${archived ? '' : ' Archiving hides a plant from the list and keeps its history.'}</p>
    </main>`;
}

function formView({ plants }, plantId) {
  const plant = plantId ? plants.find((p) => p.id === plantId) : null;
  if (plantId && !plant) return notFound();
  const v = plant ?? { name: '', species: '', room: '', check_interval_days: '', notes: '' };
  const back = plant ? `#/plant/${plant.id}` : '#/';
  return `${header(`<a class="btn ghost small" href="${back}">Cancel</a>`)}
    <main class="wrap narrow">
      <h1 class="display">${plant ? 'Edit plant' : 'Add plant'}</h1>
      <form class="form" data-form="${plant ? plant.id : ''}" novalidate>
        <label>Name<input name="name" required maxlength="60" autocomplete="off" value="${esc(v.name)}" /></label>
        <label>Species <span class="opt">optional</span><input name="species" maxlength="80" autocomplete="off" value="${esc(v.species)}" /></label>
        <label>Room<input name="room" maxlength="40" autocomplete="off" value="${esc(v.room)}" list="rooms" /></label>
        <datalist id="rooms">${[...new Set(plants.map((p) => p.room).filter(Boolean))].map((r) => `<option value="${esc(r)}">`).join('')}</datalist>
        <label>Check every (days)<input name="check_interval_days" required type="number" inputmode="numeric" min="1" max="365" step="1" value="${esc(v.check_interval_days)}" /></label>
        <label>Notes <span class="opt">optional</span><textarea name="notes" rows="3" maxlength="500">${esc(v.notes)}</textarea></label>
        <p class="form-error" role="alert" hidden></p>
        <button class="btn dark" type="submit">${plant ? 'Save changes' : 'Add plant'}</button>
      </form>
    </main>`;
}

function archivedView({ plants }) {
  const archived = plants.filter(isArchived).sort((a, b) => a.name.localeCompare(b.name));
  return `${header(`<a class="btn ghost small" href="#/">All plants</a>`)}
    <main class="wrap narrow">
      <h1 class="display">Archived</h1>
      ${
        archived.length
          ? `<ul class="simple-list">${archived
              .map((p) => `<li><a href="#/plant/${p.id}">${esc(p.name)}</a>${metaLine(p) ? `<span class="meta">${metaLine(p)}</span>` : ''}</li>`)
              .join('')}</ul>`
          : '<p class="muted">Nothing archived.</p>'
      }
    </main>`;
}

const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const feedUrl = (token) => `${location.origin}/calendar/${token}.ics`;

function settingsView(link, fresh) {
  const status = link
    ? `<p>Your private link was made ${fmtDate(new Date(link.created_at))}. It's only shown once, when it's made. If you've lost it, make a new one; the old one stops working.</p>`
    : `<p>No calendar link yet.</p>`;
  const shown = fresh
    ? `<div class="feed-link">
        <p class="label">Your new link · copy it now</p>
        <input readonly value="${esc(feedUrl(fresh))}" aria-label="Calendar link" data-select-all />
        <button class="btn dark small" type="button" data-copy="${esc(feedUrl(fresh))}">Copy link</button>
        <p class="muted small-print">Anyone with this link can see your plant names and check dates, so keep it private.</p>
      </div>`
    : '';
  return `${header(`<a class="btn ghost small" href="#/">All plants</a>`)}
    <main class="wrap narrow">
      <h1 class="display">Settings</h1>
      <section class="settings-block">
        <h2>Calendar</h2>
        <p>Subscribe to a private feed and each plant shows up as an all-day "Check: name" event on its next check date. Overdue plants show on today.</p>
        ${status}
        ${shown}
        <button class="btn ${fresh ? 'ghost' : 'dark'} small" type="button" data-rotate data-has="${link ? 'yes' : ''}">${link ? 'Make a new link' : 'Make my calendar link'}</button>
      </section>
      <section class="settings-block">
        <h2>Time zone</h2>
        <p>Dates use <b>${esc(browserTimeZone())}</b>, from this device.</p>
      </section>
    </main>`;
}

function signInView(state = {}) {
  const magic = AUTH_METHOD === 'magic-link';
  if (state.sent) {
    return `${header()}
      <main class="wrap narrow"><h1 class="display">Check your email</h1>
      <p class="summary">A sign-in link is on its way to <b>${esc(state.email)}</b>.</p></main>`;
  }
  return `${header()}
    <main class="wrap narrow">
      <h1 class="display">Sign in</h1>
      <p class="summary">Tend is private. Sign in to see and log your plants.</p>
      <form class="form" data-signin novalidate>
        <label>Email<input name="email" type="email" required autocomplete="username" inputmode="email" value="${esc(state.email ?? '')}" /></label>
        ${magic ? '' : '<label>Password<input name="password" type="password" required autocomplete="current-password" /></label>'}
        <p class="form-error" role="alert" ${state.error ? '' : 'hidden'}>${esc(state.error ?? '')}</p>
        <button class="btn dark" type="submit">${magic ? 'Email me a link' : 'Sign in'}</button>
      </form>
    </main>`;
}

function errorView(message) {
  return `${header()}
    <main class="wrap narrow"><h1 class="display">Hmm</h1>
    <p class="summary">${esc(message)}</p>
    <button class="btn dark" type="button" data-retry>Try again</button></main>`;
}

function notFound() {
  return `${header(`<a class="btn ghost small" href="#/">All plants</a>`)}
    <main class="wrap narrow"><h1 class="display">Not found</h1><p class="muted">That plant doesn't exist.</p></main>`;
}

/* ---------- Router ---------- */

let session = null;
let freshToken = null; // a just-made calendar token, shown once on the next settings render
let tzSynced = false;

async function render() {
  if (!session) {
    app.innerHTML = signInView();
    return;
  }
  let data;
  try {
    if (!tzSynced) {
      await store.syncTimezone(browserTimeZone());
      tzSynced = true;
    }
    data = await store.getAll();
  } catch (ex) {
    app.innerHTML = errorView(ex.message);
    return;
  }
  const hash = location.hash.replace(/^#/, '') || '/';
  let m;
  let html;
  if (hash === '/') html = listView(data);
  else if (hash === '/new') html = formView(data, null);
  else if (hash === '/archived') html = archivedView(data);
  else if (hash === '/settings') {
    try {
      html = settingsView(await store.getCalendarLink(), freshToken);
    } catch (ex) {
      html = errorView(ex.message);
    }
    freshToken = null;
  }
  else if ((m = hash.match(/^\/plant\/([\w-]+)\/edit$/))) html = formView(data, m[1]);
  else if ((m = hash.match(/^\/plant\/([\w-]+)$/))) html = plantView(data, m[1]);
  else html = notFound();
  app.innerHTML = html;
}

window.addEventListener('hashchange', () => {
  render().then(() => {
    window.scrollTo(0, 0);
    if (location.hash === '#/new') app.querySelector('input[name="name"]')?.focus();
  });
});

/* ---------- Undo toast ---------- */

let toastTimer = null;
let pendingUndo = null;

function showUndo(html, checkId) {
  clearTimeout(toastTimer);
  pendingUndo = checkId;
  toastEl.innerHTML = `<span>${html}</span>
    <button type="button" data-undo>Undo</button>
    <i class="timer" style="animation-duration:${UNDO_MS}ms"></i>`;
  toastEl.hidden = false;
  toastTimer = setTimeout(hideToast, UNDO_MS);
}

function hideToast() {
  clearTimeout(toastTimer);
  pendingUndo = null;
  toastEl.hidden = true;
  toastEl.innerHTML = '';
}

/* ---------- Actions ---------- */

document.addEventListener('click', async (e) => {
  if (e.target.closest('[data-signout]')) {
    hideToast();
    await signOut();
    return;
  }
  if (e.target.closest('[data-retry]')) {
    await render();
    return;
  }
  const rotate = e.target.closest('[data-rotate]');
  if (rotate) {
    if (rotate.dataset.has && !rotate.dataset.confirm) {
      rotate.dataset.confirm = '1';
      rotate.textContent = 'Tap again: the old link will stop working';
      return;
    }
    rotate.disabled = true;
    try {
      freshToken = await store.rotateCalendarLink();
    } catch (ex) {
      showError(ex.message);
      rotate.disabled = false;
      return;
    }
    await render();
    return;
  }
  const copy = e.target.closest('[data-copy]');
  if (copy) {
    try {
      await navigator.clipboard.writeText(copy.dataset.copy);
      copy.textContent = 'Copied';
    } catch {
      app.querySelector('[data-select-all]')?.select();
      copy.textContent = 'Press copy on your keyboard';
    }
    return;
  }
  if (e.target.closest('[data-select-all]')) {
    e.target.select();
    return;
  }
  if (e.target.closest('[data-dismiss]')) {
    hideToast();
    return;
  }
  const result = e.target.closest('[data-check]');
  if (result) {
    const main = result.closest('[data-plant]');
    app.querySelectorAll('[data-check]').forEach((b) => (b.disabled = true));
    const note = main.querySelector('input[name="note"]')?.value ?? '';
    let check;
    try {
      check = await store.logCheck(main.dataset.plant, result.dataset.check, note);
    } catch (ex) {
      app.querySelectorAll('[data-check]').forEach((b) => (b.disabled = false));
      showError(ex.message);
      return;
    }
    const name = esc(main.dataset.name);
    // Back to the list, ready for the next plant.
    location.hash = '#/';
    showUndo(check.result === 'watered' ? `Watered <b>${name}</b>` : `Skipped <b>${name}</b> · still moist`, check.id);
    return;
  }
  if (e.target.closest('[data-undo]')) {
    const id = pendingUndo;
    hideToast();
    if (id) {
      try {
        await store.deleteCheck(id);
      } catch (ex) {
        showError(`Couldn’t undo: ${ex.message}`);
      }
      await render();
    }
    return;
  }
  const archive = e.target.closest('[data-archive]');
  if (archive) {
    const toArchived = archive.dataset.to === 'true';
    try {
      await store.setArchived(archive.dataset.archive, toArchived);
    } catch (ex) {
      showError(ex.message);
      return;
    }
    if (toArchived) location.hash = '#/';
    else await render();
    return;
  }
  const apply = e.target.closest('[data-apply-interval]');
  if (apply) {
    const id = location.hash.match(/^#\/plant\/([\w-]+)/)?.[1];
    if (id) {
      try {
        await store.updatePlant(id, { check_interval_days: Number(apply.dataset.applyInterval) });
      } catch (ex) {
        showError(ex.message);
        return;
      }
      await render();
    }
  }
});

document.addEventListener('submit', async (e) => {
  const signin = e.target.closest('[data-signin]');
  if (signin) {
    e.preventDefault();
    const input = Object.fromEntries(new FormData(signin));
    signin.querySelector('button[type="submit"]').disabled = true;
    try {
      const r = await signIn(input);
      if (r.sent) app.innerHTML = signInView({ sent: true, email: input.email });
      // After a password sign-in, onAuthChange re-renders.
    } catch (ex) {
      app.innerHTML = signInView({ email: input.email, error: ex.message });
      app.querySelector(AUTH_METHOD === 'magic-link' ? 'input[name="email"]' : 'input[name="password"]')?.focus();
    }
    return;
  }
  const form = e.target.closest('[data-form]');
  if (!form) return;
  e.preventDefault();
  const err = form.querySelector('.form-error');
  const input = Object.fromEntries(new FormData(form));
  try {
    const plant = form.dataset.form
      ? await store.updatePlant(form.dataset.form, input)
      : await store.createPlant(input);
    location.hash = form.dataset.form ? `#/plant/${plant.id}` : '#/';
  } catch (ex) {
    err.textContent = ex.message;
    err.hidden = false;
  }
});

function showError(message) {
  clearTimeout(toastTimer);
  pendingUndo = null;
  toastEl.innerHTML = `<span>${esc(message)}</span><button type="button" data-dismiss>OK</button>`;
  toastEl.hidden = false;
}

// Re-render when the tab comes back, so dates stay correct on a phone left open overnight.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && session && !app.querySelector('form, input:focus')) render();
});

onAuthChange((event, s) => {
  const was = session?.user.id;
  session = s;
  if (was !== s?.user.id) tzSynced = false;
  // Token refreshes don't need a re-render; signing in or out does.
  if (was !== s?.user.id) {
    if (!s) location.hash = '#/';
    render();
  }
});

app.innerHTML = `${header()}<main class="wrap"><p class="muted">Loading…</p></main>`;
getSession().then((s) => {
  session = s;
  render();
});
