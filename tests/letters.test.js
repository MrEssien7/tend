// The code email, and the copy of your plants you can take with you.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codeLetter, spaced } from '../src/letters.js';
import { toCsv } from '../src/copy.js';

test('the code is the first thing in the subject, and there is no link to press', () => {
  const m = codeLetter('12345678');
  assert.equal(m.subject, '1234 5678 is your Tend code');
  assert.match(m.text, /^Your Tend code is 1234 5678\n/);
  assert.match(m.html, />1234 5678</);
  assert.doesNotMatch(`${m.text}${m.html}`, /https?:|href/, 'mail filters open links, and that would use the code up');
  assert.equal(spaced('123456'), '123 456');
  assert.equal(spaced('1234'), '1234');
});

test('a copy of your plants opens in a spreadsheet, and nothing in it runs as a formula', () => {
  const plants = [
    { id: 'a', name: 'Dad’s "big" pothos', species: 'Pothos', room: 'Kitchen, window', check_interval_days: 7, notes: '=HYPERLINK("http://x")' },
    { id: 'b', name: '-1 plant', species: null, room: '', check_interval_days: 3, notes: 'two\nlines' },
  ];
  const csv = toCsv({
    plants,
    checks: [
      { plant_id: 'a', checked_at: '2026-12-20T15:00:00Z', result: 'skipped', note: 'new leaf' },
      { plant_id: 'a', checked_at: '2026-12-10T15:00:00Z', result: 'watered', note: null },
      { plant_id: 'gone', checked_at: '2026-11-10T15:00:00Z', result: 'watered', note: 'repotted' },
    ],
    previous: [{ plant_id: 'a', checked_at: '2026-12-01T15:00:00Z', result: 'watered' }],
  });
  assert.equal(csv.charCodeAt(0), 0xfeff, 'so Excel reads the letters right');
  const lines = csv.slice(1).trim().split('\r\n');
  assert.equal(lines.length, 6, 'one line for each check, and one for a plant with none');
  assert.match(lines[1], /^"Dad’s ""big"" pothos",Pothos,"Kitchen, window",7,"'=HYPERLINK\(""http:\/\/x""\)",.*Dry, watered.*in its last home$/);
  assert.match(lines[3], /"Moist, left",new leaf$/);
  assert.match(lines[4], /^'-1 plant,,,3,"two\nlines",,,$/);
  assert.match(lines[5], /^A plant you gave away,,,,,.*,repotted$/, 'the days are yours, the plant isn’t');
});
