// Arriving with a card: see the plant, sign in if you have to, and it's on your week.
import { CARD_STOPS, cardPage, cardSheet } from './ui/tag.js';
import { messagePage } from './ui/pages.js';

const KEPT = 'tend-arriving';
const HOUR = 3600000;
export const AGAIN_AFTER = 40000; // the server won't send two codes closer together than this

// A phone may throw this page away while you're in your mail, so where you were is written down in this
// tab, until the code would have run out anyway. It goes when the tab does.
const kept = {
  read(card) {
    try {
      const k = JSON.parse(sessionStorage.getItem(KEPT));
      return k?.card === card && Date.now() - k.sentAt < HOUR ? k : null;
    } catch {
      return null;
    }
  },
  write(k) {
    try {
      if (k) sessionStorage.setItem(KEPT, JSON.stringify(k));
      else sessionStorage.removeItem(KEPT);
    } catch {}
  },
};

export class Arrival {
  // on: { api, enterCode(email, code), page, show(html), here(card) -> is that screen showing,
  //       me() -> the signed-in address or null, done(plantId), yours(plantId) }
  constructor(on) {
    this.on = on;
    this.card = null;
  }

  // Draws where you are with this card. Looks at the card first if it's a new one.
  async open(card) {
    if (this.card === card && this.step) return this.face && this.draw();
    const turn = (this.turn = (this.turn ?? 0) + 1);
    Object.assign(this, { card, face: null, step: 'look', email: '', digits: 8, error: '', sentAt: 0 });
    const slow = setTimeout(() => this.step === 'look' && this.show(messagePage('One moment', 'Looking at your card.', ' ')), 500);
    this.on.page.innerHTML = '<div class="page"></div>';
    let face;
    try {
      face = await this.on.api.lookAtCard(card);
    } catch (ex) {
      if (this.turn !== turn || !this.mine(card)) return;
      this.step = null;
      return this.show(messagePage('Your card didn’t load', ex.message, '<button type="button" class="act main press" data-look-again>Try again</button>'));
    } finally {
      clearTimeout(slow);
    }
    if (this.turn !== turn || !this.mine(card)) return; // asked again since, as somebody
    if (face.state !== 'ready') return this.stop(face.state, face.plant);
    this.face = face;
    const k = this.on.me() ? null : kept.read(card);
    if (k) Object.assign(this, k, { step: 'code' });
    else this.step = 'hello';
    this.draw();
  }

  // Somebody is signed in now, and it didn't happen here: this browser was remembered, or you did it in
  // another tab. The card may be one you used, and a code you're waiting for isn't needed any more.
  signedIn() {
    if (!this.card || this.step === 'taking') return;
    kept.write(null);
    if (this.face) return this.go('hello');
    const { card } = this;
    this.close();
    return this.open(card);
  }

  // Still about the same card. You may be reading something else for a moment, like the privacy page.
  mine(card) {
    return this.card === card;
  }

  show(html) {
    if (this.on.here(this.card)) this.on.show(html);
  }

  close() {
    this.card = null;
    this.step = null;
  }

  stop(state, plant) {
    kept.write(null);
    this.step = null;
    if (state === 'yours') return this.on.yours(plant);
    const [title, text] = CARD_STOPS[state] ?? CARD_STOPS.unknown;
    const me = this.on.me();
    if (state !== 'used') return this.show(messagePage(title, text, me ? '' : '<a class="act main press" href="#/how">How to check the soil</a>'));
    // It may have been you, in the camera app's own browser or with another address.
    if (me) return this.show(messagePage(title, `You’re signed in as ${me}, and the plant isn’t on this week. Did you use another address? ${text}`));
    this.show(messagePage(title, `Was it you? Sign in, and the plant is on your week. ${text}`, '<a class="act main press" href="#/">Sign in</a>'));
  }

  draw() {
    this.show(cardPage({ face: this.face }));
    this.paint(false);
  }

  // Only the white sheet changes from step to step; the tag stays where it is.
  paint(focus = true) {
    const root = this.on.page.querySelector('.arriving');
    if (!root) return;
    const sheet = root.querySelector('[data-sheet]');
    root.dataset.at = this.step;
    sheet.innerHTML = cardSheet({ step: this.step, face: this.face, email: this.email, digits: this.digits, error: this.error, me: this.on.me(), again: this.canAskAgain(), today: new Date() });
    sheet.firstElementChild.classList.toggle('new', focus);
    clearTimeout(this.timer);
    if (this.step === 'code' && !this.canAskAgain()) {
      this.timer = setTimeout(() => this.on.page.querySelector('[data-code="again"]')?.removeAttribute('disabled'), this.sentAt + AGAIN_AFTER - Date.now());
    }
    if (!focus) return;
    // With a keyboard at hand you can type at once. On a phone the keyboard would cover what you're reading.
    const field = sheet.querySelector('input');
    if (field && (this.error || matchMedia('(hover: hover)').matches)) field.focus({ preventScroll: true });
    else sheet.querySelector('h2')?.focus({ preventScroll: true });
    if (field) window.scrollTo({ top: 0 });
  }

  canAskAgain() {
    return Date.now() - this.sentAt >= AGAIN_AFTER;
  }

  go(step, error = '') {
    this.step = step;
    this.error = error;
    this.paint();
  }

  write() {
    kept.write({ card: this.card, email: this.email, digits: this.digits, sentAt: this.sentAt });
  }

  async ask(email) {
    this.email = email.trim();
    if (!this.email) return this.go('email', 'Type your email address first.');
    const { card } = this;
    try {
      const { digits } = await this.on.api.codeForCard(card, this.email);
      if (!this.mine(card)) return;
      Object.assign(this, { digits, sentAt: Date.now() });
    } catch (ex) {
      if (!this.mine(card)) return;
      if (ex.state) return this.stop(ex.state);
      // One is on its way already: that's where to go.
      if (ex.code !== 'soon') return this.go(this.step === 'code' ? 'code' : 'email', ex.message);
      this.sentAt ||= Date.now();
    }
    this.write();
    this.go('code');
  }

  async enter(code) {
    const { card } = this;
    if (code.length < this.digits) return this.go('code', `The code has ${this.digits} numbers.`);
    try {
      await this.on.enterCode(this.email, code);
    } catch (ex) {
      if (this.mine(card)) this.go('code', ex.message);
      return;
    }
    if (this.mine(card)) await this.take();
  }

  async take() {
    if (!this.on.me()) return this.go('email');
    const { card } = this;
    this.go('taking');
    let got;
    try {
      got = await this.on.api.takePlant(card);
    } catch (ex) {
      if (this.mine(card)) this.go('hello', ex.message);
      return;
    }
    if (!this.mine(card)) return;
    if (!got.plant) return this.stop(got.state);
    kept.write(null);
    this.close();
    await this.on.done(got.plant);
  }
}
