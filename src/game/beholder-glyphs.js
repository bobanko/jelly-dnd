// A beholder's '!', '?' and sleeping 'z' are DOM glyphs drawn like the marks over a blocked spawn
// (`.spawn-glyph`): one solid font character with an ink outline, not a GPU stroke figure.
// game-effects still simulates them as particles; this keeps one node per particle.
import { beamColors } from '../renderer/geometry/mobs.js';
import { groupBeamColor } from '../world/beholders.js';

const glyphs = { alert: '!', question: '?', snore: 'z' };
const isMark = (p) => p.beholder !== undefined && glyphs[p.kind];
// A sleeping beholder's Zs take the colour of the group that keeps it asleep.
const tint = (p) => (p.group && beamColors[groupBeamColor[p.group]]) || p.color;
const css = (color) => `rgb(${color.map((v) => Math.round(Math.min(1, v) * 255)).join(' ')})`;
export function syncBeholderGlyphs(layer, particles, project, nodes = new Map()) {
  const seen = new Set();
  for (const p of particles || []) {
    if (!isMark(p)) continue;
    seen.add(p);
    let node = nodes.get(p);
    if (!node) {
      node = document.createElement('span');
      node.className = 'spawn-glyph beholder-glyph';
      node.textContent = glyphs[p.kind];
      node.setAttribute('aria-hidden', 'true');
      node.style.setProperty('--glyph-color', css(tint(p)));
      // The fan side doubles as a stable tilt, so a glyph never wobbles between frames.
      node.style.setProperty('--tilt', ((p.offset || 0) * 40).toFixed(0) + 'deg');
      layer.append(node);
      nodes.set(p, node);
    }
    const point = project(...p.position),
      t = Math.min(1, p.age / p.life);
    node.hidden = !point.visible;
    if (!point.visible) continue;
    node.style.left = point.x + ((p.offset || 0) + (p.spread || 0) * p.age) * point.scale + 'px';
    node.style.top = point.y + 'px';
    node.style.fontSize = Math.max(12, point.scale * p.size * 1.9) + 'px';
    node.style.opacity = String(Math.min(1, t / 0.12) * (1 - Math.max(0, (t - 0.55) / 0.45)));
  }
  for (const [p, node] of nodes)
    if (!seen.has(p)) {
      node.remove();
      nodes.delete(p);
    }
  return nodes;
}
