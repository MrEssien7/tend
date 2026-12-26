// What a tag says about looking after a plant: when to water it, where it wants to stand, and whether
// it's safe around cats and dogs. Pure: no DOM, no storage, so the page, the printed tag, the tests
// and the server share it.
//
// Every line comes from the source next to it, checked on December 26, 2026. Before adding a plant,
// find a source for each line, and leave out what you can't find. A plant that isn't here gets the
// careful version at the bottom. The order matters: the first match wins, so dangerous plants and
// look-alikes come before the kinds they could be mistaken for. Anything called a lily that isn't one
// of the harmless kinds gets the warning, however it's spelled.

const SOURCES = {
  wvu: ['West Virginia University Extension', 'https://extension.wvu.edu/lawn-gardening-pests/indoor-plants/common-houseplant-care'],
  osu: ['Oregon State University Extension', 'https://extension.oregonstate.edu/es/node/135096/printable/print'],
  wsu: ['Washington State University Extension', 'https://extension.wsu.edu/jefferson/mg-home/tip-sheet-15-houseplants/'],
  ncsu: ['NC State Extension', 'https://plants.ces.ncsu.edu/plants/tradescantia/common-name/inch-plant'],
  aspca: ['the ASPCA', 'https://www.aspca.org/pet-care/animal-poison-control/cats-plant-list'],
  aspcaNews: ['the ASPCA', 'https://www.aspca.org/news/these-houseplants-can-cause-trouble-your-pets'],
  aspcaSago: ['the ASPCA', 'https://aspca.org/node/64145'],
  clemson: ['Clemson Extension', 'https://hgic.clemson.edu/pet-owners-beware-11-poisonous-houseplants-to-avoid/'],
  mass: ['the Massachusetts Animal Fund', 'https://www.mass.gov/doc/pet-safe-plants-brochure-2021/download'],
  fda: ['the FDA', 'https://www.fda.gov/AnimalVeterinary/ResourcesforYou/AnimalHealthLiteracy/ucm206751.htm'],
};

const WATER = {
  inch: 'when the first inch is dry',
  pot: 'when the whole pot is dry',
  top: 'when the top feels dry',
};
const LIGHT = {
  bright: 'bright, but no direct sun',
  sun: 'the sunniest window you have',
  medium: 'good daylight, but no direct sun',
  dim: 'almost any room, even a dim one',
};
const PETS = {
  no: 'not safe for cats or dogs',
  yes: 'not poisonous to cats or dogs',
  cat: 'can kill a cat, even its pollen',
  both: 'can kill a cat or a dog',
  lily: 'some lilies can kill a cat, so keep cats away',
  spines: 'keep them away from the spines',
  some: 'some kinds are poisonous, so keep it out of reach',
  unknown: 'we haven’t checked this one, so keep it out of reach',
};

// [id, what it matches, a name for its tag, water, light, pets, sources in that order]
const PLANTS = [
  ['lily', /\b(easter|tiger|asiatic|oriental|stargazer|casa ?blanca|japanese|rubrum|wood|western|red|trumpet|madonna|day)[ -]?lill?(y|ies)\b|\bstar ?gazers?\b|\bcasa ?blanca\b|\blilium\b|hemerocallis/i, 'Lily', 'inch', '', 'cat', 'wvu fda'],
  ['sago', /\bsago\b|\bcycas\b|\bcycad/i, 'Sago palm', 'inch', '', 'both', 'wvu aspcaSago'],
  ['euphorbia', /euphorbia(?! pulcherrima)|pencil (cactus|tree|plant)|crown of thorns|african milk/i, 'Euphorbia', 'pot', '', 'unknown', 'wvu'],
  ['peperomia', /peperomia|(baby|american) rubber ?plant/i, 'Peperomia', 'inch', 'bright', 'yes', 'wvu osu mass'],
  ['peacelily', /peace[ -]?lill?(y|ies)|spathiphyllum/i, 'Peace lily', 'inch', 'dim', 'no', 'wvu osu clemson'],
  ['holiday', /(christmas|thanksgiving|easter|holiday) cact(us|i)|schlumbergera/i, 'Christmas cactus', 'inch', '', 'yes', 'wvu mass'],
  ['monstera', /monstera|swiss cheese|split.?leaf philodendron|cut.?leaf philodendron/i, 'Monstera', 'inch', 'bright', 'no', 'wvu aspcaNews'],
  ['philodendron', /philodendron/i, 'Philodendron', 'inch', 'medium', 'no', 'wvu clemson'],
  ['zz', /\bzz\b|zamioculcas/i, 'ZZ plant', 'pot', 'dim', 'no', 'wsu aspcaNews'],
  ['jade', /\bjade\b(?! (pothos|satin))|crassula/i, 'Jade plant', 'pot', 'sun', 'no', 'wvu clemson'],
  ['fern', /boston fern|nephrolepis/i, 'Boston fern', 'top', 'medium', 'yes', 'wsu osu mass'],
  ['violet', /african violet|saintpaulia/i, 'African violet', 'inch', 'medium', 'yes', 'wvu osu mass'],
  ['pothos', /pothos|epipremnum|scindapsus|devil.?s ivy/i, 'Pothos', 'inch', 'bright', 'no', 'wvu clemson'],
  ['spider', /\bspider\b(?! (lily|mum))|chlorophytum|airplane plant/i, 'Spider plant', 'inch', 'bright', 'yes', 'wvu osu mass'],
  ['snake', /\bsnake\b|sansevieria|trifasciata|mother.in.law/i, 'Snake plant', 'pot', 'dim', 'no', 'wvu osu clemson'],
  ['dracaena', /dracaena|corn plant|dragon tree|lucky bamboo/i, 'Dracaena', 'inch', 'dim', 'no', 'wvu osu clemson'],
  ['trad', /tradescantia|wandering|inch plant|zebrina|nanouk/i, 'Tradescantia', 'inch', 'bright', 'no', 'wvu ncsu aspca'],
  ['anthurium', /anthurium|flamingo[ -]?(flower|lill?y|plant)|laceleaf/i, 'Anthurium', 'inch', 'bright', 'no', 'wvu osu clemson'],
  ['ficus', /rubber (plant|tree|fig)|elastica|\bficus\b|weeping fig|fiddle.?leaf/i, 'Rubber plant', 'inch', 'bright', 'no', 'wvu osu'],
  ['aloe', /\baloe\b/i, 'Aloe', 'pot', 'sun', 'no', 'wvu clemson'],
  ['echeveria', /echeveria|burro.?s tail|donkey.?s tail/i, 'Echeveria', 'pot', 'sun', 'yes', 'wvu mass'],
  ['cactus', /cact(us|i)\b|opuntia|prickly pear|mammillaria|echinopsis/i, 'Cactus', 'pot', 'sun', 'spines', 'wvu'],
  ['succulent', /succulent|agave|haworthia|gasteria|houseleek|sempervivum|string of (pearls|hearts|bananas)|kalanchoe/i, 'Succulent', 'pot', 'sun', 'some', 'wvu clemson'],
  ['somelily', /lill?(y|ies)\b/i, '', 'inch', '', 'lily', 'wvu fda'],
];
const OTHER = ['other', null, '', 'inch', '', 'unknown', 'wvu'];

// The entry for a plant, from its kind or its name. The kind counts first, as with the drawings.
export function careIdOf({ species, name } = {}) {
  const hit = (text) => (text ? PLANTS.find(([, like]) => like.test(text)) : undefined);
  return (hit(species) ?? hit(name) ?? OTHER)[0];
}

export function careById(id) {
  const [known, , title, water, light, pets, from] = PLANTS.find((p) => p[0] === id) ?? OTHER;
  return {
    id: known,
    title,
    water: WATER[water],
    light: LIGHT[light] ?? null,
    pets: PETS[pets],
    danger: ['cat', 'both', 'lily'].includes(pets),
    sources: from.split(' ').map((k) => SOURCES[k]),
  };
}

export const careOf = (plant) => careById(careIdOf(plant));
export const CARE_IDS = PLANTS.map((p) => p[0]);
