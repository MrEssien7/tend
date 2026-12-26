// Small pieces more than one screen uses.
export const chip = (href, label, extra = '') => `<a class="chip press" href="${href}" ${extra}>${label}</a>`;
export const BACK = '<svg width="10" height="17" viewBox="0 0 10 17" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8.500 1.500 1.500 8.500l7 7"/></svg>';
// To the screen you came from if there is one, otherwise to href.
export const back = (href, label) => `<a class="chip round press" href="${href}" data-back aria-label="${label}">${BACK}</a>`;
