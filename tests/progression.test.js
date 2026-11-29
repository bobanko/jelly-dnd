import { test } from 'node:test';
import assert from 'node:assert/strict';
import { create, KEY, LEGACY_KEY } from '../src/game/progression.js';
function store(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
}
// Levels go by their key, the file name without ".json".
const order = ['a.json', 'b.json', 'c.json', 'd.json', 'e.json'];
function progress(storage, files = order) {
  const p = create(storage);
  p.configure(files);
  return p;
}
test('levels unlock sequentially, persist, and never regress on replay', () => {
  const storage = store(),
    p = progress(storage);
  assert.equal(p.furthest, 'a');
  assert.equal(p.canPlay('b'), false);
  p.complete('d');
  assert.equal(p.furthest, 'a', 'a locked level cannot be completed');
  p.complete('a');
  assert.equal(p.furthest, 'b');
  assert.equal(progress(storage).furthest, 'b');
  p.complete('b');
  p.complete('a');
  assert.equal(p.furthest, 'c');
  p.complete('c');
  p.complete('d');
  p.complete('e');
  assert.equal(p.furthest, 'e');
  assert.equal(p.canPlay('nowhere'), false);
});
test('reordering and inserting maps preserves unlocked file identities and uses the new next level', () => {
  const storage = store(),
    p = progress(storage);
  p.complete('a');
  p.complete('b');
  const changed = progress(storage, ['new.json', 'c.json', 'a.json', 'd.json', 'b.json', 'e.json']);
  for (const key of ['new', 'c', 'a', 'd', 'b', 'e']) assert.equal(changed.canPlay(key), true, key);
  const renamed = progress(storage, ['new.json', 'renamed.json']);
  assert.equal(renamed.canPlay('renamed'), false);
});
test('numeric saves migrate by historical file identity even after reordering', () => {
  const storage = store({ [LEGACY_KEY]: '2' }),
    p = progress(storage, [
      '03-true-colors.json',
      '02-helping-hands.json',
      '01-first-steps.json',
      'new.json',
    ]);
  assert.equal(p.canPlay('02-helping-hands'), true);
  assert.equal(p.canPlay('01-first-steps'), true);
  assert.equal(p.canPlay('new'), true);
  assert.equal(JSON.parse(storage.getItem(KEY)).version, 2);
});
test('invalid or unavailable storage falls back to the first level without blocking play', () => {
  for (const value of ['NaN', '99', '0', '2.5'])
    assert.equal(progress(store({ [LEGACY_KEY]: value })).furthest, 'a');
  const p = progress({
    getItem() {
      throw Error();
    },
    setItem() {
      throw Error();
    },
  });
  p.complete('a');
  assert.equal(p.furthest, 'b');
});

test('best times persist by map identity and only improve on valid completion', () => {
  const storage = store(),
    p = progress(storage);
  p.complete('b', 1);
  assert.equal(p.bestTime('b'), null);
  p.complete('a', 12.34);
  p.complete('a', 20);
  p.complete('a', NaN);
  p.complete('a', -1);
  assert.equal(p.bestTime('a'), 12.34);
  p.complete('a', 10);
  const reordered = progress(storage, ['b.json', 'a.json']);
  assert.equal(reordered.bestTime('a'), 10);
  assert.equal(reordered.bestTime('b'), null);
});
test('best skull counts keep the highest result per level file and survive reloads', () => {
  const storage = store(),
    p = progress(storage);
  assert.equal(p.bestSkulls('a'), null);
  p.complete('a', 30, 1);
  p.complete('a', 40, 3);
  p.complete('a', 20, 2);
  assert.equal(p.bestSkulls('a'), 3);
  assert.equal(p.bestTime('a'), 20);
  p.complete('b', 10, 0);
  assert.equal(p.bestSkulls('b'), 0);
  const reloaded = progress(storage, ['b.json', 'a.json', 'c.json', 'd.json', 'e.json']);
  assert.equal(reloaded.bestSkulls('a'), 3, 'results follow the file, not the position');
  assert.equal(reloaded.bestSkulls('b'), 0);
  p.complete('c', 10, 7);
  assert.equal(p.bestSkulls('c'), null, 'invalid counts are ignored');
});

test('extra levels are always playable and record best time and skulls', () => {
  const storage = store(),
    p = create(storage);
  p.configure(order, ['gem-1.json', 'gem-2.json']);
  assert.equal(p.canPlay('gem-1'), true);
  assert.equal(p.canPlay('gem-2'), true);
  assert.equal(p.canPlay('gem-3'), false);
  assert.equal(p.bestTime('gem-1'), null);
  assert.equal(p.bestSkulls('gem-1'), null);
  p.complete('gem-1', 45.2, 2);
  assert.equal(p.bestTime('gem-1'), 45.2);
  assert.equal(p.bestSkulls('gem-1'), 2);
  // Standard progression is unchanged
  assert.equal(p.furthest, 'a');
  assert.equal(p.canPlay('b'), false);
  p.complete('gem-1', 40.0, 3);
  assert.equal(p.bestTime('gem-1'), 40.0);
  assert.equal(p.bestSkulls('gem-1'), 3);
  // Survives reloads, and a reordered extra list
  const reloaded = create(storage);
  reloaded.configure(order, ['gem-2.json', 'gem-1.json']);
  assert.equal(reloaded.bestTime('gem-1'), 40.0);
  assert.equal(reloaded.bestSkulls('gem-1'), 3);
});
