import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CARE_IDS, careById, careIdOf, careOf } from '../src/care.js';
import { KINDS, feelsDeep } from '../src/look.js';

const id = (name) => careIdOf({ name });

test('every kind the app draws has its own care facts, with a source for each line', () => {
  for (const { name } of KINDS.slice(1)) {
    const c = careOf({ species: name });
    assert.notEqual(c.id, 'other', name);
    assert.ok(c.water && c.light && c.pets, name);
  }
  for (const k of CARE_IDS) {
    for (const [who, url] of careById(k).sources) assert.ok(who && url.startsWith('https://'), k);
  }
});

test('plants that can kill a pet say so, and aren’t taken for a harmless one', () => {
  for (const n of ['Easter lily', 'Tiger lilies', 'Stargazer lily', 'Daylily', 'Lilium regale']) assert.equal(id(n), 'lily', n);
  assert.match(careOf({ name: 'Easter lily' }).pets, /kill a cat/);
  assert.match(careOf({ name: 'Sago palm' }).pets, /kill a cat or a dog/);
  assert.ok(careOf({ name: 'Easter lily' }).danger && careOf({ name: 'Sago palm' }).danger);
  assert.equal(careOf({ name: 'Peace lily' }).danger, false);
});

test('a lily is dangerous however it’s spelled, unless it’s one we know isn’t', () => {
  for (const n of ['Lily', 'lilies', 'Easter lilly', 'Day-lily', 'Stargazer', 'Casa Blanca', 'Calla lily', 'Lily of the valley', 'Spider lily']) assert.ok(careOf({ name: n }).danger, n);
  for (const n of ['Peace lilly', 'Peace-lily', 'Flamingo lily']) assert.equal(careOf({ name: n }).danger, false, n);
  assert.equal(careIdOf({ name: 'Lily’s pothos' }), 'pothos');
});

test('look-alikes keep their own answer', () => {
  assert.equal(id('Baby rubber plant'), 'peperomia');
  assert.equal(id('Rubber plant'), 'ficus');
  assert.equal(id('Christmas cactus'), 'holiday');
  assert.equal(id('Pencil cactus'), 'euphorbia');
  assert.equal(id('Old man cactus'), 'cactus');
  assert.equal(id('Jade pothos'), 'pothos');
  assert.equal(id('Cutleaf philodendron'), 'monstera');
  assert.equal(careIdOf({ name: 'Spidey', species: 'Snake plant' }), 'snake', 'the kind counts first');
});

test('only plants on a list we read are called harmless; anything else is kept out of reach', () => {
  const harmless = CARE_IDS.filter((k) => /not poisonous/.test(careById(k).pets));
  assert.deepEqual(harmless.sort(), ['echeveria', 'fern', 'holiday', 'peperomia', 'spider', 'violet']);
  for (const n of ['Basil', 'Mystery plant', 'Haworthia', 'Succulent', '', undefined]) assert.match(careOf({ name: n }).pets, /out of reach/, n);
});

test('the tag and the check agree on how dry the pot should get', () => {
  for (const n of ['Golden pothos', 'Spider plant', 'Snake plant', 'Tradescantia', 'Anthurium', 'Rubber plant', 'Aloe', 'Little cactus', 'Succulent', 'Echeveria', 'Christmas cactus', 'Jade plant', 'Jade pothos', 'ZZ plant', 'Peace lily', 'Haworthia', 'String of pearls', 'Pencil cactus', 'Agave', 'Monstera', 'Basil']) {
    assert.equal(/whole pot/.test(careOf({ name: n }).water), feelsDeep({ name: n }), n);
  }
});
