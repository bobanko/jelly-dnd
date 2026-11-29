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
    // The campaign is for two; levels for four come in a list of their own (players: 4).
    header('campaignForTwo');
    catalog.standard.forEach((file, index) => {
      const $button = document.createElement('button');
      $button.dataset.level = String(index + 1);
      const $label = document.createElement('span');
      $label.className = 'level-label';
      $label.append(String(index + 1).padStart(2, '0') + '.');
      const $name = document.createElement('span');
      $name.dataset.levelName = String(index + 1);
      $name.textContent = Levels.displayName(maps[index + 1], i18n?.language);
      $label.append($name);
      $button.append($label);
      $list.append($button);
    });

    const extraGroups = [
      ...(Array.isArray(catalog.extra) ? catalog.extra : []),
      { unlisted: true, levels: Levels.unlistedFiles },
    ];
    let extraCounter = 0;
    extraGroups.forEach((entry) => {
      const subcat = typeof entry === 'object' && entry ? entry.subcat : '';
      const files =
        typeof entry === 'string' ? [entry] : (entry.levels ?? (entry.file ? [entry.file] : []));
      if (!files.length) return;

      header(
        entry?.unlisted ? 'unlistedLevels' : entry?.players === 4 ? 'levelsForFour' : 'extraLevels',
        subcat,
      );

      files.forEach((file) => {
        extraCounter += 1;
        const extraId = extraCounter;
        const key = 'extra-' + extraId;
        const $button = document.createElement('button');
        $button.dataset.level = key;
        $button.dataset.extra = String(extraId);
        const $label = document.createElement('span');
        $label.className = 'level-label';
        $label.append('E' + String(extraId).padStart(2, '0') + '.');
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
      });
    });
  }

  function showError(error) {
    if ($spinner) $spinner.hidden = true;
    if ($overlay) {
      $overlay.hidden = false;
      $overlay.classList.add('loading');
      $loading.hidden = false;
      $status.textContent = error.message;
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
      // In the order of the list, not of the replies: the numbers must match on every page.
      Levels.configureUnlisted(Levels.unlistedFiles.filter((file) => unlistedMaps.has(file)));
      const extraFiles = Levels.extraFiles;
      progress?.configure(catalog.standard, extraFiles);
      const params = new URLSearchParams(location.search);
      const levelParam = params.get('level');
      const extraMatch = /^extra-(\d+)$/.exec(levelParam || '');
      const isExtra = !!extraMatch,
        isLobby = levelParam === 'lobby' || levelParam === 'lobby-4';
      const extraSelected = extraMatch ? Number(extraMatch[1]) : 0;
      let selected = Number(levelParam) || 1;
      // A guest in a network room follows the host, whatever its own progress.
      const guest = params.has('room') && params.get('host') !== '1';
      if (
        !isExtra &&
        !isLobby &&
        !guest &&
        params.get('level') !== 'editor' &&
        params.has('level') &&
        progress &&
        !progress.canPlay(selected)
      ) {
        selected = 1;
        history.replaceState(null, '', '?level=1');
      }
      if (isLobby) {
        if (!Levels.lobbyFile(levelParam)) throw Error('Unknown level: ' + levelParam);
      } else if (isExtra) {
        if (!extraFiles[extraSelected - 1]) throw Error('Unknown level: extra-' + extraSelected);
      } else {
        if (!catalog.standard[selected - 1]) throw Error('Unknown level: ' + selected);
      }
      const maps = {},
        problems = {};
      await Promise.all([
        ...catalog.standard.map(async (file, index) => {
          if (!/^[a-z0-9-]+\.json$/i.test(file)) throw Error('Invalid level file');
          const map = Levels.read(await readJSON('levels/' + file));
          const errors = Levels.issues(map);
          if (errors.length) throw Error(file + ': ' + errors.join('\n'));
          maps[index + 1] = map;
        }),
        // An extra level with problems (a draft being edited) is listed and playable, marked.
        ...extraFiles.map(async (file, index) => {
          if (!/^[a-z0-9-]+\.json$/i.test(file)) throw Error('Invalid level file');
          const map = unlistedMaps.get(file) ?? Levels.read(await readJSON('levels/' + file));
          const errors = Levels.issues(map);
          if (errors.length) problems['extra-' + (index + 1)] = errors;
          maps['extra-' + (index + 1)] = map;
        }),
        // The lobbies (for two and for four) only need to parse.
        ...['lobby', 'lobby-4'].map(async (key) => {
          const file = Levels.lobbyFile(key);
          if (!file) return;
          if (!/^[a-z0-9-]+\.json$/i.test(file)) throw Error('Invalid level file');
          maps[key] = Levels.read(await readJSON('levels/' + file));
        }),
      ]);
      configureMaps(maps);
      if ($overlay && !menuOnly) {
        if (isLobby) $title.textContent = Levels.displayName(maps[levelParam], i18n?.language);
        else if (isExtra) {
          $title.textContent =
            `E${String(extraSelected).padStart(2, '0')}. ` +
            Levels.displayName(maps['extra-' + extraSelected], i18n?.language);
        } else {
          $title.textContent =
            String(selected).padStart(2, '0') +
            '. ' +
            Levels.displayName(maps[selected], i18n?.language);
        }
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
