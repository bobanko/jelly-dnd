// Builds assets/icons/skull-dark.svg, the Dark World skull, from assets/icons/skull.svg:
// the bone goes near-black with a violet cast and the eye sockets burn violet.
// Run after redrawing the skull: node scripts/build-dark-skull.js
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const source = fs.readFileSync(path.join(root, 'assets/icons/skull.svg'), 'utf8');

// Paths of the traced skull, by their order in the file.
const EYES = new Set([43, 45]); // the upper sockets, where the light shows
const HOLLOWS = new Set([51, 54]); // the deep lower halves of the sockets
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
const eyes = [];
let body = source.replace(
  /<path d="([^"]*)" fill="(#[0-9A-Fa-f]{6})"( transform="[^"]*")?\s*\/>/g,
  (_, d, fill, transform = '') => {
    index++;
    if (EYES.has(index)) {
      eyes.push(`<path d="${d}" fill="#A45CFF"${transform}/>`);
      return `<path d="${d}" fill="url(#socket)"${transform}/>`;
    }
    if (HOLLOWS.has(index)) return `<path d="${d}" fill="#1C0B30"${transform}/>`;
    if (NOSE.has(index)) return `<path d="${d}" fill="#140A1E"${transform}/>`;
    return `<path d="${d}" fill="${mix(SHADOW, BONE, luminance(fill) ** 1.25)}"${transform}/>`;
  },
);
if (index !== 145) throw Error(`skull.svg has ${index + 1} paths, not 146: update the indices`);

const defs = `<defs>
<radialGradient id="socket" cx="50%" cy="55%" r="60%">
<stop offset="0" stop-color="#F4E6FF"/><stop offset=".35" stop-color="#C58BFF"/>
<stop offset=".75" stop-color="#7A2FE0"/><stop offset="1" stop-color="#2A0E4A"/>
</radialGradient>
<radialGradient id="pupil">
<stop offset="0" stop-color="#FFFFFF"/><stop offset=".3" stop-color="#E2BFFF"/>
<stop offset=".65" stop-color="#9B4DFF" stop-opacity=".75"/><stop offset="1" stop-color="#6A1FD0" stop-opacity="0"/>
</radialGradient>
<filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="22"/></filter>
</defs>`;
const pupils = PUPILS.map(
  ([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="78" ry="64" fill="url(#pupil)"/>`,
).join('');
body = body
  .replace(
    '<!-- Generator',
    '<!-- Dark World skull, generated from skull.svg by scripts/build-dark-skull.js -->\n<!-- Generator',
  )
  .replace(/(<svg[^>]*>)/, `$1${defs}`)
  .replace('</svg>', `<g filter="url(#glow)" opacity=".85">${eyes.join('')}</g>${pupils}</svg>`);
fs.writeFileSync(path.join(root, 'assets/icons/skull-dark.svg'), body);
console.log('Wrote assets/icons/skull-dark.svg');
