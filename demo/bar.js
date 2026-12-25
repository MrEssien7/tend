// The strip above the demo that switches between situations. Not part of the app.
import { enter } from './auth.js';
import './bar.css';

const SCENES = [
  ['one', 'One plant, nothing due', 'What yours looks like today.'],
  ['due', 'One plant is due', 'Five plants. Check the soil and watch it move.'],
  ['three', 'Three on the same day', 'One is late, one is new.'],
  ['many', 'Sixteen plants', 'Ten of them on one day.'],
  ['none', 'Your first day', 'No plants yet.'],
  ['out', 'Signed out', 'Type anything. It goes nowhere.'],
];
let now = 'one';
const bar = document.createElement('div');
bar.id = 'demo';
bar.innerHTML = `<button type="button" data-open aria-expanded="false"></button><button type="button" data-again>Start again</button>
  <div class="menu" hidden><p>The real app, with made-up plants. Nothing is saved.</p>${SCENES.map(([k, t, d]) => `<button type="button" data-scene="${k}"><b>${t}</b><span>${d}</span></button>`).join('')}</div>`;
document.body.prepend(bar);
const [open, again, menu] = bar.children;
const start = (k) => {
  now = k;
  open.textContent = SCENES.find((s) => s[0] === k)[1];
  shut();
  enter(k);
};
const shut = () => {
  menu.hidden = true;
  open.setAttribute('aria-expanded', false);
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
globalThis.demoStart = start;
start(new URLSearchParams(location.search).get('scene') ?? 'one');
