// Writes levels/index.json: every map in levels/, for a static host (GitHub Pages) where no dev
// server makes the list on request (see scripts/server.js). The editor lists these maps, and the
// game shows the ones the catalog does not name under "Not in the catalog".
import fs from 'node:fs';
import path from 'node:path';

const folder = path.join(import.meta.dirname, '..', 'levels');
const levels = fs
  .readdirSync(folder)
  .filter((file) => /^[a-z0-9-]+\.json$/i.test(file) && file !== 'index.json')
  .sort();
fs.writeFileSync(path.join(folder, 'index.json'), JSON.stringify({ levels }) + '\n');
console.log('levels/index.json: ' + levels.length + ' maps');
