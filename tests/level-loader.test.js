import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import Levels from '../src/world/levels.js';
import * as catalog from '../levels/catalog.js';
import { loadLevels } from '../src/level-loader.js';
import * as editorModel from '../src/editor/editor-model.js';
// index: the maps levels/index.json lists (the dev server makes it); none when left out.
// fake: url -> JSON served in place of a file on disk.
async function boot({
  entry = 'game.js',
  search = '',
  failure,
  deniedStorage = false,
  index,
  fake = {},
} = {}) {
  const element = () => ({
    hidden: true,
    textContent: '',
    value: 0,
    children: [],
    dataset: {},
    classList: { add() {} },
    append(...children) {
      this.children.push(...children);
    },
    setAttribute(name, value) {
      this[name] = value;
    },
    querySelectorAll() {
      return [];
    },
  });
  const elements = Object.fromEntries(
    [
      '#level-intro',
      '#level-intro-title',
      '#level-loading',
      '#loading-status',
      '#loading-progress',
      '#loading-retry',
      '#menu-levels .level-list',
    ].map((selector) => [selector, element()]),
  );
  const entries = [],
    alerts = [],
    requests = [],
    saved = new Map();
  let redirected;
  const document = {
    querySelector: (selector) => elements[selector],
    createElement: element,
    body: {
      prepend($message) {
        alerts.push($message);
      },
    },
  };
  if (entry === 'editor.js') delete elements['#level-intro'];
  const result = await loadLevels({
    entryScript: entry,
    document,
    location: { search },
    history: {
      replaceState(a, b, url) {
        redirected = url;
      },
    },
    i18n: { t: (key) => key, language: 'en' },
    storage: deniedStorage
      ? undefined
      : { getItem: (key) => saved.get(key), setItem: (key, value) => saved.set(key, value) },
    fetch: async (url) => {
      requests.push(url);
      return {
        ok: url !== failure,
        status: url === failure ? 404 : 200,
        json: async () =>
          url === 'levels/index.json' && index
            ? { levels: index }
            : url in fake
              ? structuredClone(fake[url])
              : JSON.parse(fs.readFileSync(url, 'utf8')),
      };
    },
    startEntry: async (entry) => entries.push(entry),
  });
  return { ...result, elements, entries, alerts, requests, redirected, editorModel };
}

const extraGroups = (Array.isArray(catalog.extra) ? catalog.extra : [])
  .map((entry) =>
    typeof entry === 'string'
      ? [entry]
      : Array.isArray(entry.levels)
        ? entry.levels
        : entry.file
          ? [entry.file]
          : [],
  )
  .filter((files) => files.length);
const extraCount = extraGroups.flat().length,
  // Levels go by their key: the file name without ".json".
  keyOf = (file) => file.replace(/\.json$/i, ''),
  first = keyOf(catalog.standard[0]),
  second = keyOf(catalog.standard[1]),
  firstExtra = keyOf(extraGroups[0][0]);

test('module loader publishes validated campaign maps before launching the menu', async () => {
  const result = await boot();
  assert.deepEqual(result.entries, ['game.js']);
  assert.equal(result.menuOnly, true);
  // The campaign, the extra maps, their Dark World twins and the network lobbies (not listed
  // among the levels).
  const darkCount = Object.keys(catalog.dark ?? {}).length;
  assert.equal(
    Object.keys(result.maps).length,
    catalog.standard.length +
      extraCount +
      darkCount +
      (catalog.lobby ? 1 : 0) +
      (catalog.lobby4 ? 1 : 0),
  );
  assert.equal(result.maps[first].name, Levels.level(first).name);
  assert.equal(
    result.elements['#menu-levels .level-list'].children.length,
    // A header for the campaign and one per group of extra levels. A Dark World twin has no
    // row of its own: its level's row switches to it once it opens.
    catalog.standard.length + extraCount + 1 + extraGroups.length,
  );
  for (const [light, dark] of Object.entries(catalog.dark ?? {})) {
    const rows = result.elements['#menu-levels .level-list'].children,
      row = rows.find(($el) => $el.dataset?.level === keyOf(light));
    assert.equal(row.dataset.darkLevel, keyOf(dark));
    assert.equal(row.dataset.lightLevel, keyOf(light));
    assert.ok(!rows.some(($el) => $el.dataset?.level === keyOf(dark)));
    assert.equal(result.progress.canPlay(keyOf(dark)), false);
  }
  assert.equal(result.progress.canPlay(first), true);
  assert.equal(result.progress.canPlay(second), false);
  assert.equal(result.progress.canPlay(firstExtra), true);
  // The menu's buttons carry keys; the numbers are only shown.
  const buttons = result.elements['#menu-levels .level-list'].children.filter(
    ($el) => $el.dataset.level,
  );
  assert.equal(buttons[0].dataset.level, first);
  assert.equal(buttons[0].children[0].children[0], '01.');
});

test('module loader loads extra levels without progression locks', async () => {
  const result = await boot({ search: '?level=' + firstExtra + '&play=1' });
  assert.equal(result.redirected, undefined);
  assert.deepEqual(result.entries, ['game.js']);
  assert.equal(result.menuOnly, false);
  assert.match(result.elements['#level-intro-title'].textContent, /^E01\. /);
});

test('module loader redirects locked levels and still starts without local storage', async () => {
  const result = await boot({ search: '?level=' + second + '&play=1', deniedStorage: true });
  assert.equal(result.redirected, '?level=' + first);
  assert.deepEqual(result.entries, ['game.js']);
  assert.equal(result.menuOnly, false);
  assert.match(result.elements['#level-intro-title'].textContent, /^01\. /);
});

test('failed campaign requests show an error without publishing partial maps or starting the game', async () => {
  const file = 'levels/' + catalog.standard[0];
  const result = await boot({ search: '?play=1', failure: file });
  assert.deepEqual(result.entries, []);
  assert.equal(result.maps, undefined);
  assert.equal(result.elements['#level-intro'].hidden, false);
  assert.equal(result.elements['#loading-status'].textContent, 'Could not load ' + file + ' (404)');
  assert.equal(result.elements['#loading-progress'].hidden, true);
  assert.equal(result.elements['#loading-retry'].hidden, false);
});

test('editor startup loads maps without creating player progression', async () => {
  const result = await boot({ entry: 'editor.js' });
  assert.deepEqual(result.entries, ['editor.js']);
  assert.equal(result.progress, null);
  assert.equal(result.maps[first].name, Levels.level(first).name);
  const model = new result.editorModel.Model(result.maps[first]);
  assert.deepEqual(model.map, Levels.read(result.maps[first]));
});

test('editor loading failure exposes an accessible alert and keeps the editor from starting', async () => {
  const result = await boot({ entry: 'editor.js', failure: 'levels/' + catalog.standard[0] });
  assert.deepEqual(result.entries, []);
  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].role, 'alert');
  assert.match(result.alerts[0].textContent, /Could not load/);
});

test('maps the catalog does not name come last, marked when the level check finds problems', async () => {
  // A draft with a jelly but no finish for it: it fails the level check.
  const draft = JSON.parse(fs.readFileSync('levels/01-first-steps.json', 'utf8'));
  draft.goals = draft.goals.map(() => null);
  const files = [
    ...fs.readdirSync('levels').filter((file) => /^[a-z0-9-]+.json$/i.test(file)),
    'zz-draft.json',
  ].sort();
  // Listed in any order, numbered by name: the same numbers on every page.
  const result = await boot({
      index: [...files].reverse(),
      fake: { 'levels/zz-draft.json': draft },
    }),
    unlisted = Levels.unlistedFiles;
  assert.deepEqual(unlisted, [...unlisted].sort());
  assert.ok(unlisted.includes('zz-draft.json') && unlisted.includes('barrels-test.json'));
  assert.ok(!unlisted.includes('lobby.json') && !unlisted.includes('01-first-steps.json'));
  const list = result.elements['#menu-levels .level-list'].children,
    header = list.findIndex(($el) => $el.children?.[0]?.dataset?.t === 'unlistedLevels');
  assert.equal(list.length - header - 1, unlisted.length, 'the last group, all of them');
  const key = 'zz-draft',
    $draft = list.find(($el) => $el.dataset.level === key);
  assert.ok(result.maps[key], 'a map with problems still loads');
  assert.ok($draft.children[0].children.some(($el) => $el.className === 'level-problem'));
  // Without the list (a host that has none) the menu simply lacks the group.
  await boot();
  assert.deepEqual(Levels.unlistedFiles, []);
});

test('an unknown level key is an error, not some other level', async () => {
  const result = await boot({ search: '?level=nowhere&play=1' });
  assert.deepEqual(result.entries, []);
  assert.match(result.elements['#loading-status'].textContent, /Unknown level: nowhere/);
});
