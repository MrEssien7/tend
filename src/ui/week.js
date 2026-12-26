// The week. Every plant stands on the day you next feel its soil, and answering moves it to its next day.
// Built once and then only updated, so plants, dates and the marker travel instead of being redrawn.
import { addDays, checksFor, daysBetween, plantStatus, sortByUrgency } from '../status.js';
import { feelsDeep, isKnown, lookOf } from '../look.js';
import { dueText, every, fullDate, fullDay, monthDay, monthName, onDay, weekday } from '../words.js';
import { STANDS, cutOpen, emptyPot, figure, leftward, lift, ready, rightward, standing, tallness } from './pictures.js';
import { esc } from './html.js';

const STEP = 56; // from one day to the next in the strip
const PILL = 50;
const EDGE = 14;
const NEAR = 42; // days in the strip, more if a plant needs them, up to…
const FAR = 90;
const UNDO_FOR = 10 * 60 * 1000;
const TWICE = 480; // the second half of a double press never counts, so nothing new takes a press sooner than this
const clamp = (lo, n, hi) => Math.max(lo, Math.min(hi, n));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// One entry per plant that isn't archived: what it looks like and which day it stands on, 0 being today.
export function itemsOf({ plants, checks, previous }, today) {
  const items = plants
    .filter((p) => !p.archived_at)
    .map((plant) => {
      const mine = checksFor(plant.id, checks);
      const before = previous.filter((c) => c.plant_id === plant.id).sort((a, b) => new Date(b.checked_at) - new Date(a.checked_at));
      const status = plantStatus(plant, checks, today, before);
      return { id: plant.id, plant, status, mine, before, day: Math.max(0, status.daysUntilDue ?? 0), kind: lookOf(plant), deep: feelsDeep(plant), known: isKnown(plant) };
    });
  return sortByUrgency(items);
}

const HTML = `
  <div class="stage" data-r="stage">
    <div class="num" aria-hidden="true"><div class="reel" data-r="reel"></div></div>
    <div class="ledge" data-r="ledge" aria-hidden="true"></div>
    <div class="spot bare" data-r="bare" aria-hidden="true"></div>
    <div class="spot" data-r="floor"></div>
    <div class="spot" data-r="cut" aria-hidden="true"></div>
    <div class="stage-top"><div class="title"><h1 data-r="name"></h1><p data-r="date"></p></div><a class="chip press" href="#/month" data-r="month">Month</a></div>
    <button type="button" class="chip press notnow" data-r="notnow">Not now</button>
    <a class="more press" data-r="more" href="#/plants" hidden></a>
  </div>
  <div class="low" data-r="low">
    <div class="strip" data-r="strip"><div class="track" data-r="track" role="group" aria-label="Days"><div class="beds" data-r="beds"></div><span class="pill" data-r="pill" aria-hidden="true"></span><div class="days" data-r="days"></div><div class="minis" data-r="minis" aria-hidden="true"></div></div></div>
    <div class="side" data-r="side">
      <div class="say" data-r="say" aria-live="polite"><h2 data-r="head" tabindex="-1"></h2><p data-r="sub"></p></div>
      <button type="button" class="act press" data-r="act"></button>
    </div>
    <div class="ask" data-r="ask" inert>
      <div class="asked" data-r="asked" aria-live="polite"><h2 data-r="q" tabindex="-1"></h2><p data-r="how"></p></div>
      <div class="two" data-r="two">
        <button type="button" class="soil dry press" data-answer="watered"><i></i><b>Dry</b><span>I watered it</span></button>
        <button type="button" class="soil moist press" data-answer="skipped"><i></i><b>Moist</b><span>I left it</span></button>
      </div>
      <div class="jot" data-r="jot">
        <div class="extras" data-r="extras"><a class="quiet" href="#/how">Show me how</a><button type="button" class="quiet" data-r="addnote">Add a note first</button></div>
        <label data-r="noting" hidden><span class="hide">Note</span><input data-r="note" maxlength="200" autocomplete="off" placeholder="New leaf, brown tips, moved it" /></label>
        <button type="button" class="quiet" data-r="takeback">Undo</button>
      </div>
    </div>
  </div>`;

export class Week {
  // on: { data(), check(plant, result, note) -> the saved check, undo(check), failed(error),
  //       open(id), ask(id), home(), add(), retry(), painted() }
  constructor(el, on) {
    this.el = el;
    this.on = on;
    this.items = [];
    this.loaded = false;
    this.error = null;
    this.today = new Date();
    this.day = 0;
    this.sel = null;
    this.mode = 'idle'; // idle, ask, after, trip
    this.said = null;
    this.news = null; // a sentence about a plant that just arrived, until you do something
    this.last = null; // what Undo would take back
    this.run = 0; // a new number cancels whatever was still playing
    this.standing = new Map();
    this.minis = new Map();
    this.nums = new Map();
    this.first = true; // the first plants to appear rise into place one after another
    this.came = 1; // which way the days last moved
    el.innerHTML = HTML;
    this.r = {};
    for (const n of el.querySelectorAll('[data-r]')) this.r[n.dataset.r] = n;
    this.listen();
    this.measure();
    new ResizeObserver(() => this.resize()).observe(this.r.stage);
  }

  /* ---------- Data ---------- */

  // paint = false holds the picture still, for when the next step moves everything at once.
  setData(data, today = new Date(), paint = true) {
    const moved = !this.loaded || daysBetween(this.today, today) !== 0;
    this.today = today;
    this.items = itemsOf(data, today);
    this.away = data.plants.length > this.items.length; // some are archived
    this.loaded = true;
    this.error = null;
    if (moved) {
      this.day = 0;
      this.n = 0;
      if (this.mode !== 'ask') this.last = null;
    }
    if (!this.items.some((i) => i.id === this.sel)) this.sel = null;
    if (paint) this.paint();
  }

  // Somebody else signed in, or nobody.
  reset() {
    this.run++;
    Object.assign(this, { items: [], loaded: false, error: null, day: 0, n: 0, sel: null, mode: 'idle', said: null, news: null, last: null, first: true });
    for (const list of [this.standing, this.minis]) {
      list.forEach((el) => el.remove());
      list.clear();
    }
    this.r.cut.innerHTML = '';
    this.hideCut();
    this.slow = false;
    clearTimeout(this.slowTimer);
    this.slowTimer = setTimeout(() => {
      this.slow = true;
      if (!this.loaded && !this.error) this.paint();
    }, 1400);
    this.paint();
  }

  setError(message) {
    this.error = message;
    this.paint();
  }

  get near() {
    return this.mode === 'ask' || this.mode === 'after';
  }

  here(day = this.day) {
    return this.items.filter((i) => i.day === day);
  }

  // The next plant after a day, soonest first.
  next(day = this.day) {
    return this.items.filter((i) => i.day > day).sort((a, b) => a.day - b.day)[0];
  }

  // The plant in question: the one being checked, or the one you tapped, or the most urgent. A check never
  // falls back to another plant, even when its day is too far off to be in the strip.
  cur() {
    if (this.near) return this.items.find((i) => i.id === this.sel);
    const here = this.here();
    return here.find((i) => i.id === this.sel) ?? here[0];
  }

  /* ---------- Moving about ---------- */

  goDay(day, ms = 560) {
    this.news = null;
    day = clamp(0, day, this.n - 1);
    this.came = Math.sign(day - this.day) || 1;
    this.stretch(this.day, day, ms);
    this.day = day;
    this.sel = null;
    this.paint();
    this.toDay(day);
  }

  // A plant came home with its card. The week goes to the day it stands on and says what happens next.
  welcome(id) {
    const it = this.items.find((i) => i.id === id);
    if (!it) return;
    this.goDay(Math.min(it.day, this.n - 1), 900);
    this.sel = id;
    this.news = { id, text: it.day ? `It’s yours. It waits here until ${onDay(addDays(this.today, it.day), this.today).replace(/^on /, '')}, when you feel its soil.` : 'It’s yours. Feel its soil to start.' };
    this.paint();
    this.r.head.focus({ preventScroll: true });
  }

  toDay(day, how = calm() ? 'auto' : 'smooth') {
    const { strip } = this.r;
    strip.scrollTo({ left: EDGE + day * STEP + PILL / 2 - strip.clientWidth / 2, behavior: how });
  }

  // The marker stretches to reach the next day, then lets go of the last one.
  stretch(from, to, ms) {
    const at = (d) => EDGE + d * STEP;
    this.r.pill.style.left = `${at(to)}px`;
    if (calm() || from === to) return;
    this.r.pill.animate(
      [
        { left: `${at(from)}px`, width: `${PILL}px` },
        { left: `${at(Math.min(from, to))}px`, width: `${Math.min(Math.abs(to - from) * STEP + PILL, 260)}px`, offset: 0.42 },
        { left: `${at(to)}px`, width: `${PILL}px` },
      ],
      { duration: ms, easing: 'cubic-bezier(.4,.1,.2,1)' },
    );
  }

  // Whatever is still playing jumps to its end. An answer being saved is left to finish.
  settle() {
    if (this.mode === 'after') return;
    this.run++;
    if (this.mode === 'trip') {
      this.mode = 'idle';
      this.said = null;
      if (this.day !== 0) this.goDay(0);
      else this.paint();
    }
  }

  home() {
    if (this.mode === 'after') return;
    this.settle();
    if (this.mode === 'ask') this.close();
    if (this.day !== 0) this.goDay(0);
  }

  /* ---------- The soil check ---------- */

  // Opens the check for one plant, whichever day it stands on. False if there's no such plant.
  open(id) {
    const it = this.items.find((i) => i.id === id);
    if (!it) return false;
    if (this.mode === 'after' || (this.mode === 'ask' && this.sel === id)) return true;
    this.run++;
    this.news = null;
    this.said = null;
    if (this.day !== it.day && it.day < this.n) {
      this.came = 1;
      this.stretch(this.day, it.day, 560);
      this.toDay(it.day);
      this.day = it.day;
    }
    this.sel = id;
    this.mode = 'ask';
    this.openedAt = Date.now();
    // A half-written note is still there when you come back to the same plant.
    if (this.noteFor !== id) this.r.note.value = '';
    this.noteFor = id;
    this.jotting(Boolean(this.r.note.value), false);
    this.r.asked.style.minHeight = '';
    this.paint();
    const run = this.run;
    // The pot only opens once its pictures are here. On a slow connection the plant waits, closed.
    ready([`${it.kind}-dry`, `${it.kind}-moist`, it.deep ? 'stick' : 'finger']).then((here) => {
      if (here && run === this.run && this.mode === 'ask') this.showCut(it);
    });
    this.r.cut.innerHTML = '';
    this.r.q.focus({ preventScroll: true });
    return true;
  }

  close() {
    if (this.mode !== 'ask') return;
    this.run++;
    this.mode = 'idle';
    this.hideCut();
    this.paint();
  }

  async answer(result) {
    const it = this.cur();
    if (this.mode !== 'ask' || !it) return;
    const run = ++this.run;
    const dry = result === 'watered';
    const from = this.day;
    const more = this.here(from).length > 1; // others wait on this day too, so don't linger
    const { asked, cut, note, q } = this.r;
    asked.style.minHeight = `${asked.offsetHeight}px`; // the answers stay under the finger when the words change
    this.mode = 'after';
    this.said = { result, again: `${it.deep ? 'Check' : 'Feel'} it again on ${fullDate(addDays(this.today, it.plant.check_interval_days), this.today)}.` };
    cut.classList.toggle('soaked', dry);
    cut.classList.toggle('quick', more);
    // Save while the water soaks in, and don't move on until it's really saved. Undo works from the first moment.
    const saving = this.on.check(it.plant, result, note.value.trim());
    this.last = { check: saving, result, id: it.id, name: it.plant.name, day: from, at: Date.now() };
    this.paint();
    q.focus({ preventScroll: true });
    const playing = new Promise((done) => {
      this.hurry = done; // a tap on the picture skips ahead
      setTimeout(done, calm() ? 1000 : more ? (dry ? 1250 : 850) : dry ? 1750 : 1050);
    });
    try {
      await Promise.all([saving, playing]);
    } catch (ex) {
      if (run !== this.run) return;
      this.last = null;
      this.ask();
      this.on.failed(ex);
      return;
    }
    if (run !== this.run) return;
    note.value = '';
    this.last.at = Date.now();
    setTimeout(() => this.on.painted(this), UNDO_FOR + 1000); // Undo leaves on its own
    await this.trip(it, from, run);
  }

  // Back to the question, with everything as it was.
  ask() {
    this.r.cut.classList.remove('soaked', 'quick');
    this.mode = 'ask';
    this.said = null;
    this.openedAt = Date.now();
    this.paint();
  }

  // The plant takes you along to its new day and back. With others still waiting it just leaves, and you go on.
  async trip(before, from, run) {
    this.mode = 'trip';
    this.hideCut();
    this.setData(this.on.data(), this.today, false); // now it belongs to its new day
    const it = this.items.find((i) => i.id === before.id);
    const to = it?.day ?? 0;
    this.on.home();
    this.sel = null;
    if (!this.here(from).length) {
      if (to >= this.n || calm()) {
        this.paint();
        await wait(calm() ? 2000 : 1500);
      } else {
        const hopper = this.standing.get(before.id)?.firstElementChild;
        hopper?.classList.add('hop');
        hopper?.addEventListener('animationend', () => hopper.classList.remove('hop'), { once: true });
        this.goDay(to, 900);
        await wait(1750);
        if (run !== this.run) return;
        this.goDay(0, 700);
        await wait(450);
      }
      if (run !== this.run) return;
    }
    this.mode = 'idle';
    this.said = null;
    if (this.day !== 0) this.goDay(0);
    else this.paint();
    this.toDay(0);
  }

  canUndo() {
    return Boolean(this.last) && this.mode !== 'ask' && Date.now() - this.last.at < UNDO_FOR;
  }

  // Takes back the last answer, even one that is still being saved. Until the plant has left, you're back at the
  // question; after that, the plant comes back to the day it was on.
  async undo() {
    if (!this.canUndo()) return;
    const kept = this.last;
    const asking = this.mode === 'after';
    const run = ++this.run; // whatever was still playing stops here
    this.last = null;
    if (asking) this.ask();
    else {
      this.mode = 'idle';
      this.said = null;
      this.hideCut();
      this.paint();
    }
    let check;
    try {
      check = await kept.check;
    } catch {
      return; // it never got saved, so there's nothing to take back
    }
    try {
      await this.on.undo(check);
    } catch (ex) {
      this.on.failed(ex);
      if (run !== this.run) return;
      // It's still on record, so leave the question and keep offering Undo.
      this.last = kept;
      this.mode = 'idle';
      this.hideCut();
      this.setData(this.on.data(), this.today, false);
      this.on.home();
      return this.goDay(0);
    }
    if (run !== this.run) return;
    this.setData(this.on.data(), this.today, false);
    if (asking) return this.paint();
    this.goDay(Math.min(kept.day, this.items.find((i) => i.id === kept.id)?.day ?? 0));
    this.sel = kept.id;
    this.paint();
    this.r.head.focus({ preventScroll: true });
  }

  jotting(on, focus = true) {
    this.r.extras.hidden = on;
    this.r.noting.hidden = !on;
    if (on && focus) this.r.note.focus();
  }

  /* ---------- Pointer and keys ---------- */

  listen() {
    const { stage, strip, days, act, ask, notnow, month, addnote, note, takeback, more } = this.r;
    days.addEventListener('click', (e) => {
      const b = e.target.closest('[data-day]');
      if (!b || this.mode === 'after') return;
      this.settle();
      this.goDay(Number(b.dataset.day));
    });
    days.addEventListener('keydown', (e) => {
      const by = { ArrowRight: 1, ArrowLeft: -1, Home: -this.day, End: this.n }[e.key];
      if (by === undefined || this.mode !== 'idle') return;
      e.preventDefault();
      this.goDay(this.day + by);
      days.children[this.day].focus({ preventScroll: true });
    });
    act.addEventListener('click', () => {
      if (Date.now() - (this.actAt ?? 0) > TWICE) this.doing?.();
    });
    // The question slides in under the finger that asked for it, so nothing in it takes the rest of that press.
    const early = (e) => {
      if (this.mode !== 'ask' || Date.now() - this.openedAt >= TWICE) return;
      e.preventDefault();
      e.stopPropagation();
    };
    ask.addEventListener('click', early, true);
    ask.addEventListener('click', (e) => {
      const b = e.target.closest('[data-answer]');
      if (b) this.answer(b.dataset.answer);
    });
    notnow.addEventListener('click', () => {
      this.leftAt = Date.now();
      this.on.home();
    });
    // Month is where Not now was a moment ago.
    month.addEventListener('click', (e) => Date.now() - (this.leftAt ?? 0) < TWICE && e.preventDefault());
    addnote.addEventListener('click', () => this.jotting(true));
    takeback.addEventListener('click', () => this.undo());
    note.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        note.blur();
      }
    });
    this.el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.mode === 'ask') this.on.home();
    });

    // Swipe the card to change day.
    let x = null;
    stage.addEventListener('pointerdown', (e) => {
      x = e.clientX;
      this.swiped = this.mode === 'trip'; // a tap that skips the trip does nothing else
      if (this.swiped) this.settle();
      if (this.mode === 'after') this.hurry?.();
    });
    stage.addEventListener('pointercancel', () => (x = null));
    stage.addEventListener('pointerup', (e) => {
      const dx = x === null ? 0 : e.clientX - x;
      x = null;
      if (Math.abs(dx) < 36 || this.mode !== 'idle') return;
      this.swiped = true;
      this.goDay(this.day + (dx < 0 ? 1 : -1));
    });
    stage.addEventListener('click', (e) => {
      const hit = e.target.closest('[data-stand]');
      if (!hit || this.swiped || this.mode !== 'idle') return;
      const it = this.items.find((i) => i.id === hit.dataset.stand);
      if (it?.day !== this.day && it?.day < this.n) this.goDay(it.day);
      else if (this.here().length > 1 && this.cur()?.id !== hit.dataset.stand) {
        this.sel = hit.dataset.stand;
        this.paint();
      } else this.on.open(hit.dataset.stand);
    });
    more.addEventListener('click', (e) => this.swiped && e.preventDefault());
    strip.addEventListener('wheel', (e) => {
      if (!e.deltaX && e.deltaY && !e.ctrlKey) {
        strip.scrollLeft += e.deltaY;
        e.preventDefault();
      }
    }, { passive: false });
  }

  /* ---------- Layout ---------- */

  measure() {
    const w = this.r.stage.clientWidth || 362;
    const h = this.r.stage.clientHeight || 424;
    const { month } = this.r;
    this.m = {
      w,
      h,
      f: clamp(0.4, Math.min((h - 18) / 406, w / 320), 1.3), // how large plants stand, 1 being the card they were drawn for
      c: Math.min(w, h * 1.3), // the width a row of them may spread over
      floor: Math.round(clamp(18, h * 0.062, 34)),
      under: month.parentElement.offsetTop + month.offsetTop + month.offsetHeight + 4, // clear of the title and the button
      tight: h < 264 || w < 340,
      shown: h < 264 ? 4 : 8, // plants standing at once; past that the last place says how many more
    };
    this.r.stage.style.setProperty('--nu', `${Math.round(clamp(104, h * 0.5, 270))}px`);
  }

  resize() {
    const { w, h } = this.m;
    this.measure();
    if (w === this.m.w && h === this.m.h) return;
    this.el.classList.add('still');
    for (const el of this.standing.values()) el.remove();
    this.standing.clear();
    if (this.near && this.cutShown) this.showCut(this.cur());
    this.paint();
    this.toDay(this.day, 'auto');
    requestAnimationFrame(() => requestAnimationFrame(() => this.el.classList.remove('still')));
  }

  // Where the i-th of n plants stands, and how large next to standing alone.
  slot(i, order, n) {
    const { w, h, c, f, floor, under, tight } = this.m;
    if (n === 1) {
      const { kind } = order[0];
      const s = Math.min(1, (h - floor - under) / (tallness(kind) * f));
      const x = Math.min(w * 0.19, 128);
      return { x: tight ? clamp(x, w / 2 - 14 - rightward(kind) * f * s, 128) : x, y: 0, s };
    }
    if (n <= 4) {
      const x = { 2: [-0.12, 0.28], 3: [-0.31, 0.005, 0.31], 4: [-0.343, -0.122, 0.116, 0.343] }[n][i];
      return { x: x * c, y: 0, s: [0.74, 0.6, 0.5][n - 2] };
    }
    // Two shelves. The upper one may only reach as high as the date, however short the phone.
    const top = Math.floor(n / 2);
    const up = i < top;
    const [k, of] = up ? [i, top] : [i - top, n - top];
    const tallest = Math.max(1, ...(up ? order.slice(0, top) : order.slice(top)).map((it) => tallness(it.kind)));
    const room = up ? h * 0.59 - floor - 78 : h * 0.41 - 16;
    return { x: ((k + 0.5) / of - 0.5) * c * 0.94, y: up ? h * 0.41 : 0, s: Math.min(n > 6 ? 0.4 : 0.48, room / (tallest * f * 1.16)) };
  }

  // On a day nobody stands on, the next plant looks in from the right: later days are that way, and it comes
  // a little further in with each day that passes.
  aside(it) {
    const { w, h, f, floor, under } = this.m;
    const s = Math.min(1, (h - floor - under) / (tallness(it.kind) * f));
    const left = leftward(it.kind) * f * s;
    const seen = (left + rightward(it.kind) * f * s) * clamp(0.44, 0.72 - 0.05 * (it.day - this.day), 0.67);
    return { x: w / 2 + left - Math.max(seen, 46), y: 0, s };
  }

  /* ---------- Painting ---------- */

  paint() {
    this.stripOf();
    const today = this.day === 0;
    const date = addDays(this.today, this.day);
    const { near } = this;
    const here = near ? [this.cur()] : this.here();
    const next = here.length ? undefined : this.next();
    const { name, date: when, month, notnow, ask, two, side, strip } = this.r;
    this.el.dataset.mode = this.mode;
    this.el.classList.toggle('near', near);
    name.textContent = weekday(date);
    when.textContent = today ? `Today, ${monthDay(date)}` : date.getFullYear() === this.today.getFullYear() ? monthDay(date) : `${monthDay(date)}, ${date.getFullYear()}`;
    ask.inert = !near;
    two.inert = this.mode === 'after';
    strip.inert = side.inert = near;
    month.inert = near;
    notnow.inert = this.mode !== 'ask';
    // The answer stays marked while the question fades away.
    if (near) this.el.dataset.answered = this.mode === 'after' ? this.said.result : '';
    const standing = Math.min(here.length, this.m.shown);
    this.el.classList.toggle('some', standing > 1 && standing < 5);
    this.el.classList.toggle('crowd', standing > 4);
    this.reelTo(this.day);
    this.stand(here, next);
    this.speak(here, next);
    this.on.painted?.(this);
  }

  reelTo(day) {
    const { reel } = this.r;
    const from = this.reelAt ?? day;
    // Only the numbers it passes exist, so a phone never holds a whole month of giant digits.
    for (let i = Math.max(0, Math.min(from, day) - 1); i <= Math.min(this.n - 1, Math.max(from, day) + 1); i++) {
      if (this.nums.has(i)) continue;
      const el = document.createElement('b');
      const n = addDays(this.today, i).getDate();
      el.textContent = n;
      el.className = n > 9 ? 'two' : '';
      el.style.setProperty('--i', i);
      reel.append(el);
      this.nums.set(i, el);
    }
    reel.style.setProperty('--day', day);
    this.reelAt = day;
    clearTimeout(this.reelTimer);
    this.reelTimer = setTimeout(() => {
      for (const [i, el] of this.nums) {
        if (Math.abs(i - this.day) > 1) {
          el.remove();
          this.nums.delete(i);
        }
      }
    }, 1600);
  }

  // The plants standing on this day, or, if there are none, the next one looking in.
  stand(all, next) {
    const { floor, more, ledge, bare } = this.r;
    const { w, h, f, shown } = this.m;
    const { near } = this;
    const cur = this.cur();
    const n = Math.min(all.length, shown);
    const extra = all.length > shown ? all.length - shown + 1 : 0;
    let here = all.slice(0, extra ? shown - 1 : shown);
    if (cur && !here.includes(cur)) here = [...here.slice(0, -1), cur];
    const order = next ? [next] : [...here].sort((a, b) => STANDS[a.kind].tall - STANDS[b.kind].tall);
    for (const [id, el] of this.standing) {
      if (order.some((i) => i.id === id) || el.leaving) continue;
      // It leaves towards the day it now belongs to.
      const day = this.items.find((i) => i.id === id)?.day ?? this.day - this.came;
      const off = (day > this.day ? 1 : -1) * (w / 2 + 160);
      el.leaving = true;
      el.style.transform = `translate3d(${off}px, ${el.dataset.y}px, 0) scale(${el.dataset.k})`;
      this.follow(id, off, el.dataset.y, el.dataset.k);
      el.style.opacity = 0;
      el.inert = true;
      this.standing.delete(id);
      setTimeout(() => el.remove(), 900);
    }
    order.forEach((it, i) => {
      const { x, y, s } = next ? this.aside(it) : this.slot(i, order, n);
      const on = it.id === cur?.id;
      const big = STANDS[it.kind].big * f;
      let el = this.standing.get(it.id);
      const fresh = !el || el.dataset.kind !== it.kind;
      if (fresh) {
        el?.remove();
        el = document.createElement('div');
        el.className = 'plant';
        el.dataset.kind = it.kind;
        el.innerHTML = `<div class="hopper">${figure(it.kind, big)}</div><i class="mark" style="bottom:${Math.round(-lift(it.kind, big) - 22)}px"></i><button type="button" class="hit" data-stand="${esc(it.id)}"></button>`;
        this.standing.set(it.id, el);
        el.style.opacity = 0;
        el.style.transform = this.first ? `translate3d(${x}px, 24px, 0) scale(${s})` : `translate3d(${(next ? 1 : this.came) * (w / 2 + 160)}px, 0, 0) scale(${s})`;
        floor.append(el);
        el.getBoundingClientRect(); // so it starts from there
      }
      let k = s * (n > 1 ? (on ? (n > 4 ? 1.16 : 1.07) : 0.92) : 1);
      let up = this.m.floor + y + lift(it.kind, big * k);
      let side = x;
      let seen = 1;
      if (near) {
        if (on) {
          const z = this.zoom(it);
          k = z.z / big;
          up = z.foot;
          side = 0;
        } else seen = 0;
      }
      el.dataset.y = -up;
      el.dataset.k = k;
      el.style.transform = `translate3d(${side.toFixed(1)}px, ${(-up).toFixed(1)}px, 0) scale(${k.toFixed(4)})`;
      if (!near) this.follow(it.id, side, -up, k);
      el.style.opacity = seen;
      el.style.zIndex = on ? 9 : 1 + i;
      el.style.transitionDelay = this.first ? `${i * 70}ms` : '';
      el.classList.toggle('cutaway', near && on && this.cutShown);
      el.classList.toggle('on', on && n > 1 && !near);
      const hit = el.lastElementChild;
      hit.inert = near;
      hit.style.height = `${h}px`;
      if (n > 1) hit.setAttribute('aria-pressed', on);
      else hit.removeAttribute('aria-pressed');
      hit.setAttribute('aria-label', next ? `${it.plant.name}, ${onDay(addDays(this.today, it.day), this.today)}` : n > 1 && !on ? it.plant.name : `${it.plant.name}, open`);
    });
    ledge.style.opacity = n > 4 && !near ? 1 : 0;
    ledge.style.bottom = `${this.m.floor + h * 0.41 - 9}px`;
    more.hidden = !extra || near;
    if (extra) {
      const { x } = this.slot(shown - 1, order, n);
      more.textContent = `+${extra}`;
      more.setAttribute('aria-label', `${extra} more on this day. See all your plants`);
      more.style.left = `calc(50% + ${Math.round(x)}px)`;
      more.style.bottom = `${this.m.floor + 6}px`;
    }
    // Before the first plant there's an empty pot waiting.
    const empty = this.loaded && !this.items.length;
    if (empty) bare.innerHTML = `<span class="member" style="left:${Math.min(w * 0.19, 128)}px;bottom:${this.m.floor + 4}px">${emptyPot(0.92 * f)}</span>`;
    bare.classList.toggle('in', empty);
    if (order.length || this.loaded) this.first = false;
    // Have the soil pictures ready for whoever is likely to be checked next.
    if (cur && this.day === 0 && !near) ready([`${cur.kind}-dry`, `${cur.kind}-moist`]);
  }

  // How close the check goes: the pot fills about half the card and never spills out of its sides.
  zoom(it) {
    const { w, h } = this.m;
    const [high, radius] = STANDS[it.kind].pot;
    const z = Math.min((h * 0.49) / (high * 146), (w * 0.68) / (radius * 280));
    // Trailing leaves are drawn to just under the floor, so those pots stand a little lower.
    return { z, foot: Math.min(h * 0.132, STANDS[it.kind].hang > 60 ? 27 * z : h) };
  }

  showCut(it) {
    const { cut } = this.r;
    const { z, foot } = this.zoom(it);
    const el = this.standing.get(it.id);
    const per = (STANDS[it.kind].big * this.m.f) / z;
    // It joins the plant where that is now, so the two move as one while they change places. Its first place has
    // to be written into it: a pot already on the page would have nowhere to travel from.
    let from = 'none';
    if (el && !calm()) {
      const now = new DOMMatrix(getComputedStyle(el).transform);
      from = `translate3d(${now.e}px, ${now.f + foot}px, 0) scale(${now.a * per})`;
    }
    cut.innerHTML = `<div class="cutaway-pot" data-id="${esc(it.id)}" data-foot="${foot}" data-per="${per}" style="bottom:${foot.toFixed(1)}px;transform:${from}">${cutOpen(it.kind, z, it.deep)}</div>`;
    cut.classList.remove('soaked');
    const pot = cut.firstElementChild;
    pot.getBoundingClientRect();
    pot.style.transform = '';
    cut.classList.add('in');
    this.cutShown = true;
    el?.classList.add('cutaway');
  }

  hideCut() {
    this.cutShown = false;
    this.r.cut.classList.remove('in');
  }

  // On the way out the pot goes where its plant goes, and fades.
  follow(id, x, y, k) {
    const pot = this.r.cut.firstElementChild;
    if (this.cutShown || pot?.dataset.id !== id) return;
    pot.style.transform = `translate3d(${x}px, ${Number(y) + Number(pot.dataset.foot)}px, 0) scale(${k * pot.dataset.per})`;
  }

  /* ---------- Days ---------- */

  stripOf() {
    const { beds, days, minis, pill, track } = this.r;
    const need = clamp(NEAR, Math.max(0, ...this.items.map((i) => i.day)) + 2, FAR);
    if (!this.n || need > this.n) {
      this.n = need;
      this.nums.forEach((el) => el.remove());
      this.nums.clear();
      this.reelAt = undefined;
      track.style.width = `${EDGE * 2 + this.n * STEP - (STEP - PILL)}px`;
      const at = (i) => `left:${EDGE + i * STEP}px`;
      const all = Array.from({ length: this.n }, (_, i) => addDays(this.today, i));
      beds.innerHTML = all.map((_, i) => `<i style="${at(i)}"></i>`).join('');
      days.innerHTML = all
        .map((d, i) => `<button type="button" data-day="${i}" style="${at(i)}"><span>${d.getDate() === 1 ? `<em>${monthName(d, 'short')}</em>` : weekday(d, 'short')}</span><b>${d.getDate()}</b></button>`)
        .join('');
      pill.style.left = `${EDGE + this.day * STEP}px`;
    }
    const by = new Map();
    for (const it of this.items) by.set(it.day, [...(by.get(it.day) ?? []), it]);
    [...days.children].forEach((b, i) => {
      const on = i === this.day;
      const names = (by.get(i) ?? []).map((it) => it.plant.name);
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on);
      b.tabIndex = on ? 0 : -1;
      b.setAttribute('aria-label', [i === 0 ? 'Today' : null, fullDay(addDays(this.today, i)), ...names].filter(Boolean).join(', '));
      const extra = names.length - 3;
      let count = b.querySelector('i');
      if (extra > 0 && !count) b.append((count = document.createElement('i')));
      if (count) count.textContent = extra > 0 ? `+${extra}` : '';
    });
    for (const [id, el] of this.minis) {
      if (this.items.some((i) => i.id === id)) continue;
      el.remove();
      this.minis.delete(id);
    }
    for (const it of this.items) {
      let el = this.minis.get(it.id);
      if (!el || el.dataset.kind !== it.kind) {
        el?.remove();
        el = document.createElement('span');
        el.className = 'mini';
        el.dataset.kind = it.kind;
        el.innerHTML = `<i>${standing(it.kind, STANDS[it.kind].big * 0.16, { shade: false, block: false })}</i>`;
        minis.append(el);
        this.minis.set(it.id, el);
      }
      const mates = by.get(it.day);
      const i = mates.indexOf(it);
      const n = Math.min(mates.length, 3);
      const dx = [[0], [-11, 11], [-14, 0, 14]][n - 1][i] ?? 0;
      const k = [1, 0.74, 0.56][n - 1];
      el.style.left = `${EDGE + Math.min(it.day, this.n - 1) * STEP + PILL / 2}px`; // never past the end, or the strip would scroll into nothing
      el.style.transform = `translateX(${dx}px) scale(${k})`;
      el.style.opacity = i > 2 || it.day >= this.n ? 0 : 1;
    }
  }

  /* ---------- Words and the one button ---------- */

  speak(here, next) {
    const { head, sub, act, q, how } = this.r;
    const cur = this.cur();
    const today = this.day === 0;
    const n = here.length;
    const when = (it) => onDay(addDays(this.today, it.day), this.today); // "on Sunday"
    let title = '';
    let text = '';
    let doing = null; // [label, what it does, is it the main thing]
    if (this.near) {
      if (this.mode === 'after') {
        q.textContent = this.said.result === 'watered' ? 'Watered.' : 'Still moist, so you left it.';
        how.textContent = `${this.said.result === 'watered' ? 'Tip out the saucer. ' : ''}${this.said.again}`;
      } else if (cur.deep) {
        q.textContent = 'Push a wooden stick all the way in. How does it come out?';
        how.textContent = 'If it’s dry all the way, water it until some runs out. Then press Dry.';
      } else {
        q.textContent = 'Push a finger in to the first knuckle. How does it feel?';
        how.textContent = `If it’s dry, water it until some runs out of the bottom. Then press Dry.${cur.known ? '' : ' Thick leaves or spines? Wait until the whole pot is dry.'}`;
      }
      return;
    }
    if (this.said) {
      title = this.said.result === 'watered' ? 'Watered.' : 'Still moist, so you left it.';
      text = this.said.again;
    } else if (this.error && !this.loaded) {
      title = 'Your plants didn’t load';
      text = this.error;
      doing = ['Try again', () => this.on.retry(), true];
    } else if (!this.loaded) {
      text = this.slow ? 'Getting your plants.' : '';
    } else if (!this.items.length) {
      title = this.away ? 'No plants on your week' : 'No plants yet';
      text = this.away ? 'The ones you archived are under Plants.' : 'Add one and it will stand on the day you next feel its soil.';
      doing = [this.away ? 'Add a plant' : 'Add your first plant', () => this.on.add(), true];
    } else if (cur) {
      title = cur.plant.name;
      if (this.news?.id === cur.id) text = this.news.text;
      else if (n > 1 && !this.sel) text = today ? `${n} plants today. Tap one, or start with this.` : `${n} plants on this day.`;
      else if (today) text = dueText(cur.plant, cur.status, cur.mine, this.today, cur.before);
      else text = `${cur.plant.room ? `${cur.plant.room}, ${every(cur.plant.check_interval_days)}` : `Checked ${every(cur.plant.check_interval_days)}`}.`;
      doing = [today ? 'Check the soil' : 'Check it now', () => this.on.ask(cur.id), today];
    } else {
      const soonest = next ?? this.next(-1); // on a day past them all, say when the first one comes
      const mates = this.here(soonest.day).length;
      const checked = this.items.some((i) => i.mine[0] && daysBetween(new Date(i.mine[0].checked_at), this.today) === 0);
      title = today ? (checked ? 'Done for today' : 'Nothing to do today') : `Nothing ${onDay(addDays(this.today, this.day), this.today)}`;
      text = `${mates > 1 ? `${mates} plants are` : `${soonest.plant.name} is`} next, ${when(soonest)}.`;
      doing = !today
        ? ['Back to today', () => this.goDay(0), false]
        : next.day < this.n
          ? [`Go to ${when(next).replace(/^on /, '')}`, () => this.goDay(next.day), false]
          : null;
    }
    if (head.textContent !== title) head.textContent = title;
    if (sub.textContent !== text) sub.textContent = text;
    this.doing = this.mode === 'idle' ? doing?.[1] : null;
    const label = this.doing ? doing[0] : null;
    if (label && this.acting && label !== this.acting) this.actAt = Date.now(); // it turned into another button under the finger
    this.acting = label;
    act.classList.toggle('off', !this.doing);
    act.inert = !this.doing;
    if (doing) {
      act.textContent = doing[0];
      act.classList.toggle('main', doing[2]);
    }
  }
}
