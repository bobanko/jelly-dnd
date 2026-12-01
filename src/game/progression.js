const KEY = 'jelly-dnd.progress.v2',
  LEGACY_KEY = 'jelly-dnd.unlocked-level';
// Historical file identities, used only to migrate the original five-level saves.
const LEGACY_FILES = [
  '01-first-steps.json',
  '02-helping-hands.json',
  '03-true-colors.json',
  '04-through-the-rift.json',
  '05-sunken-sanctum.json',
];
function create(storage) {
  let order = [],
    extraOrder = [],
    // Dark World: [level file, its darker twin's file] pairs (see levels/catalog.js).
    darkPairs = [],
    configured = false,
    saved = false,
    legacy = 1;
  const completed = new Set(),
    unlocked = new Set(),
    bestTimes = {},
    // Most skulls kept intact in one run (0-3): fewer deaths keep more of them.
    bestSkulls = {},
    // Levels finished in a run that put out every torch: each opens its Dark World twin.
    doused = new Set();
  try {
    const data = JSON.parse(storage?.getItem(KEY) || 'null');
    if (data?.version === 2 && Array.isArray(data.completed) && Array.isArray(data.unlocked)) {
      for (const file of data.completed) if (typeof file === 'string') completed.add(file);
      for (const file of data.unlocked) if (typeof file === 'string') unlocked.add(file);
      if (data.bestTimes && typeof data.bestTimes === 'object')
        for (const [file, time] of Object.entries(data.bestTimes))
          if (Number.isFinite(time) && time > 0) bestTimes[file] = time;
      if (data.bestSkulls && typeof data.bestSkulls === 'object')
        for (const [file, skulls] of Object.entries(data.bestSkulls))
          if (Number.isInteger(skulls) && skulls >= 0 && skulls <= 3) bestSkulls[file] = skulls;
      if (Array.isArray(data.doused))
        for (const file of data.doused) if (typeof file === 'string') doused.add(file);
      saved = true;
    }
  } catch {}
  if (!saved)
    try {
      const value = Number(storage?.getItem(LEGACY_KEY));
      if (Number.isInteger(value) && value >= 1 && value <= LEGACY_FILES.length) legacy = value;
    } catch {}
  function persist() {
    try {
      storage?.setItem(
        KEY,
        JSON.stringify({
          version: 2,
          completed: [...completed],
          unlocked: [...unlocked],
          bestTimes,
          bestSkulls,
          doused: [...doused],
        }),
      );
    } catch {}
  }
  return {
    configure(files, extraFiles = [], darkLevels = []) {
      order = [...files];
      extraOrder = [...extraFiles];
      darkPairs = darkLevels.map(([light, dark]) => [light, dark]);
      if (!configured && !saved && legacy > 1) {
        for (const file of LEGACY_FILES.slice(0, legacy)) unlocked.add(file);
        for (const file of LEGACY_FILES.slice(0, legacy - 1)) completed.add(file);
      }
      configured = true;
      if (order.length) unlocked.add(order[0]);
      order.forEach((file, index) => {
        if (completed.has(file) && order[index + 1]) unlocked.add(order[index + 1]);
      });
      persist();
    },
    // Levels go by their key, the file name without ".json" (see levels.js), never by number.
    // The furthest campaign level open to the player.
    get furthest() {
      const file = order.findLast((file) => unlocked.has(file)) ?? order[0];
      return file ? file.replace(/\.json$/i, '') : null;
    },
    resolveFile(key) {
      const file = key + '.json';
      return order.includes(file) ||
        extraOrder.includes(file) ||
        darkPairs.some(([, dark]) => dark === file)
        ? file
        : null;
    },
    // Extra levels are always open; a campaign level once the one before it is done; a Dark
    // World twin once its level has been finished with every torch put out.
    canPlay(key) {
      const file = this.resolveFile(key);
      if (!file) return false;
      const pair = darkPairs.find(([, dark]) => dark === file);
      if (pair) return doused.has(pair[0]);
      return extraOrder.includes(file) || unlocked.has(file);
    },
    completed(key) {
      const file = this.resolveFile(key);
      return !!file && completed.has(file);
    },
    // Finished with every torch put out in the same run.
    doused(key) {
      const file = this.resolveFile(key);
      return !!file && doused.has(file);
    },
    // Whether the players have ever put out all of a level's torches: until then the menu
    // keeps quiet about torches and the Dark World.
    get discovered() {
      return doused.size > 0;
    },
    // Opens every Dark World twin, as if each level had been finished in the dark (dev menu).
    douseAll() {
      for (const [light] of darkPairs) doused.add(light);
      persist();
    },
    bestTime(key) {
      const file = this.resolveFile(key);
      return file ? (bestTimes[file] ?? null) : null;
    },
    bestSkulls(key) {
      const file = this.resolveFile(key);
      return file ? (bestSkulls[file] ?? null) : null;
    },
    // `dark`: every torch of the level was out when it was finished. Returns what the run
    // achieved for the first time: { doused, darkOpened } (the key of a newly opened twin).
    complete(key, seconds, skulls, { dark = false } = {}) {
      const result = { doused: false, darkOpened: null };
      if (!this.canPlay(key)) return result;
      const file = this.resolveFile(key);
      if (dark && !doused.has(file)) {
        doused.add(file);
        result.doused = true;
        const pair = darkPairs.find(([light]) => light === file);
        if (pair) result.darkOpened = pair[1].replace(/\.json$/i, '');
      }
      if (Number.isFinite(seconds) && seconds > 0) {
        bestTimes[file] = Math.min(bestTimes[file] ?? Infinity, seconds);
      }
      if (Number.isInteger(skulls) && skulls >= 0 && skulls <= 3) {
        bestSkulls[file] = Math.max(bestSkulls[file] ?? 0, skulls);
      }
      completed.add(file);
      const standardIndex = order.indexOf(file);
      if (standardIndex >= 0 && order[standardIndex + 1]) unlocked.add(order[standardIndex + 1]);
      persist();
      return result;
    },
  };
}
export { create, KEY, LEGACY_KEY };
