// The tag on a pot and the card that comes with a plant, on screen and on paper, as HTML strings.
import { careById, careOf } from '../care.js';
import { lookOf } from '../look.js';
import sizes from '../plants/sizes.json';
import { ago, fullDate, monthDay, onDay } from '../words.js';
import { addDays, daysBetween } from '../status.js';
import { back } from './parts.js';
import { esc } from './html.js';
import { emptyPot, figure } from './pictures.js';

/* ---------- The tag ---------- */

// The drawing fills the right side of the tag and stands just above the lines you can write on. A kind
// Tend has no drawing of gets an empty pot: somebody else's leaves would make it look like the wrong tag.
function drawing(look, { wide = 184, high = 246, right = 306, shared = '' } = {}) {
  const none = look === 'leafy';
  const [w, h, x, y] = sizes[none ? 'empty' : look];
  const s = Math.min(wide / w, high / h, none ? 0.94 : 0.82);
  return `<span class="spot" style="left:${Math.round((none ? right - 24 : right) - (x + w) * s)}px;bottom:${Math.round(-y * s)}px" aria-hidden="true">${none ? emptyPot(s, false) : `<span class="fig">${figure(look, s, { shade: false, block: false, shared })}</span>`}</span>`;
}

// What others can see of a plant, and so what its tag, its card and its page all go by. Never your own
// name for it: a warning that only you could read would be missing from the page.
const seen = (plant) => ({ species: plant.species, name: plant.public_name });

// Long names, and names with one long word, get smaller letters.
const fit = (name) => (name.length > 30 ? 'long' : name.length > 17 || Math.max(...name.split(/\s+/).map((w) => w.length)) > 13 ? 'mid' : '');

// A plant that can kill a pet says that before anything else, on every side of the paper and on its card.
const warning = (c) => (c.danger ? `<dl class="facts"><div class="danger"><dt>Pets</dt><dd>${c.pets}</dd></div></dl>` : '');
const facts = (c) =>
  `<dl class="facts">${(c.danger ? [['Pets', c.pets], ['Water', c.water]] : [['Water', c.water], ['Light', c.light], ['Pets', c.pets]])
    .filter(([, text]) => text)
    .map(([k, text]) => `<div class="${k === 'Pets' && c.danger ? 'danger' : ''}"><dt>${k}</dt><dd>${text}</dd></div>`)
    .join('')}</dl>`;

const from = (c, link = true) => {
  const names = c.sources.map(([who, url]) => (link ? `<a href="${url}" target="_blank" rel="noopener">${who}</a>` : who));
  return `Care facts from ${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]}.`;
};
const line = (label, value) => `<p class="line"><span>${label}</span><b>${value}</b></p>`;

// One tag as the whole screen: its name, the plant, how to look after it, and whatever lines it needs.
export function tag({ name, look, care, shared, lines = '', fine = false, title = '' }) {
  const c = careById(care);
  const shown = name || c.title || 'A plant';
  return `<div class="tag"><div class="label">
      ${title || `<h1 class="${fit(shown)}" tabindex="-1">${esc(shown)}</h1>`}
      <div class="scene">${facts(c)}${drawing(look, { shared, high: fine ? 214 : 246 })}</div>
      ${lines ? `<div class="lines">${lines}</div>` : ''}
      ${fine ? `<p class="fine">${from(c)}</p>` : ''}
    </div><i class="stake" aria-hidden="true"></i></div>`;
}

/* ---------- Scanning a tag ---------- */

// Anyone sees how to look after it. If it's your own plant, the tag opens the check.
export function tagPage({ face, mine, signedIn, today }) {
  const lines = face.grower ? line('Grown by', esc(face.grower)) : '';
  let say = `<p>Just brought it home? Scan its card too, and Tend will tell you when to feel its soil.</p><a class="act main press" href="#/how">How to check the soil</a>${signedIn ? '' : '<a class="quiet" href="#/">Already yours? Sign in</a>'}`;
  if (mine) {
    const due = mine.day === 0;
    say = `<p>${esc(mine.plant.name)} is on your week. ${due ? 'Feel its soil today.' : `Feel its soil <b>${onDay(addDays(today, mine.day), today)}</b>.`}</p><a class="act main press" href="#/check/${mine.id}">${due ? 'Check the soil' : 'Check it now'}</a>`;
  }
  return `<div class="page tagged" data-page="tag">${tag({ ...face, lines, fine: true })}<div class="sheet">${say}</div></div>`;
}

/* ---------- Arriving with a card ---------- */

const last = (face, today) => {
  if (!face.last_checked_at) return 'Nobody has checked it yet.';
  const when = ago(Math.max(0, daysBetween(new Date(face.last_checked_at), today)));
  return face.last_result === 'watered' ? `Watered ${when}.` : `Still moist ${when}.`;
};
export function nextCheck(face, today) {
  if (!face.last_checked_at) return today;
  const next = addDays(new Date(face.last_checked_at), face.every);
  return daysBetween(today, next) > 0 ? next : today;
}
const wrong = (text) => `<p class="wrong" role="alert" ${text ? '' : 'hidden'}>${esc(text ?? '')}</p>`;

export function cardPage({ face }) {
  const lines = face.grower ? line('Grown by', esc(face.grower)) : '';
  return `<div class="page tagged arriving" data-page="card">${tag({ ...face, lines })}<div class="sheet" data-sheet aria-live="polite"></div></div>`;
}

// What the white sheet under the tag says at each step.
export function cardSheet({ step, face, email = '', digits = 8, error = '', me = '', again = false, today }) {
  if (step === 'hello' || step === 'taking') {
    // Most people holding a card have never heard of Tend, so this says what it will do for them.
    const next = nextCheck(face, today);
    const wait = daysBetween(today, next);
    const busy = step === 'taking';
    const mail = me ? '' : wait ? ' Tend will email you that morning.' : ' After that, Tend emails you when it’s time again.';
    return `<p>${last(face, today)} Feel its soil <b>${wait < 2 ? onDay(next, today) : `on ${fullDate(next, today)}`}</b>.${mail}</p>${wrong(error)}
      <button type="button" class="act main press" data-take ${busy ? 'disabled' : ''}>${busy ? 'One moment' : 'Take it home'}</button>${me ? `<p class="soft small">It goes on the week of ${esc(me)}.</p>` : ''}`;
  }
  if (step === 'email') {
    return `<form data-arrive="email" novalidate><h2 tabindex="-1">Where should we send your code?</h2>
      <p>Tend has no passwords. You sign in with a code, and get an email on days a plant needs checking.</p>
      <label class="field"><span class="hide">Email</span><input name="email" type="email" autocomplete="email" inputmode="email" autocapitalize="none" spellcheck="false" enterkeyhint="send" placeholder="you@example.com" value="${esc(email)}" /></label>
      ${wrong(error)}<button class="act main press" type="submit">Email me a code</button>
      <p class="soft small">For people 16 and older. <a href="#/privacy">What Tend keeps</a></p></form>`;
  }
  return codeForm({ email, digits, error, again, submit: 'Take it home', attr: 'data-arrive="code"' });
}

// Used here and on the sign-in page.
export const codeForm = ({ email, digits, error, again, submit, attr }) => `<form ${attr} novalidate><h2 tabindex="-1">Type the code we sent you</h2>
    <p>It’s ${digits} numbers, on its way to ${esc(email)}. Nothing after a minute? Look in your junk folder.</p>
    <label class="field code"><span class="hide">Code</span><input name="code" data-digits="${digits}" inputmode="numeric" autocomplete="one-time-code" enterkeyhint="done" placeholder="${'0'.repeat(Math.ceil(digits / 2))} ${'0'.repeat(Math.floor(digits / 2))}" /></label>
    ${wrong(error)}<button class="act main press" type="submit">${submit}</button>
    <p class="links"><button type="button" class="quiet" data-code="again" ${again ? '' : 'disabled'}>Send a new code</button><button type="button" class="quiet" data-code="other">Use another address</button></p></form>`;

// A card that can't be used, and what to do about it.
export const CARD_STOPS = {
  used: ['This card has been used', 'Each card works once. If it wasn’t you, ask whoever gave you the plant for a new one.'],
  back: ['This card was called back', 'Whoever gave it to you made a newer one, or kept the plant after all. Ask them for a new card.'],
  ended: ['This card has run out', 'A card works for 90 days. Ask whoever gave you the plant for a new one.'],
  off: ['This card isn’t switched on yet', 'Show it to the person who’s giving you the plant. They switch it on when you take it home.'],
  unknown: ['Tend doesn’t know this card', 'Try scanning it again, straight on and in good light. If that doesn’t help, ask for a new one.'],
  own: ['This one is your own card', 'It’s for the plant’s next owner. They scan it with their phone, and the plant moves to their week.'],
};

/* ---------- Your plant's own tag, and giving it away ---------- */

// The words others will read. The kind is shown but not asked here: it decides the drawing and the advice.
const suggest = (plant) => plant.public_name || plant.species || careOf(plant).title || '';
// The kind to keep with those words. If only your own name for it says what it is, Tend writes it down.
export const kindOf = (plant) => plant.species || careOf(plant).title || null;
const editing = (plant) => ({
  title: `<label class="naming"><span class="hide">Name on the tag</span><textarea name="public_name" class="${fit(suggest(plant))}" rows="1" maxlength="60" autocomplete="off" enterkeyhint="done" placeholder="Name on the tag">${esc(suggest(plant))}</textarea></label>`,
  lines: `<label class="line"><span>Grown by</span><input name="grower" maxlength="40" autocomplete="off" enterkeyhint="done" placeholder="if they said yes" value="${esc(plant.grower ?? '')}" /></label>`,
});
const bar = (plant, title) => `<div class="over">${back(`#/plant/${plant.id}`, `Back to ${esc(plant.name)}`)}<b>${title}</b></div>`;

export function wordsPage({ plant, giving, error = '' }) {
  const { title, lines } = editing(plant);
  return `<form class="page tagged writing" data-page="words" data-words="${plant.id}" data-giving="${giving ? 'yes' : ''}" novalidate>
    ${bar(plant, giving ? 'Give it away' : 'Its tag')}
    <h1 class="hide" tabindex="-1">${giving ? 'Give it away' : 'Its tag'}</h1>
    ${tag({ name: suggest(plant), look: lookOf({ species: kindOf(plant), name: suggest(plant) }), care: careOf({ species: kindOf(plant), name: suggest(plant) }).id, shared: plant.id, title, lines })}
    <div class="sheet"><p>${
      giving
        ? 'They get these words, how often you check it, and the days you did. Never your own name for it, your notes or your room.'
        : 'Anyone who scans the tag reads this. Never your own name for it, your notes, or who has it.'
    }</p>${wrong(error)}<button class="act main press" type="submit">${giving ? 'Make its card' : plant.tag_code ? 'Save it' : 'Make the tag'}</button></div></form>`;
}

const qrBox = (qr, label) => `<svg class="qr" role="img" aria-label="${esc(label)}" viewBox="-3 -3 ${qr.size + 6} ${qr.size + 6}" shape-rendering="crispEdges"><path d="${qr.path}" fill="#2a1c16"/></svg>`;

// Both sides of the tag, the way they come out of the printer.
const front = (plant) => {
  const name = plant.public_name;
  const c = careOf(seen(plant));
  return `<div class="label"><p class="name ${fit(name)}">${esc(name)}</p><div class="scene">${warning(c)}${drawing(lookOf(seen(plant)), { wide: 200, high: 250, right: 232 })}</div>
    <div class="lines">${line('Grown by', esc(plant.grower ?? ''))}${line('Kept by', '')}${line('Last watered', '')}</div></div>`;
};
const reverse = (plant, qr, address) => {
  const c = careOf(seen(plant));
  return `<div class="label">${facts(c)}${qrBox(qr, `QR code for ${address}`)}<p class="scan">Scan it, and Tend will tell you when to feel the soil.</p><p class="fine"><b class="address">${address}</b><br>${from(c, false)}</p></div>`;
};

export function myTagPage({ plant, qr, address }) {
  return `<div class="page tagged mytag" data-page="mytag" data-plant="${plant.id}">${bar(plant, 'Its tag')}
    <h1 class="hide" tabindex="-1">The tag for ${esc(plant.public_name)}</h1>
    <div class="sides" tabindex="0" role="group" aria-label="Both sides of the tag"><div class="tag">${front(plant)}<i class="stake" aria-hidden="true"></i></div><div class="tag">${reverse(plant, qr, address)}<i class="stake" aria-hidden="true"></i></div></div>
    <div class="sheet"><p>Fold it and tie it to the pot. Anyone who scans it sees how to care for it. For you, it opens the check.</p>
      <button type="button" class="act main press" data-print="tag">Print it</button><a class="quiet" href="#/plant/${plant.id}/tag/words">Change the words</a></div></div>`;
}

const cardFace = (plant, qr, ends, today) => `<div class="ticket">${qrBox(qr, 'QR code to take this plant home')}<div><p class="name ${fit(plant.public_name)}">${esc(plant.public_name)} is yours</p>${warning(careOf(seen(plant)))}<p>Point your camera at the code, and Tend will tell you when to feel its soil.</p><p class="fine">Works once, until ${monthDay(ends)}${ends.getFullYear() === today.getFullYear() ? '' : `, ${ends.getFullYear()}`}.</p></div></div>`;

export function givePage({ plant, qr, ends, today }) {
  return `<div class="page tagged giving" data-page="give" data-plant="${plant.id}">${bar(plant, 'Give it away')}
    <h1 class="hide" tabindex="-1">The card for ${esc(plant.public_name)}</h1>
    ${cardFace(plant, qr, ends, today)}
    <div class="sheet"><p>Hold it up to their camera. The plant leaves your week when they press the button on their side.</p>
      <button type="button" class="act main press" data-print="card">Print the card</button><button type="button" class="quiet" data-keep="${plant.id}">Keep the plant after all</button></div></div>`;
}

// A card was made earlier. Its code is shown only once, so seeing it again means making a new one.
export function cardOutPage({ plant, ends, today }) {
  const over = ends && ends <= today;
  return `<div class="page tagged giving" data-page="cardout" data-plant="${plant.id}">${bar(plant, 'Give it away')}
    <div class="card note"><h1 tabindex="-1">${over ? 'Its card has run out' : 'Its card is out'}</h1><p>${
      over ? 'Nobody used it, so the plant is still yours.' : `Somebody can put ${esc(plant.public_name ?? plant.name)} on their week until ${monthDay(ends)}. Until then it stays on yours.`
    }</p>
    <a class="act main press" href="#/plant/${plant.id}/give/again">Make a new card</a>${over ? '' : '<p class="soft small">The one that’s out stops working when you do.</p>'}
    <button type="button" class="quiet" data-keep="${plant.id}">Keep the plant after all</button></div></div>`;
}

/* ---------- On paper ---------- */

export const tagPaper = (plant, qr, address) => `<section class="sheet-of tags"><div class="tag">${front(plant)}</div><div class="tag">${reverse(plant, qr, address)}</div></section><p class="how-to">Cut around both, fold between them, and put a string through the hole.</p>`;
export const cardPaper = (plant, qr, ends, today) => `<section class="sheet-of">${cardFace(plant, qr, ends, today)}</section>`;

