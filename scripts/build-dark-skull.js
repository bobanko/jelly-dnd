// Builds assets/icons/skull-dark.svg, the Dark World skull, from assets/icons/skull.svg:
// the bone goes near-black with a violet cast and the eye sockets burn violet.
// Run after redrawing the skull: node scripts/build-dark-skull.js
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const source = fs.readFileSync(path.join(root, 'assets/icons/skull.svg'), 'utf8');

// Paths of the traced skull, by their order in the file: the two halves of each eye socket.
const SOCKETS = new Set([43, 45, 51, 54]);
const NOSE = new Set([75]);
// Socket centres in the drawing's 1254-unit space, for the burning pupils.
const PUPILS = [
  [438, 738],
  [842, 736],
];
const SHADOW = [8, 6, 12],
  BONE = [70, 64, 86];

const luminance = (hex) =>
  (0.3 * parseInt(hex.slice(1, 3), 16) +
    0.59 * parseInt(hex.slice(3, 5), 16) +
    0.11 * parseInt(hex.slice(5, 7), 16)) /
  255;
const mix = (a, b, t) =>
  '#' +
  a
    .map((v, k) =>
      Math.round(v + (b[k] - v) * t)
        .toString(16)
        .padStart(2, '0')
        .toUpperCase(),
    )
    .join('');

let index = -1;
let body = source.replace(
  /<path d="([^"]*)" fill="(#[0-9A-Fa-f]{6})"( transform="[^"]*")?\s*\/>/g,
  (_, d, fill, transform = '') => {
    index++;
    // The sockets are deep violet-black hollows; the light burns only in their middle.
    if (SOCKETS.has(index)) return `<path d="${d}" fill="#170A26"${transform}/>`;
    if (NOSE.has(index)) return `<path d="${d}" fill="#140A1E"${transform}/>`;
    return `<path d="${d}" fill="${mix(SHADOW, BONE, luminance(fill) ** 1.25)}"${transform}/>`;
  },
);
if (index !== 145) throw Error(`skull.svg has ${index + 1} paths, not 146: update the indices`);

const defs = `<defs>
<radialGradient id="pupil">
<stop offset="0" stop-color="#FFFFFF"/><stop offset=".3" stop-color="#E2BFFF"/>
<stop offset=".65" stop-color="#9B4DFF" stop-opacity=".75"/><stop offset="1" stop-color="#6A1FD0" stop-opacity="0"/>
</radialGradient>
<filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="26"/></filter>
</defs>`;
// A violet haze in the middle of each socket, clear of its rim so the brow above stays dark
// (no lit "eyelids"), and a small white-hot pupil burning at its centre.
const haze = PUPILS.map(
    ([x, y]) => `<ellipse cx="${x}" cy="${y + 6}" rx="70" ry="54" fill="#8F3FFF"/>`,
  ).join(''),
  pupils = PUPILS.map(
    ([x, y]) => `<ellipse cx="${x}" cy="${y + 4}" rx="54" ry="46" fill="url(#pupil)"/>`,
  ).join('');
body = body
  .replace(
    '<!-- Generator',
    '<!-- Dark World skull, generated from skull.svg by scripts/build-dark-skull.js -->\n<!-- Generator',
  )
  .replace(/(<svg[^>]*>)/, `$1${defs}`)
  .replace('</svg>', `<g filter="url(#glow)" opacity=".75">${haze}</g>${pupils}</svg>`);
fs.writeFileSync(path.join(root, 'assets/icons/skull-dark.svg'), body);
console.log('Wrote assets/icons/skull-dark.svg');
