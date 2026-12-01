import fs from 'node:fs';
import { configureMaps } from '../src/world/levels.js';
import * as catalog from '../levels/catalog.js';
export function readLevelFile(file) {
  return JSON.parse(fs.readFileSync(new URL('../levels/' + file, import.meta.url), 'utf8'));
}

const extraFiles = Array.isArray(catalog.extra)
  ? catalog.extra.flatMap((entry) =>
      typeof entry === 'string'
        ? [entry]
        : Array.isArray(entry.levels)
          ? entry.levels
          : entry.file
            ? [entry.file]
            : [],
    )
  : [];

// Node tests load authored maps from disk; browser startup supplies fetched maps. Maps go by
// their key, the file name without ".json".
configureMaps(
  Object.fromEntries(
    [
      ...catalog.standard,
      ...extraFiles,
      ...Object.values(catalog.dark ?? {}),
      catalog.lobby,
      catalog.lobby4,
    ]
      .filter(Boolean)
      .map((file) => [file.replace(/\.json$/i, ''), readLevelFile(file)]),
  ),
);
