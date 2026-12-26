// The drawn plants. Every drawing shares one frame, measured in units from the foot of its pot, so any
// plant can stand anywhere at any size. src/plants/sizes.json says how big each one is and where it sits.
import sizes from '../plants/sizes.json';

const files = import.meta.glob('../plants/*.webp', { eager: true, query: '?url', import: 'default' });
export const file = (name) => files[`../plants/${name}.webp`];

// big:  how large it stands when it has the card to itself
// hang: how far its leaves trail below the pot; those plants get a block to stand on
// pot:  height and radius of the pot, for the cut-open view
// tall: small ones stand on the left, so the date behind them stays readable
export const STANDS = {
  pothos: { big: 0.74, hang: 123, pot: [0.92, 0.5], tall: 3 },
  spider: { big: 0.68, hang: 118, pot: [0.86, 0.5], tall: 1 },
  snake: { big: 0.76, hang: 0, pot: [0.8, 0.48], tall: 7 },
  trad: { big: 1.0, hang: 14, pot: [0.8, 0.44], tall: 0 },
  anthurium: { big: 0.765, hang: 0, pot: [0.82, 0.5], tall: 8 },
  ficus: { big: 0.74, hang: 0, pot: [0.84, 0.5], tall: 6 },
  aloe: { big: 1.02, hang: 0, pot: [0.62, 0.56], tall: 2 },
  cactus: { big: 0.98, hang: 0, pot: [0.62, 0.47], tall: 4 },
  leafy: { big: 0.92, hang: 0, pot: [0.82, 0.5], tall: 5 },
};

// At its big size: how tall a plant stands, block and all, and how far it reaches either side of its pot.
export const tallness = (kind) => (sizes[kind][1] + sizes[kind][3] + STANDS[kind].hang) * STANDS[kind].big;
export const rightward = (kind) => (sizes[kind][0] + sizes[kind][2]) * STANDS[kind].big;
export const leftward = (kind) => -sizes[kind][2] * STANDS[kind].big;

const px = (n) => `${Math.round(n * 10) / 10}px`;
export const box = ([w, h, x, y], s) => `left:${px(x * s)};bottom:${px(y * s)};width:${px(w * s)};height:${px(h * s)}`;

// How high the pot sits above the floor at this size.
export const lift = (kind, s) => STANDS[kind].hang * s;

// One plant at size s, drawn around the foot of its pot. The parent is a point; lift() it off the floor.
// `shared` is the plant's id where its picture travels from one screen to the next.
export function figure(kind, s, { shade = true, block = true, size = s > 0.52 ? '' : s > 0.2 ? '-m' : '-t', shared = '' } = {}) {
  const { hang } = STANDS[kind];
  const stands = hang > 60;
  const floor = stands || !shade ? -hang : 0;
  return `${shade ? `<i class="shade" style="${box([244, 40, -122, floor - 19], s)}"></i>` : ''}${
    block && stands ? `<i class="block" style="${box([142, hang, -71, -hang], s)};border-radius:${px(18 * s)} ${px(18 * s)} ${px(5 * s)} ${px(5 * s)}"></i>` : ''
  }<img alt="" ${shared ? `data-shared="${shared}"` : ''} src="${file(kind + size)}" style="${box(sizes[kind], s)}" draggable="false" />`;
}

// A plant standing on the floor of its parent at a given size, for shelves, pills and calendar days.
export const standing = (kind, s, opts) => `<span class="fig" style="bottom:${px(lift(kind, s))}">${figure(kind, s, opts)}</span>`;

export const emptyPot = (s, shade = true) => `<span class="fig">${shade ? `<i class="shade" style="${box([244, 40, -122, -19], s)}"></i>` : ''}<img alt="" src="${file('empty')}" style="${box(sizes.empty, s)}" draggable="false" /></span>`;

// The same plant with its pot cut open, at size z, and what you feel its soil with: a finger in to the first
// joint, or for `deep` plants a wooden stick all the way down.
export function cutOpen(kind, z, deep) {
  const [high, radius] = STANDS[kind].pot;
  const cut = sizes[`${kind}-cut`];
  const half = (radius - 0.052) * 140; // from the middle of the pot to its wall
  const soilTop = 14 + (high - 0.085) * 146;
  const [pw, ph, px_, py] = sizes[deep ? 'stick' : 'finger'];
  const probe = deep ? [pw, ph, px_ - half + 9, py] : [pw, ph, px_ - Math.min(41, half - 17), py + soilTop];
  // Where water starts and stops as it soaks in, as a share of the picture from its top edge.
  const [, h, , y] = cut;
  const from = Math.min(100, ((soilTop + 4 - y) / h) * 100);
  const to = Math.max(0, ((8 - y) / h) * 100);
  const img = (cls, name) => `<img class="${cls}" alt="" src="${file(`${kind}-${name}`)}" style="${box(cut, z)}" draggable="false" />`;
  return `<i class="shade" style="${box([300, 46, -150, -20], z)}"></i>
    ${img('c-dry', 'dry')}${img('c-moist', 'moist')}
    <img class="c-soak" alt="" src="${file(`${kind}-moist`)}" style="${box(cut, z)};--from:${from.toFixed(1)}%;--to:${to.toFixed(1)}%" draggable="false" />
    <svg class="saucer" viewBox="0 0 176 22" aria-hidden="true" style="${box([176, 22, -88, 3], z)}"><path d="M10 3 16 16q1 3 4 3h136q3 0 4-3l6-13h-7l-5 9H22l-5-9z" fill="#c07f58"/><path class="puddle" d="M22 11.5h132l1.500-2.500h-135z" fill="#a9cbd9"/></svg>
    <img class="probe" alt="" src="${file(deep ? 'stick' : 'finger')}" style="${box(probe, z)}" draggable="false" />`;
}

// Fetch pictures before they're needed, so nothing pops in half way through a movement. True if they all came.
const fetched = new Map();
export const ready = (names) =>
  Promise.all(
    names.map((n) => {
      if (!fetched.has(n)) {
        const im = new Image();
        im.src = file(n);
        fetched.set(n, im.decode().then(() => true, () => fetched.delete(n) && false)); // try again next time
      }
      return fetched.get(n);
    }),
  ).then((all) => all.every(Boolean));
