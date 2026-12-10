const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

function loadScript(filename, globals = {}) {
 const window = {};
 const source = fs.readFileSync(path.join(__dirname, '..', filename), 'utf8');
 vm.runInNewContext(source, { window, ...globals }, { filename });
 return window;
}

const parserCases = [
 [
  "1 Esika, God of the Tree / The Prismatic Bridge (KHM) 168",
  "esika, god of the tree // the prismatic bridge"
 ],
 [
  "2 Sol Ring (PLST) CM2-231 *F*",
  "sol ring"
 ],
 [
  "3 Sol Ring (CMM) 396★ *E*",
  "sol ring"
 ],
 [
  "Sol Ring (CMM) *F*",
  "sol ring"
 ],
 [
  "Card (ABC) Name",
  "card (abc) name"
 ],
 [
  "1 Plains (SET) A-12/300",
  "plains"
 ]
];
for (const [input, expected] of parserCases) {
 test('QA-011 parses ' + input, () => {
  const { MTG_LIST_SEARCH: parser } = loadScript('list-search.js');
  assert.equal(parser.read(input)[0]?.key, expected);
 });
}

test('QA-003 uses known characteristics in a legacy snapshot', () => {
 const { MTG_FILTER_META: filters } = loadScript('card-filters.js', { document: { getElementById: () => ({}) } });
 const card = { n: 'Sol Ring', s: 'CMM', c: '396', f: '' };
 const snapshot = { 'cmm/396': { colors: [], type: 'Artifact', rarity: 'uncommon' } };
 const meta = filters.get(card, snapshot);
 assert.equal(filters.matching(card, meta, { color: 'C', type: 'Artifact', rarity: 'uncommon' }), true);
 assert.equal(filters.matching(card, meta, { identity: 'C' }), false);
 assert.equal(filters.matching(card, meta, { mv: '7+' }), false);
 assert.equal(filters.matching(card, null, {}), true);
 assert.equal(filters.matching(card, null, { color: 'C' }), false);
 assert.equal(filters.missing([card], snapshot).length, 1);
});

test('QA-002 retries a transient proxy error and then displays recovered artwork', () => {
 const timers = [];
 const { MTG_CARD_IMAGES: artwork } = loadScript('card-images.js', {
  URLSearchParams, setTimeout: callback => timers.push(callback),
 });
 const image = { dataset: {}, isConnected: true };
 artwork.set(image, { n: 'Sol Ring', s: 'CMM', c: '396' });
 assert.match(image.src, /storage\/v1\/object\/public/);
 image.onerror();
 timers.shift()();
 assert.match(image.src, /functions\/v1\/card-art/);
 image.onerror();
 timers.shift()();
 assert.match(image.src, /&retry=2$/);
 image.onload();
 assert.equal(image.dataset.fallback, 'true');
 assert.equal(timers.length, 0);
});
