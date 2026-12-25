import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KINDS, feelsDeep, isKnown, lookOf } from '../src/look.js';

test('the kind you wrote decides the drawing, then the name', () => {
  assert.equal(lookOf({ name: 'White Champion Anthurium', species: null }), 'anthurium');
  assert.equal(lookOf({ name: 'Steve', species: 'Epipremnum aureum' }), 'pothos');
  assert.equal(lookOf({ name: 'Spider-Man', species: 'Snake plant' }), 'snake');
  assert.equal(lookOf({ name: 'Golden pothos', species: '' }), 'pothos');
});

test('a plant it does not know, or that only looks like one it does, gets the plain leafy one', () => {
  for (const name of ['Monstera', 'Steve', 'Basil', 'Peace lily', 'Fiddle leaf fig', 'Heartleaf philodendron', '']) assert.equal(lookOf({ name }), 'leafy', name);
  assert.equal(lookOf({}), 'leafy');
  assert.equal(lookOf({ name: 'Spider lily' }), 'leafy');
});

test('holiday cacti are not drawn or treated as desert ones', () => {
  assert.equal(lookOf({ name: 'Christmas cactus' }), 'leafy');
  assert.equal(feelsDeep({ name: 'Christmas cactus' }), false);
  assert.equal(lookOf({ name: 'Cactus' }), 'cactus');
});

test('picking a kind by its own name gives that kind back', () => {
  for (const k of KINDS) if (k.like) assert.equal(lookOf({ name: '', species: k.name }), k.id, k.name);
});

test('water-storing plants are felt all the way down', () => {
  for (const species of ['Snake plant', 'Aloe', 'Cactus', 'Jade plant', 'ZZ plant']) assert.equal(feelsDeep({ species, name: '' }), true, species);
  for (const species of ['Pothos', 'Jade pothos', 'Spider plant', 'Anthurium', 'Rubber plant', 'Tradescantia', '']) assert.equal(feelsDeep({ species, name: '' }), false, species);
});

test('it knows when nobody has said what a plant is', () => {
  assert.equal(isKnown({ name: 'Spike', species: null }), false);
  assert.equal(isKnown({ name: 'Spike', species: ' ' }), false);
  assert.equal(isKnown({ name: 'Spike', species: 'Monstera' }), true);
  assert.equal(isKnown({ name: 'My snake plant' }), true);
});
