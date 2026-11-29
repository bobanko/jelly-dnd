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
    configured = false,
    saved = false,
    legacy = 1;
  const completed = new Set(),
    unlocked = new Set(),
    bestTimes = {},
    // Most skulls kept intact in one run (0-3): fewer deaths keep more of them.
    bestSkulls = {};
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
        }),
      );
    } catch {}
  }
  return {
    configure(files, extraFiles = []) {
      order = [...files];
      extraOrder = [...extraFiles];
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
      return order.includes(file) || extraOrder.includes(file) ? file : null;
    },
    // Extra levels are always open; a campaign level once the one before it is done.
    canPlay(key) {
      const file = this.resolveFile(key);
      return !!file && (extraOrder.includes(file) || unlocked.has(file));
    },
    bestTime(key) {
      const file = this.resolveFile(key);
      return file ? (bestTimes[file] ?? null) : null;
    },
    bestSkulls(key) {
      const file = this.resolveFile(key);
      return file ? (bestSkulls[file] ?? null) : null;
    },
    complete(key, seconds, skulls) {
      if (!this.canPlay(key)) return;
      const file = this.resolveFile(key);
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
    },
  };
}
export { create, KEY, LEGACY_KEY };
