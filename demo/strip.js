// The line on top while somebody tries Tend, and a word once they've done the one thing it's for.
import './strip.css';

export function strip({ leave }) {
  const top = document.createElement('div');
  top.id = 'try';
  top.innerHTML = '<p>Made-up plants. Nothing is saved.</p><button type="button">Leave</button>';
  const word = document.createElement('div');
  word.id = 'try-word';
  word.setAttribute('role', 'status');
  document.body.prepend(top, word);
  top.querySelector('button').addEventListener('click', leave);

  const week = document.getElementById('week');
  let answered = false;
  let timer = null;
  const seen = new MutationObserver(() => {
    if (week.dataset.mode === 'after') answered = true;
    clearTimeout(timer);
    // Not before the plant has landed on its new day, and not if the answer was taken back.
    if (answered && week.dataset.mode === 'idle') timer = setTimeout(tell, 1600);
    if (week.dataset.mode === 'ask') answered = false;
  });
  seen.observe(week, { attributes: true, attributeFilter: ['data-mode'] });
  function tell() {
    seen.disconnect();
    word.innerHTML = '<b>That’s all there is to it.</b><p>You feel the soil, and the plant moves to its next day. To use Tend with your own plants, you need the card that comes with one.</p><a href="/#/join">Hear when you can join</a><button type="button">Look around</button>';
    word.querySelector('button').addEventListener('click', () => word.replaceChildren());
  }
  return () => {
    clearTimeout(timer);
    seen.disconnect();
    top.remove();
    word.remove();
  };
}
