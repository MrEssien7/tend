// The strip above the demo that switches between situations. Not part of the app.
import { enter } from './auth.js';
import { FIRST_CARD, cards, setScene } from './store.js';
import { strip } from './strip.js';
import './bar.css';

// [scene, title, what to try, where it starts]
const SCENES = [
  ['new', 'You saw a video', 'You typed in the address. Try it from there.', { signedIn: false }, 'none'],
  ['card', 'You’re handed a plant', 'You scanned the card that came with it. No account yet.', { signedIn: false, hash: `#/c/${FIRST_CARD}` }],
  ['tag', 'You scan a pot’s tag', 'What anyone sees. No account needed.', { signedIn: false, hash: '#/t/p7tq4kma' }],
  ['lily', 'A tag with a warning', 'An Easter lily can kill a cat.', { signedIn: false, hash: '#/t/e9wnx3rd' }],
  ['give', 'You give a plant away', 'Make a tag or a card. Then be the person who scans it.', { hash: '#/plant/demo-7' }, 'due'],
  ['one', 'One plant, nothing due', 'What yours looks like today.'],
  ['due', 'One plant is due', 'Five plants. Check the soil and watch it move.'],
  ['three', 'Three on the same day', 'One is late, one is new.'],
  ['many', 'Sixteen plants', 'Ten of them on one day.'],
  ['none', 'Your first day', 'No plants yet.'],
  ['out', 'Signed out', 'Type any address. The code shows up here.', { signedIn: false }],
];
let now = 'new';
const bar = document.createElement('div');
bar.id = 'demo';
bar.innerHTML = `<button type="button" data-open aria-expanded="false"></button><button type="button" data-again>Start again</button>
  <div class="menu" hidden><p>The real app, with made-up plants. Nothing is saved or sent.</p>${SCENES.map(([k, t, d]) => `<button type="button" data-scene="${k}"><b>${t}</b><span>${d}</span></button>`).join('')}</div>`;
document.body.prepend(bar);
const [open, again, menu] = bar.children;
const shut = () => {
  menu.hidden = true;
  open.setAttribute('aria-expanded', false);
};
const start = (k) => {
  const [, title, , where, store] = SCENES.find((s) => s[0] === k);
  now = k;
  open.textContent = title;
  shut();
  mail.hidden = scan.hidden = true;
  enter(store ?? k, where);
};
open.addEventListener('click', () => {
  menu.hidden = !menu.hidden;
  open.setAttribute('aria-expanded', !menu.hidden);
});
again.addEventListener('click', () => start(now));
menu.addEventListener('click', (e) => {
  const b = e.target.closest('[data-scene]');
  if (b) start(b.dataset.scene);
});
document.addEventListener('click', (e) => bar.contains(e.target) || shut());

/* An email that would have arrived on your phone. */
const mail = document.createElement('div');
mail.className = 'demo-mail';
mail.hidden = true;
document.body.append(mail);
globalThis.demoMail = (to, code) => {
  mail.innerHTML = `<small>Email to <i></i></small><b>${code} is your Tend code</b><span>Type it into the page you came from. It works for one hour.</span>`;
  mail.querySelector('i').textContent = to;
  mail.hidden = false;
};
mail.addEventListener('click', () => (mail.hidden = true));

/* With a card on screen, you can go and be the person who scans it. */
const scan = document.createElement('button');
scan.type = 'button';
scan.className = 'demo-scan';
scan.textContent = 'Demo: scan it as the other person';
scan.hidden = true;
const newest = () => [...cards].filter(([, c]) => c.made && !c.used_at && !c.revoked_at).at(-1)?.[0];
setInterval(() => {
  const ticket = document.querySelector('[data-page="give"] .ticket');
  scan.hidden = !newest();
  if (ticket && !ticket.contains(scan)) ticket.append(scan);
}, 200);
scan.addEventListener('click', () => {
  const token = newest();
  const kept = cards.get(token);
  open.textContent = 'You’re handed a plant';
  enter('none', { signedIn: false, hash: `#/c/${token}` });
  setScene('none');
  cards.set(token, kept);
});

/* Printing isn't possible in here, so the paper shows on the screen instead. */
globalThis.print = () => {
  const rules = [...document.styleSheets].flatMap((s) => [...s.cssRules]).filter((r) => r.media?.mediaText === 'print').flatMap((r) => [...r.cssRules]);
  const sheet = document.createElement('div');
  sheet.className = 'demo-paper';
  sheet.innerHTML = `<style>${rules.map((r) => r.cssText).filter((t) => !/^@page|^html|not\(#paper\)/.test(t)).join('')}</style><p>This is what the printer gets, at its real size.</p>`;
  sheet.append(document.getElementById('paper'));
  sheet.addEventListener('click', () => {
    document.body.append(document.getElementById('paper'));
    sheet.remove();
  });
  document.body.append(sheet);
};

/* The page a visitor gets at /try. Leaving it brings you back to the front door. */
document.addEventListener('click', (e) => {
  if (e.target.closest('a[href="/#/join"]')) {
    e.preventDefault();
    document.querySelector('#try button').click();
    location.hash = '#/join';
    return;
  }
  if (!e.target.closest('a[href="/try"]')) return;
  e.preventDefault();
  bar.hidden = true;
  const done = strip({
    leave() {
      done();
      bar.hidden = false;
      start('new');
    },
  });
  enter('due');
}, true);

globalThis.demoStart = start;
start(new URLSearchParams(location.search).get('scene') ?? 'new');
