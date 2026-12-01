/* Load authored JSON maps before starting either the game or the editor. */
import * as catalog from '../levels/catalog.js';
import Levels, { configureMaps } from './world/levels.js';
import { configureRuntime } from './runtime-context.js';
import { create as createProgress } from './game/progression.js';

export async function loadLevels({
  entryScript,
  document,
  location,
  history,
  i18n,
  storage,
  startEntry,
  fetch = globalThis.fetch,
}) {
  const t = (key) => i18n?.t(key) || key;
  const $overlay = document.querySelector('#level-intro');
  const $title = document.querySelector('#level-intro-title');
  const $loading = document.querySelector('#level-loading');
  const $status = document.querySelector('#loading-status');
  const $progress = document.querySelector('#loading-progress');
  const $retry = document.querySelector('#loading-retry');
  const $spinner = document.querySelector('#loading-spinner');
  const menuOnly =
    entryScript === 'game.js' &&
    !location.search.includes('level=editor') &&
    !/(?:^|[?&])play=1(?:&|$)/.test(location.search);

  const progress = entryScript === 'game.js' ? createProgress(storage) : null;
  configureRuntime({ menuOnly, progress });

  async function readJSON(url) {
    const response = await fetch(url);
    if (!response.ok) throw Error('Could not load ' + url + ' (' + response.status + ')');
    return response.json();
  }

  function showLoading() {
    if (!$overlay || menuOnly) return;
    $overlay.hidden = false;
    $overlay.classList.add('loading');
    $title.textContent = t('loadingLevel');
    $loading.hidden = false;
    $status.textContent = t('loadingLevel');
    $progress.value = 0.02;
  }

  function renderLevelList(maps, problems = {}) {
    const $list = document.querySelector('#menu-levels .level-list');
    if (!$list) return;
    $list.querySelectorAll('[data-level], .level-category-header').forEach(($el) => $el.remove());
    const header = (key, subcat = '') => {
      const $header = document.createElement('div');
      $header.className = 'level-category-header';
      const $headerTitle = document.createElement('span');
      $headerTitle.dataset.t = key;
      $headerTitle.textContent = t(key);
      $header.append($headerTitle);
      if (subcat) $header.append(` (${subcat})`);
      $list.append($header);
    };
    // Every button carries its level's key (the file name without ".json"); the number before
    // the name is only shown. The campaign is for two; levels for four have a list of their own.
    const button = (file) => {
      const key = Levels.keyOf(file),
        $button = document.createElement('button');
      $button.dataset.level = key;
      // A level with a Dark World twin keeps one row: it switches to the twin once that opens
      // (setLevelVariant in game.js), and data-level follows whichever is shown.
      const dark = Levels.darkOf(key);
      $button.dataset.lightLevel = key;
      if (dark && maps[dark]) $button.dataset.darkLevel = dark;
      const $label = document.createElement('span');
      $label.className = 'level-label';
      $label.append(Levels.levelNumber(key) + '.');
      const $name = document.createElement('span');
      $name.dataset.levelName = key;
      $name.textContent = Levels.displayName(maps[key], i18n?.language);
      $label.append($name);
      $button.append($label);
      if (problems[key]) {
        // What the level check found, for whoever opens the map in the editor next.
        const $mark = document.createElement('span');
        $mark.className = 'level-problem';
        $mark.textContent = '⚠';
        $mark.setAttribute('aria-label', t('levelProblems'));
        $mark.setAttribute('title', problems[key].join('\n'));
        $label.append($mark);
      }
      $list.append($button);
    };
    header('campaignForTwo');
    catalog.standard.forEach(button);
    const extraGroups = [
      ...(Array.isArray(catalog.extra) ? catalog.extra : []),
      { unlisted: true, levels: Levels.unlistedFiles },
    ];
    extraGroups.forEach((entry) => {
      const subcat = typeof entry === 'object' && entry ? entry.subcat : '';
      const files =
        typeof entry === 'string' ? [entry] : (entry.levels ?? (entry.file ? [entry.file] : []));
      if (!files.length) return;
      header(
        entry?.unlisted ? 'unlistedLevels' : entry?.players === 4 ? 'levelsForFour' : 'extraLevels',
        subcat,
      );
      files.forEach(button);
    });
  }

  function showError(error) {
    if ($spinner) $spinner.hidden = true;
    if ($overlay) {
      $overlay.hidden = false;
      $overlay.classList.add('loading');
      $loading.hidden = false;
      $status.textContent = i18n?.translateText?.(error.message) ?? error.message;
      $progress.hidden = true;
      $retry.hidden = false;
      return;
    }
    const $message = document.createElement('p');
    $message.setAttribute('role', 'alert');
    $message.textContent = error.message;
    document.body.prepend($message);
  }

  async function start() {
    showLoading();
    try {
      if (
        catalog.version !== 1 ||
        !Array.isArray(catalog.standard) ||
        !catalog.standard.length ||
        new Set(catalog.standard).size !== catalog.standard.length ||
        !Array.isArray(catalog.extra)
      )
        throw Error('Invalid level catalog');
      // Maps in levels/ that the catalog does not name come last among the extras. The list is
      // levels/index.json (the dev server makes it, builds write it); without it there are none.
      // A map that does not even parse stays out.
      const unlistedMaps = new Map();
      let found = [];
      try {
        found = (await readJSON('levels/index.json')).levels ?? [];
      } catch {}
      Levels.configureUnlisted(found.filter((file) => /^[a-z0-9-]+\.json$/i.test(file)).sort());
      await Promise.all(
        Levels.unlistedFiles.map(async (file) => {
          try {
            unlistedMaps.set(file, Levels.read(await readJSON('levels/' + file)));
          } catch (error) {
            console.warn('Skipping level ' + file + ': ' + error.message);
          }
        }),
      );
      // In the order of the list, not of the replies: the menu lists them by name.
      Levels.configureUnlisted(Levels.unlistedFiles.filter((file) => unlistedMaps.has(file)));
      const extraFiles = Levels.extraFiles;
      progress?.configure(catalog.standard, extraFiles, Levels.darkPairs());
      const params = new URLSearchParams(location.search);
      // The level asked for by its key; none (the menu) means the campaign's first.
      const first = Levels.keyOf(catalog.standard[0]);
      let selected = params.get('level') || first;
      const kind = Levels.levelKind(selected);
      // A guest in a network room follows the host, whatever its own progress.
      const guest = params.has('room') && params.get('host') !== '1';
      if (
        (kind === 'campaign' || kind === 'dark') &&
        !guest &&
        params.has('level') &&
        progress &&
        !progress.canPlay(selected)
      ) {
        selected = first;
        history.replaceState(null, '', '?level=' + first);
      }
      if (selected !== 'editor' && !Levels.levelKind(selected))
        throw Error('Unknown level: ' + selected);
      const maps = {},
        problems = {};
      await Promise.all([
        ...catalog.standard.map(async (file) => {
          if (!/^[a-z0-9-]+\.json$/i.test(file)) throw Error('Invalid level file');
          const map = Levels.read(await readJSON('levels/' + file));
          const errors = Levels.issues(map);
          if (errors.length) throw Error(file + ': ' + errors.join('\n'));
          maps[Levels.keyOf(file)] = map;
        }),
        // An extra level with problems (a draft being edited) is listed and playable, marked.
        ...extraFiles.map(async (file) => {
          if (!/^[a-z0-9-]+\.json$/i.test(file)) throw Error('Invalid level file');
          const map = unlistedMaps.get(file) ?? Levels.read(await readJSON('levels/' + file));
          const errors = Levels.issues(map);
          if (errors.length) problems[Levels.keyOf(file)] = errors;
          maps[Levels.keyOf(file)] = map;
        }),
        // Dark World twins, like the extras: listed and playable when marked with problems.
        ...Levels.darkFiles.map(async (file) => {
          if (!/^[a-z0-9-]+\.json$/i.test(file)) throw Error('Invalid level file');
          const map = Levels.read(await readJSON('levels/' + file));
          const errors = Levels.issues(map);
          if (errors.length) problems[Levels.keyOf(file)] = errors;
          maps[Levels.keyOf(file)] = map;
        }),
        // The lobbies (for two and for four) only need to parse.
        ...[2, 4].map(async (players) => {
          const file = Levels.lobbyFile(Levels.lobbyKey(players));
          if (!file) return;
          if (!/^[a-z0-9-]+\.json$/i.test(file)) throw Error('Invalid level file');
          maps[Levels.keyOf(file)] = Levels.read(await readJSON('levels/' + file));
        }),
      ]);
      configureMaps(maps);
      if ($overlay && !menuOnly && maps[selected]) {
        const number = Levels.levelNumber(selected);
        $title.textContent =
          (number ? number + '. ' : '') + Levels.displayName(maps[selected], i18n?.language);
      }
      renderLevelList(maps, problems);
      await startEntry(entryScript);
      return { maps, progress, menuOnly };
    } catch (error) {
      showError(error);
      return { error };
    }
  }

  return start();
}
