// Which drawing stands for a plant. Tend has no photos, so it goes by what you wrote: the kind first, then
// the name. Only a true match counts: a plant that merely looks like one of these gets the plain leafy
// drawing, because the form shows the match by name. Pure: no DOM, no storage.

const HOLIDAY = /christmas|thanksgiving|easter|holiday/i; // these "cacti" are jungle plants that like it moister

export const KINDS = [
  { id: 'leafy', name: 'Something else', like: null },
  { id: 'pothos', name: 'Pothos', like: /pothos|epipremnum|devil.?s ivy/i },
  { id: 'spider', name: 'Spider plant', like: /\bspider\b(?! (lily|mum))|chlorophytum|airplane plant/i },
  { id: 'snake', name: 'Snake plant', like: /\bsnake\b|sansevieria|trifasciata|mother.in.law/i },
  { id: 'trad', name: 'Tradescantia', like: /tradescantia|wandering|inch plant|zebrina|nanouk/i },
  { id: 'anthurium', name: 'Anthurium', like: /anthurium|flamingo flower|laceleaf/i },
  { id: 'ficus', name: 'Rubber plant', like: /rubber (plant|tree|fig)|elastica/i },
  { id: 'aloe', name: 'Succulent', like: /aloe|agave|haworthia|gasteria|echeveria|succulent|houseleek|sempervivum/i },
  { id: 'cactus', name: 'Cactus', like: /cact(us|i)\b|opuntia|prickly pear|mammillaria|echinopsis/i, unless: HOLIDAY },
];

const named = (text) => (text ? KINDS.find((k) => k.like?.test(text) && !k.unless?.test(text)) : undefined);

// The id of the drawing for a plant: 'pothos', 'spider', …, or 'leafy' when nothing matches.
export function lookOf({ species, name } = {}) {
  return (named(species) ?? named(name))?.id ?? 'leafy';
}

// False for a plant whose kind nobody has said, so Tend can't tell how dry its pot should get.
export const isKnown = ({ species, name } = {}) => Boolean(species?.trim() || named(name) || HOLIDAY.test(name ?? ''));

// Plants that store water want the whole pot dry before the next drink, so you feel deeper than usual.
const THIRSTLESS = /snake|sansevieria|trifasciata|mother.in.law|aloe|agave|haworthia|gasteria|echeveria|succulent|houseleek|sempervivum|cact(us|i)\b|opuntia|prickly pear|mammillaria|echinopsis|\bjade\b(?! (pothos|satin))|crassula|\bzz\b|zamioculcas|euphorbia(?! pulcherrima)|string of (pearls|hearts|bananas)/i;

export function feelsDeep({ species, name } = {}) {
  const text = `${species ?? ''} ${name ?? ''}`;
  return THIRSTLESS.test(text) && !HOLIDAY.test(text);
}
