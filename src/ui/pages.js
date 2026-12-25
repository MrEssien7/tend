// Every screen other than the week, as HTML strings. main.js shows them and handles what you press.
import { daysBetween, plantStatus, suggestInterval } from '../status.js';
import { KINDS, lookOf } from '../look.js';
import { dueText, every, fullDay, historyText, monthDay, monthName, nextLabel, onDay, plural, weekday } from '../words.js';
import { STANDS, cutOpen, figure, lift, standing } from './pictures.js';
import { esc } from './html.js';

const chip = (href, label, extra = '') => `<a class="chip press" href="${href}" ${extra}>${label}</a>`;
const BACK = '<svg width="10" height="17" viewBox="0 0 10 17" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8.500 1.500 1.500 8.500l7 7"/></svg>';
const back = (href, label) => `<a class="chip round press" href="${href}" aria-label="${label}">${BACK}</a>`;

/* ---------- Month ---------- */

const ym = (d) => d.getFullYear() * 12 + d.getMonth();

export function monthPage({ items, checks, today, month, reach }) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const size = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const blanks = first.getDay();
  const weeks = Math.ceil((blanks + size) / 7);
  const watered = new Set(checks.filter((c) => c.result === 'watered').map((c) => new Date(c.checked_at).toDateString()));
  let dots = false;
  const cells = Array.from({ length: weeks * 7 }, (_, i) => {
    const n = i - blanks + 1;
    if (n < 1 || n > size) return '<span class="cell"></span>';
    const d = new Date(month.getFullYear(), month.getMonth(), n);
    const off = daysBetween(today, d);
    const here = off < 0 ? [] : items.filter((it) => it.day === off);
    const dot = off <= 0 && watered.has(d.toDateString());
    dots ||= dot;
    const k = [0.92, 0.66, 0.5][Math.min(here.length, 3) - 1];
    const plants = here
      .slice(0, 3)
      .map((it, j) => `<span class="at" style="left:${{ 1: ['50%'], 2: ['30%', '70%'], 3: ['22%', '50%', '78%'] }[Math.min(here.length, 3)][j]}">${standing(it.kind, STANDS[it.kind].big * 0.145 * k, { shade: false, block: false, size: '-t' })}</span>`)
      .join('');
    const extra = here.length > 3 ? `<em>+${here.length - 3}</em>` : '';
    const label = [fullDay(d), ...here.map((it) => it.plant.name), dot ? 'you watered' : ''].filter(Boolean).map(esc).join(', ');
    const cls = ['cell', off === 0 ? 'today' : '', off < 0 ? 'past' : '', here.length ? 'has' : ''].filter(Boolean).join(' ');
    const inside = `<b>${n}</b>${dot ? '<i class="dot"></i>' : ''}${plants}${extra}`;
    return off >= 0 && off < reach
      ? `<button type="button" class="${cls} press" data-goday="${off}" aria-label="${label}">${inside}</button>`
      : `<span class="${cls}" ${dot || here.length ? `role="img" aria-label="${label}"` : ''}>${inside}</span>`;
  }).join('');
  const oldest = checks.length ? Math.min(...checks.map((c) => ym(new Date(c.checked_at)))) : ym(today);
  const step = (by, off) => `<button type="button" class="turnto press ${by > 0 ? 'fwd' : ''}" data-month="${by}" ${off ? 'disabled' : ''}>${BACK}${monthName(new Date(month.getFullYear(), month.getMonth() + by, 1))}</button>`;
  const names = Array.from({ length: 7 }, (_, i) => `<span>${weekday(new Date(2027, 0, 3 + i), 'short')}</span>`).join('');
  return `<div class="page month" data-page="month"><div class="card" style="--weeks:${weeks}">
      <div class="top"><h1 tabindex="-1">${monthName(first)}${first.getFullYear() === today.getFullYear() ? '' : ` <span class="soft">${first.getFullYear()}</span>`}</h1>${chip('#/', 'Week')}</div>
      <div class="names" aria-hidden="true">${names}</div>
      <div class="cells">${cells}</div>
      <div class="turns">${step(-1, ym(month) <= oldest)}${step(1, ym(month) >= ym(today) + 12)}</div>
    </div>
    <p class="under">Every plant stands on the day you next feel its soil.${dots ? ' <span class="key">A <i class="dot"></i> is a day you watered.</span>' : ''}</p></div>`;
}

/* ---------- All plants ---------- */

const shelf = (plants, line) =>
  `<ul class="shelf">${plants
    .map(
      ({ id, plant, kind }, i) => `<li style="--i:${Math.min(i, 11)}"><a class="press" href="#/plant/${id}">
        <span class="stood">${standing(kind, STANDS[kind].big * 0.42, { shared: id })}</span>
        <b>${esc(plant.name)}</b>${line(id)}</a></li>`,
    )
    .join('')}</ul>`;

export function plantsPage({ items, archived, today }) {
  const by = [...items].sort((a, b) => a.day - b.day);
  const line = (id) => {
    const it = items.find((i) => i.id === id);
    return `<span class="${it.day === 0 ? 'now' : ''}">${nextLabel(it.status, today)}</span>`;
  };
  return `<div class="page plants" data-page="plants"><div class="card">
      <div class="top"><h1 tabindex="-1">Plants</h1>${chip('#/settings', 'Settings')}</div>
      ${
        by.length
          ? shelf(by, line)
          : `<div class="none"><p>No plants yet. Add one and it will stand here.</p><a class="act main press" href="#/new">Add your first plant</a></div>`
      }
    </div>
    <p class="links"><a href="#/how">How to check the soil</a>${archived ? `<a href="#/archived">${plural(archived, 'archived plant')}</a>` : ''}</p></div>`;
}

export function archivedPage({ plants }) {
  const list = plants.filter((p) => p.archived_at).sort((a, b) => a.name.localeCompare(b.name));
  return `<div class="page plants away" data-page="archived"><div class="card">
      <div class="top">${back('#/plants', 'Back to plants')}<h1 tabindex="-1">Archived</h1></div>
      ${list.length ? shelf(list.map((plant) => ({ id: plant.id, plant, kind: lookOf(plant) })), () => '') : '<p class="none">Nothing archived.</p>'}
    </div>
    ${list.length ? '<p class="under">These keep their history. Open one to bring it back.</p>' : ''}</div>`;
}

/* ---------- One plant ---------- */

function historyRow(c, older, home) {
  const d = new Date(c.checked_at);
  const time = d.toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' }).replace(/\./g, '');
  const watered = c.result === 'watered';
  const text = home ? (watered ? 'Watered in its last home' : 'Left moist in its last home') : historyText(c, older);
  return `<li class="${watered ? 'wet' : ''} ${home ? 'home' : ''}"><time datetime="${esc(c.checked_at)}" title="${esc(fullDay(d))} ${d.getFullYear()}, ${time}"><span>${monthName(d, 'short')}</span><b>${d.getDate()}</b></time>
      <div><b>${watered ? 'Watered' : 'Checked'}</b><span>${text}</span>${c.note ? `<q>${esc(c.note)}</q>` : ''}</div></li>`;
}

export function plantPage({ plant, checks, previous, today }) {
  const kind = lookOf(plant);
  const away = Boolean(plant.archived_at);
  const status = plantStatus(plant, checks, today, previous);
  const mine = checks.filter((c) => c.plant_id === plant.id).sort((a, b) => new Date(b.checked_at) - new Date(a.checked_at));
  const days = plant.check_interval_days;
  const due = status.nextCheck === null || status.daysUntilDue <= 0;
  const better = away ? null : suggestInterval(plant, checks);
  const s = STANDS[kind].big * 0.86;
  const about = [plant.room, plant.species].filter(Boolean).join(', ');
  const line = away
    ? 'Archived. It’s off your week, and its history is safe here.'
    : due
      ? dueText({ ...plant, room: about }, status, mine, today, previous)
      : `${about ? `${about}. ` : ''}Feel its soil ${onDay(status.nextCheck, today)}.`;
  let why = '';
  if (better) {
    const near = better.gaps.length <= 6;
    const list = better.gaps.length > 1 ? `${better.gaps.slice(0, -1).join(', ')} and ${better.gaps.at(-1)}` : better.gaps[0];
    why = `<section class="better"><h2>Check it ${every(better.suggested)} instead?</h2>
      <p>${near ? `Your last ${better.waterings} waterings were ${list} days apart. The middle of that is ${better.median}` : `You’ve watered it ${better.waterings} times, usually ${better.median} days apart`}, so ${better.suggested} fits it better than ${days}.</p>
      <button type="button" class="chip press" data-apply-interval="${better.suggested}">Make it ${every(better.suggested)}</button></section>`;
  }
  const history =
    mine.length || previous.length
      ? `<ol class="history">${mine.map((c, i) => historyRow(c, mine.slice(i + 1))).join('')}${previous.map((c) => historyRow(c, [], true)).join('')}</ol>`
      : '<p class="soft">Nothing yet. It starts with your first check.</p>';
  return `<div class="page plant-page" data-page="plant" data-plant="${plant.id}">
    <div class="card portrait">
      <div class="top">${back(away ? '#/archived' : '#/plants', away ? 'Back to archived plants' : 'Back to plants')}${chip(`#/plant/${plant.id}/edit`, 'Edit')}</div>
      <div class="rhythm"><b class="${days > 99 ? 'three' : days > 9 ? 'two' : ''}">${days}</b><span>${days === 1 ? 'day' : 'days'} between checks</span></div>
      <span class="spot"><span class="fig" style="bottom:${Math.round(26 + lift(kind, s))}px">${figure(kind, s, { shared: plant.id })}</span></span>
    </div>
    <div class="body">
      <section class="next"><h1 tabindex="-1">${esc(plant.name)}</h1><p>${esc(line)}</p>
        ${away ? `<button type="button" class="act main press" data-archive="${plant.id}" data-to="false">Bring it back</button>` : `<a class="act press ${due ? 'main' : ''}" href="#/check/${plant.id}">${due ? 'Check the soil' : 'Check it now'}</a>`}
      </section>
      ${why}
      ${plant.notes ? `<section><h2>Notes</h2><p class="notes">${esc(plant.notes)}</p></section>` : ''}
      <section><h2>What you’ve done</h2>${history}${previous.length ? '<p class="soft small">Checks from its last home move the next date. The suggestion learns only from yours.</p>' : ''}</section>
      <p class="soft small">With you since ${monthDay(new Date(plant.created_at))}, ${new Date(plant.created_at).getFullYear()}.</p>
      ${away ? '' : `<button type="button" class="quiet" data-archive="${plant.id}" data-to="true">Archive this plant</button>`}
    </div></div>`;
}

/* ---------- Add and edit ---------- */

export function preview(kind) {
  const s = STANDS[kind].big * 0.86;
  return `<span class="fig" style="bottom:${Math.round(26 + lift(kind, s))}px">${figure(kind, s)}</span>`;
}

export function formPage({ plants, plant }) {
  const v = plant ?? { name: '', species: '', room: '', check_interval_days: 7, notes: '' };
  const kind = lookOf(v);
  const rooms = [...new Set(plants.filter((p) => !p.archived_at).map((p) => p.room).filter(Boolean))].slice(0, 6);
  const kinds = KINDS.map(
    (k) => `<button type="button" class="kind" data-kind="${k.id}" aria-pressed="${k.id === kind}"><b>${k.name}</b><span class="at">${standing(k.id, STANDS[k.id].big * 0.2, { shade: false, block: false, size: '-t' })}</span></button>`,
  ).join('');
  return `<form class="page form" data-page="form" data-form="${plant ? plant.id : ''}" novalidate>
    <div class="card portrait">
      <h1 class="hide" tabindex="-1">${plant ? 'Edit plant' : 'Add a plant'}</h1>
      <label class="naming"><span class="hide">Name</span><textarea name="name" rows="1" maxlength="60" autocomplete="off" enterkeyhint="done" placeholder="Name your plant">${esc(v.name)}</textarea></label>
      <p class="wrong" data-about="name" role="alert" hidden></p>
      <div class="rhythm"><label for="days">Feel its soil every</label><input id="days" name="check_interval_days" type="number" inputmode="numeric" min="1" max="365" step="1" value="${esc(v.check_interval_days)}" />
        <span class="unit">${Number(v.check_interval_days) === 1 ? 'day' : 'days'}</span><span class="steps"><button type="button" class="round press" data-step="-1" aria-label="Fewer days">&minus;</button><button type="button" class="round press" data-step="1" aria-label="More days">+</button></span><p class="wrong" data-about="check_interval_days" role="alert" hidden></p></div>
      <span class="spot" data-preview>${preview(kind)}</span>
    </div>
    ${plant ? '' : '<p class="under">Keep 7 if you’re not sure. After three waterings Tend suggests a better number if there is one.</p>'}
    <p class="lead" id="looks">Is it one of these?</p>
    <div class="kinds" role="group" aria-labelledby="looks">${kinds}</div>
    <div class="body fields">
      <label>What kind is it?<input name="species" maxlength="80" autocomplete="off" placeholder="Leave it empty if you’re not sure" value="${esc(v.species)}" /></label>
      <label>Where does it live?<input name="room" maxlength="40" autocomplete="off" placeholder="Kitchen, desk, by the window" value="${esc(v.room)}" /></label>
      ${rooms.length ? `<div class="rooms">${rooms.map((r) => `<button type="button" class="chip press" data-room="${esc(r)}">${esc(r)}</button>`).join('')}</div>` : ''}
      <label>Anything to remember?<textarea name="notes" rows="2" maxlength="500" placeholder="Where it came from, what it likes">${esc(v.notes)}</textarea></label>
      <p class="wrong" data-about="" role="alert" hidden></p>
      <button class="act main press" type="submit">${plant ? 'Save it' : 'Add it to my week'}</button>
      <a class="quiet" href="${plant ? `#/plant/${plant.id}` : '#/'}">Cancel</a>
    </div></form>`;
}

/* ---------- How to check the soil ---------- */

// Every line here comes from the guides linked at the bottom. docs/design.md says which says what.
export function howPage() {
  const part = (title, text) => `<section><h2>${title}</h2><p>${text}</p></section>`;
  const guide = (href, name) => `<a href="${href}" target="_blank" rel="noopener">${name}</a>`;
  return `<div class="page how" data-page="how">
    <div class="card portrait"><div class="top">${back('#/plants', 'Back')}</div>
      <span class="spot in" aria-hidden="true"><span class="cutaway-pot">${cutOpen('leafy', 1.42, false)}</span></span></div>
    <div class="body">
      <section><h1 tabindex="-1">How to check the soil</h1><p>Push a finger straight down to the first knuckle, the joint nearest the tip. That’s about an inch.</p></section>
      ${part('If it’s dry', 'Water it slowly until some runs out of the bottom, then tip out the saucer. When you’re done, press Dry.')}
      ${part('If it’s moist', 'Leave it, and press Moist. Too much water is the main reason potted plants die.')}
      ${part('Snake plants, succulents and cacti', 'They store water, so wait until the whole pot is dry. A finger doesn’t reach that far. Push a wooden stick all the way in, and if it comes out clean and dry, water it.')}
      ${part('No hole in the pot?', 'Then extra water has nowhere to go, and roots can’t sit in it. Keep the plant in a plastic pot with holes, inside the nice one, and lift it out to water.')}
      <p class="soft small">From the plant guides of ${guide('https://hgic.clemson.edu/factsheet/indoor-plants-watering/', 'Clemson')}, ${guide('https://extension.illinois.edu/houseplants/mother-law-tongue', 'Illinois')} and ${guide('https://extension.psu.edu/to-buy-or-not-to-buy-the-gear-your-houseplants-really-need', 'Penn State')} extension services.</p>
    </div></div>`;
}

/* ---------- Settings, sign in, and when things go wrong ---------- */

export function settingsPage({ link, fresh, feedUrl, timeZone, email }) {
  const day = link ? new Date(link.created_at) : null;
  return `<div class="page settings" data-page="settings"><div class="card">
      <div class="top">${back('#/plants', 'Back to plants')}<h1 tabindex="-1">Settings</h1></div>
      <section><h2>In your calendar</h2>
        <p>Each plant shows up as an all-day event on the day you next feel its soil. Late ones show on today.</p>
        ${
          fresh
            ? `<div class="link"><label for="feed">Your new link. Copy it now, it’s only shown this once.</label><input id="feed" readonly value="${esc(feedUrl)}" data-select-all />
          <button type="button" class="act main press" data-copy="${esc(feedUrl)}">Copy the link</button>
          <p class="soft small">In your calendar app, choose to add a calendar from a link and paste it. Anyone with this link can see your plants’ names and dates, so keep it to yourself.</p></div>`
            : link
              ? `<p>Your link was made on ${monthDay(day)}. Lost it? Make a new one, and the old one stops working.</p>`
              : ''
        }
        <button type="button" class="${fresh ? 'quiet' : link ? 'act press' : 'act main press'}" data-rotate data-has="${link ? 'yes' : ''}">${link ? 'Make a new link' : 'Make my calendar link'}</button>
      </section>
      <section><h2>Your days</h2><p>Dates follow ${esc(timeZone.replaceAll('_', ' '))}, taken from this device.</p></section>
      <section><h2>Your account</h2>${email ? `<p>You’re signed in as ${esc(email)}.</p>` : ''}<button type="button" class="act press" data-signout>Sign out</button></section>
    </div></div>`;
}

export function signInPage({ email = '', error = '', sent = false, magic = false } = {}) {
  const row = [['trad', -122, 3], ['spider', -56, 2], ['pothos', 12, 2], ['anthurium', 82, 3], ['snake', 140, 1]];
  const f = 0.5;
  const scene = row.map(([k, x, z]) => `<span class="member" style="left:${x}px;z-index:${z}">${standing(k, STANDS[k].big * f)}</span>`).join('');
  return `<div class="page signin" data-page="signin">
    <div class="card portrait"><div class="who"><h1 tabindex="-1">Tend</h1><p>Shows you which plant to check, and when.</p></div><span class="spot" aria-hidden="true">${scene}</span></div>
    ${
      sent
        ? `<div class="body"><h2>Check your email</h2><p>A sign-in link is on its way to ${esc(email)}.</p></div>`
        : `<form class="body fields" data-signin novalidate>
      <label>Email<input name="email" type="email" required autocomplete="username" inputmode="email" value="${esc(email)}" /></label>
      ${magic ? '' : '<label>Password<input name="password" type="password" required autocomplete="current-password" /></label>'}
      <p class="wrong" role="alert" ${error ? '' : 'hidden'}>${esc(error)}</p>
      <button class="act main press" type="submit">${magic ? 'Email me a link' : 'Sign in'}</button>
      <p class="soft small">Tend is private for now.</p></form>`
    }</div>`;
}

export const messagePage = (title, text, button = '') =>
  `<div class="page message" data-page="message"><div class="card"><h1 tabindex="-1">${title}</h1><p>${esc(text)}</p>${button || '<a class="act main press" href="#/">Back to your week</a>'}</div></div>`;
