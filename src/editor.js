import { grateCorners } from './world/grates.js';
import JellyLevels from './world/levels.js';
import { BELT_SPEEDS, beltTier } from './world/belt-speeds.js';
import { i18n as JellyI18n } from './i18n/i18n.js';
import { runeLabel } from './world/runes.js';
import * as JellyGPU from './renderer/index.js';
import * as JellySoftBody from './world/soft-body.js';
import * as JellyPhysics from './world/physics.js';
import * as JellyEffects from './game/game-effects.js';
import * as JellyEditorModel from './editor/editor-model.js';
import * as JellyEditorSpace from './editor/editor-space.js';
import * as JellyLevelFeatures from './world/level-features.js';
import * as JellyLevelCatalog from '../levels/catalog.js';
import * as LevelCamera from './camera/level-camera.js';
import * as SharedCamera from './camera/shared-camera.js';
import { editorI18n as JellyEditorI18n } from './editor/editor-i18n.js';
import { syncBeholderGlyphs } from './game/beholder-glyphs.js';
import { COLLIDER_COLORS } from './renderer/geometry/surfaces.js';

const L = JellyLevels,
  M = JellyEditorModel,
  S = JellyEditorSpace,
  $ = (id) => document.getElementById(id);
let startupError = '';
const filenameKey = 'jelly-dnd.editor.filename';
// The game hands over the file name of the map it was playing (a campaign or extra level).
let requestedLevel = null;
try {
  requestedLevel = sessionStorage.getItem(L.EDITOR_LEVEL_KEY);
  sessionStorage.removeItem(L.EDITOR_LEVEL_KEY);
  if (!requestedLevel || !L.levelKind(L.keyOf(requestedLevel))) requestedLevel = null;
} catch {}
let sourceFilename = requestedLevel || JellyLevelCatalog?.standard[0] || null;
let initial = L.level(L.keyOf(sourceFilename));
try {
  if (!requestedLevel) {
    const saved = localStorage.getItem(L.DRAFT_KEY);
    if (saved) {
      initial = L.read(saved);
      sourceFilename = localStorage.getItem(filenameKey) || null;
    }
  }
} catch (error) {
  startupError = 'Could not open draft: ' + error.message;
}
const model = new M.Model(L.voxelize(initial));
const phaseSymbols = ['△', '⊙', '◇', '☼', 'ᛞ'];
const groups = [
  ['Spawns', L.characters.map((p, i) => ['spawn-' + i, '▣', p.name, p.color])],
  ['Goals', L.characters.map((p, i) => ['goal-' + i, p.glyph, p.name, p.color])],
  [
    'Blocks',
    [
      ['floor', '▣', 'Stone cube'],
      ['grate', '▥', 'Grate', '#8e959e'],
      ...L.characters.map((p, i) => ['color-' + i, phaseSymbols[i], p.name, p.color]),
      ['lava', '≋', 'Lava', '#ff6a1a'],
    ],
  ],
  ['Decor', [['torch', '♨', 'Wall torch', '#f7ba60']]],
  ['Portals', L.portalColors.map((p) => ['portal-' + p.id, '◎', p.name, p.color])],
  [
    'Mechanisms',
    [
      ['plate', '⊙', 'Pressure plate', '#ef5346'],
      ['rune', '◇', 'Rune', '#bb70ef'],
      ['sigil', 'Σ', 'Rune sigil', '#bb70ef'],
      ['bridge', '≋', 'Bridge', '#cba778'],
      ['lift', '↥', 'Lift', '#cba778'],
      ['conveyor', '»', 'Conveyor', '#d8bb72'],
      ['spikes', '▲', 'Spikes', '#c2ced0'],
    ],
  ],
  [
    'Objects',
    [
      ['crate', '⊠', 'Small crate', '#cba778'],
      ['crate-large', '⧈', 'Large crate', '#a98552'],
      ['barrel', '◍', 'Barrel', '#c07a3c'],
      ['archer', '☠', 'Archer', '#ded3b2'],
      ['beholder', '◉', 'Beholder', '#e78b73'],
      ['drone', '♜', 'Crystal drone', '#c98cff'],
      ['shield', '◈', 'Shield', '#cba778'],
      ['sword', '⚔', 'Sword', '#c2ced0'],
    ],
  ],
];
const tools = Object.fromEntries(
  groups.flatMap((g) => g[1]).map(([id, glyph, label, color]) => [id, { glyph, label, color }]),
);
Object.assign(tools, {
  select: { glyph: '↖', label: 'Move' },
  erase: { glyph: '⌫', label: 'Eraser' },
  pan: { glyph: '✥', label: 'Hand tool' },
  orbit: { glyph: '⟳', label: 'Orbit camera' },
});
const names = L.characters.map((p) => p.name),
  colors = L.characters.map((p) => p.color);
const plateGroupNames = {
  green: 'Green group',
  blue: 'Blue group',
  red: 'Red group',
  violet: 'Violet group',
  amber: 'Gold group',
  dark: 'Stone group',
};
const triggerSources = () => [
  ...model.map.plates,
  ...model.map.beholders,
  ...(model.map.runes || []),
  ...(model.map.sigils || []),
];
const plateGroup = (value) => triggerSources().find((p) => p.id === value)?.color || value;
const plateGroupValue = plateGroup;
const triggerColors = {
  green: colors[0],
  blue: colors[1],
  red: colors[2],
  violet: colors[3],
  amber: '#edb65b',
  dark: '#777e78',
};
// Swatches for an optional trigger group: `none` first, then each group present on the map,
// plus a marker when the referenced button no longer exists.
const triggerGroupChoices = (value, none) => [
  ['', none, '#d4dbe5'],
  ...plateGroupOptions().map(([v, name]) => [v, name, triggerColors[v]]),
  ...(value && !triggerSources().some((b) => b.id === value || b.color === value)
    ? [[value, 'Pressure plate removed', '#777e78']]
    : []),
];
const plateGroupOptions = () =>
  triggerSources()
    .filter((p, i, all) => all.findIndex((q) => q.color === p.color) === i)
    .map((p) => [p.color, plateGroupNames[p.color] || p.color]);
const cubeTool = (value) =>
  value === 'floor' || value === 'grate' || value === 'lava' || /^color-[0-4]$/.test(value);
// The eraser removes either terrain voxels or the objects placed on them, never both at once.
const terrainKeys = new Set(['blocks', 'tiles', 'walls', 'grates']);
const eraseLayer = (key) => (key ? (terrainKeys.has(key) ? 'terrain' : 'objects') : null);
// Placement ghosts share the debug collider colours: masonry in stone blue, each object in
// its own hue, so a ghost tile never reads as a ghost object.
const ghostKinds = {
  blocks: 'block',
  tiles: 'floor',
  grates: 'block',
  walls: 'wall',
  spawns: 'jelly',
  goals: 'goal',
  crates: 'crate',
  archers: 'crate',
  torches: 'torch',
  plates: 'plate',
  runes: 'plate',
  sigils: 'plate',
  portals: 'portal',
  spikes: 'spikes',
  pickups: 'pickup',
  bridges: 'bridge',
  lifts: 'lift',
  conveyors: 'conveyor',
  drones: 'pickup',
  beholders: 'portal',
};
const ghostColor = (key) =>
  '#' +
  (COLLIDER_COLORS[ghostKinds[key]] || COLLIDER_COLORS.crate)
    .map((v) =>
      Math.round(v * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');
const axisColors = { X: '#ef6a5b', Y: '#8fd66a', Z: '#5f9df2' };
const grateAxes = [
  ['x', '↔', 'Along X', 'X'],
  ['z', '↕', 'Along Z', 'Z'],
];
const labels = {
  blocks: 'Stone cube',
  tiles: 'Stone',
  walls: 'Wall',
  grates: 'Grate',
  torches: 'Wall torch',
  drones: 'Crystal drone',
  beholders: 'Beholder',
  spawns: 'Spawn',
  goals: 'Goal',
  plates: 'Pressure plate',
  runes: 'Rune',
  sigils: 'Rune sigil',
  bridges: 'Bridge',
  lifts: 'Lift',
  conveyors: 'Conveyor',
  spikes: 'Spikes',
  portals: 'Portal',
  crates: 'Small crate',
  archers: 'Skeleton archer',
  pickups: 'Item',
};
let tool = 'floor',
  selected = null,
  hover = null,
  moveObject = null,
  gesture = null,
  space = false,
  expandedIssues = false,
  toastTimer;
const view3d = true;
let previewZoom = 1,
  previewAngle = model.map.camera ? LevelCamera.angle(model.map) : 0,
  previewDirty = true,
  previewRuntime = null,
  previewRenderer = null,
  previewPromise = null,
  previewLast = 0,
  previewFrame = 0;
let pickBounds = null,
  lastPointer = null,
  spatialCells = null;
const previewCamera = {
  x: (model.map.size - 1) / 2,
  z: (model.map.size - 1) / 2,
  mode: 'perspective',
  pitch: model.map.camera?.pitch ?? 50,
  fov: 45,
};
let previewTargetAngle = previewAngle,
  previewTargetPitch = previewCamera.pitch,
  cameraLast = 0;
let startViewPreview = null;
let fpsLast = 0,
  fpsElapsed = 0,
  fpsFrames = 0;
const panKeys = new Set(),
  panCodes = new Set([
    'KeyW',
    'KeyA',
    'KeyS',
    'KeyD',
    'ArrowUp',
    'ArrowLeft',
    'ArrowDown',
    'ArrowRight',
  ]);
const editingField = (target) =>
  target?.closest('input,select,textarea,[contenteditable]:not([contenteditable="false"])');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
// Direction groups of objects that R turns (see turnObjects).
const TURNABLE_GROUPS = new Set([
  'Belt',
  'Belt direction',
  'Grate direction',
  'Spike attachment',
  'Torch attachment',
  'Beam direction',
  'Gaze direction',
  'Barrel axis',
  'Direction',
]);
function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}
// Drawn palette icons for entities whose text glyph read poorly (32×34, tool colour as
// currentColor), in the same flat isometric style as the cube icons.
const iconDrawings = {
  torch:
    '<path d="M11 27h10v4H11Z" fill="#7d6a58"/><path d="M15 20h2v8h-2Z" fill="#a58a63"/><path d="M9 15h14l-3 6h-8Z" fill="#c6a575" stroke="#6d5433"/><path d="M16 2c5 5 6 9 3.5 12h-7C10 11 11 7 16 2Z" fill="#ff9a2e"/><path d="M16 7c2.5 3 3 5 1.5 7h-3c-1.5-2-1-4 1.5-7Z" fill="#ffe08a"/>',
  plate:
    '<path d="m16 12 14 7-14 7-14-7Z" fill="#8b9290" fill-opacity=".35" stroke="#a7b0ad" stroke-width="1.2"/><path d="M2 19v4l14 7 14-7v-4" fill="none" stroke="#a7b0ad" stroke-opacity=".6" stroke-width="1.2"/><ellipse cx="16" cy="19.5" rx="7.5" ry="3.8" fill="#3a2e2c"/><ellipse cx="16" cy="17.5" rx="6.5" ry="3.2" fill="currentColor" stroke="#fff" stroke-opacity=".35"/>',
  rune: '<path d="m16 12 14 7-14 7-14-7Z" fill="#3a3436" stroke="#a7b0ad" stroke-width="1.2"/><path d="m16 14.5 9 4.5-9 4.5-9-4.5Z" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="m16 17 4 2-4 2-4-2Z" fill="currentColor"/>',
  sigil:
    '<path d="m16 12 14 7-14 7-14-7Z" fill="#3a3436" stroke="#a7b0ad" stroke-width="1.2"/><path d="M20 4h-8l4 5-4 5h8" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/><path d="m16 16.5 5 2.5-5 2.5-5-2.5Z" fill="none" stroke="currentColor" stroke-width="1.4"/>',
  bridge:
    '<path d="M1 13h7v17H1ZM24 13h7v17h-7Z" fill="#8b9290" fill-opacity=".55" stroke="#a7b0ad" stroke-width="1.2"/><path d="M8 14h16v5H8Z" fill="currentColor" stroke="#6d5433" stroke-width="1.2"/><path d="M12 14v5m4-5v5m4-5v5" stroke="#6d5433" stroke-width="1.2"/>',
  lift: '<path d="M16 2 11 8h10ZM16 32l-5-6h10Z" fill="currentColor"/><path d="M16 9v4m0 8v4" stroke="currentColor" stroke-dasharray="2 2"/><path d="m16 12 13 5-13 5-13-5Z" fill="currentColor" fill-opacity=".45" stroke="currentColor" stroke-width="1.4"/><path d="M3 17v2l13 5 13-5v-2" fill="none" stroke="currentColor" stroke-opacity=".6"/>',
  conveyor:
    '<rect x="2" y="9" width="28" height="16" rx="8" fill="#2b2a2a" stroke="currentColor" stroke-width="1.6"/><path d="m8 13 4 4-4 4m7-8 4 4-4 4m7-8 4 4-4 4" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
  archer:
    '<path d="M22 3q9 14 0 28" fill="none" stroke="#c6a575" stroke-width="2.4"/><path d="M22 3v28" stroke="currentColor" stroke-opacity=".7"/><path d="M4 17h20m-4-4 4 4-4 4" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="9" cy="8" r="5" fill="currentColor"/><path d="M7 7h1m2 0h1" stroke="#142023" stroke-width="2" stroke-linecap="round"/><path d="M7 12v2m2-2v2m2-2v2" stroke="currentColor" stroke-width="1.2"/>',
  drone:
    '<path d="M16 1 23 13 16 33 9 13Z" fill="currentColor" fill-opacity=".5" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M9 13h14M16 1v32M12.5 7 16 13l3.5-6" fill="none" stroke="#fff" stroke-opacity=".45"/><ellipse cx="16" cy="17" rx="10" ry="3.2" fill="none" stroke="#c6a575" stroke-width="2.2"/><circle cx="7" cy="17" r="1.6" fill="currentColor"/><circle cx="25" cy="17" r="1.6" fill="currentColor"/>',
  shield:
    '<path d="M16 2 28 6v9c0 9-5 14-12 18C9 29 4 24 4 15V6Z" fill="currentColor" fill-opacity=".5" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M12 4v26m8-26v26" stroke="#6d5433" stroke-opacity=".7"/><circle cx="16" cy="15" r="3.5" fill="#c6a575" stroke="#6d5433"/>',
  sword:
    '<path d="M27 2 29 4 13 20 11 18Z" fill="#dfe6e8" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><path d="m8 15 9 9" stroke="#c6a575" stroke-width="3" stroke-linecap="round"/><path d="m11 22-5 5" stroke="#7d5a3a" stroke-width="3" stroke-linecap="round"/><circle cx="5" cy="28" r="2.4" fill="#c6a575"/>',
};
function toolIcon(id, glyph) {
  const icon = element('span', undefined, 'glyph');
  icon.setAttribute('aria-hidden', 'true');
  const cube =
    '<path d="M16 3 29 10 16 17 3 10Z" fill="currentColor" fill-opacity=".55"/><path d="M3 10v14l13 7V17Z" fill="currentColor" fill-opacity=".3"/><path d="m16 17 13-7v14l-13 7Z" fill="currentColor" fill-opacity=".18"/><path d="m16 3 13 7v14l-13 7-13-7V10Zm0 14v14M3 10l13 7 13-7" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>';
  let drawing = iconDrawings[id] || '';
  if (id === 'beholder')
    drawing =
      '<path d="m9 12-4-5m11 4V3m7 9 4-5M7 20H2m23 0h5m-19 6-5 4m15-4 5 4" fill="none" stroke="#9c766a" stroke-width="2.5"/><g fill="#e76c4d" stroke="#5d4140"><circle cx="5" cy="6" r="2.7"/><circle cx="16" cy="3" r="2.7"/><circle cx="27" cy="6" r="2.7"/></g><path d="m7 13 8-4 9 4 3 9-7 7H11l-6-7Z" fill="#826258" stroke="#c7a38b"/><path d="M8 20q8-11 16 0-8 11-16 0Z" fill="#ff6341" stroke="#3c292c" stroke-width="2"/><path d="m16 14-2 6 2 6 2-6Z" fill="#231d25"/>';
  if (id === 'grate')
    drawing =
      '<path d="M3 3h26v4H3ZM3 27h26v4H3Z" fill="currentColor"/><path d="M7 7v20m6-20v20m6-20v20m6-20v20" stroke="currentColor" stroke-width="2.5"/><path d="M5 5h1m20 0h1M5 29h1m20 0h1" stroke="#c6a575" stroke-width="2"/>';
  if (id === 'spikes')
    drawing =
      '<path d="M3 27 7 9l4 18 5-23 5 23 4-18 4 18Z" fill="currentColor" fill-opacity=".8" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M3 28h26v4H3Z" fill="currentColor" fill-opacity=".4" stroke="currentColor" stroke-width="1.3"/>';
  if (id === 'floor' || id === 'lava' || id.startsWith('color-'))
    drawing =
      cube +
      (id === 'floor'
        ? ''
        : '<text x="22" y="25" fill="currentColor" font-size="12" text-anchor="middle">' +
          glyph +
          '</text>');
  else if (id === 'crate-large')
    // Heavy crate: a full cube with braced boards and iron corner caps.
    drawing =
      cube +
      '<path d="M3 11 16 30M16 18 3 23M16 30 29 11M16 18l13 5" fill="none" stroke="currentColor" stroke-width="1.2" stroke-opacity=".75"/>' +
      [
        [16, 3],
        [3, 10],
        [29, 10],
        [16, 17],
        [3, 24],
        [29, 24],
        [16, 31],
      ]
        .map(
          ([x, y]) => `<rect x="${x - 2}" y="${y - 2}" width="4" height="4" fill="currentColor"/>`,
        )
        .join('');
  else if (id === 'barrel')
    // Barrel on its side: a bulging body with two hoops and an oval head facing the viewer.
    drawing =
      '<path d="M9 7h15c4 0 6 4 6 9s-2 9-6 9H9Z" fill="currentColor" fill-opacity=".45"/>' +
      '<path d="M9 7h15c4 0 6 4 6 9s-2 9-6 9H9" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>' +
      '<ellipse cx="9" cy="16" rx="5" ry="9" fill="currentColor" fill-opacity=".8" stroke="currentColor" stroke-width="1.4"/>' +
      '<path d="M15 7.2c1.4 2.4 2 5.3 2 8.8s-.6 6.4-2 8.8M23 7.2c1.4 2.4 2 5.3 2 8.8s-.6 6.4-2 8.8" fill="none" stroke="currentColor" stroke-width="2" stroke-opacity=".9"/>';
  else if (id.startsWith('spawn-'))
    drawing =
      cube +
      '<path d="M8 15c-3-1-4 0-4 3 0 2 1 4 2 5v3l5 3v-3c2 0 3-1 3-3 0-3-2-6-6-8Z" fill="currentColor"/><path d="m6 19 2 1v3l-2-1Zm4 2 2 1v3l-2-1Z" fill="#142023"/>';
  else if (id.startsWith('goal-'))
    drawing =
      '<path d="m16 9 14 8-14 8-14-8Z" fill="currentColor" fill-opacity=".22" stroke="currentColor" stroke-width="1.4"/><path d="M2 17v5l14 8 14-8v-5M16 25v5" fill="none" stroke="currentColor" stroke-opacity=".6"/><text x="16" y="19" fill="currentColor" font-size="15" text-anchor="middle">' +
      glyph +
      '</text>';
  else if (id.startsWith('portal-'))
    drawing =
      '<ellipse cx="16" cy="23" rx="13" ry="6" fill="currentColor" fill-opacity=".2" stroke="currentColor" stroke-width="1.8"/><ellipse cx="16" cy="17" rx="9" ry="4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-opacity=".65"/><ellipse cx="16" cy="10" rx="6" ry="2.5" fill="none" stroke="currentColor" stroke-opacity=".35"/><path d="M13 23q6-5 10 0t-12 2" fill="none" stroke="currentColor" stroke-width="1.5"/>';
  if (drawing) icon.innerHTML = '<svg viewBox="0 0 32 34" focusable="false">' + drawing + '</svg>';
  else icon.textContent = glyph;
  return icon;
}
function toast(message) {
  $('toast').textContent = message;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($('toast').hidden = true), 5000);
}
function save() {
  try {
    localStorage.setItem(L.DRAFT_KEY, JSON.stringify(model.map));
    if (sourceFilename) localStorage.setItem(filenameKey, sourceFilename);
    else localStorage.removeItem(filenameKey);
    $('save-status').textContent = '● Saved';
    $('save-status').className = 'valid';
    return true;
  } catch (error) {
    $('save-status').textContent = 'Not saved';
    $('save-status').className = 'invalid';
    toast('Could not save in this browser. Save the level to a file instead.');
    return false;
  }
}
function changed() {
  stopStartViewPreview();
  previewDirty = true;
  pickBounds = null;
  spatialCells = null;
  save();
  renderPanels();
  invalidate();
}
function edit(fn) {
  try {
    if (model.change(fn)) changed();
    else renderPanels();
  } catch (error) {
    toast(error.message);
    renderPanels();
  }
}
function selectTool(value) {
  stopStartViewPreview();
  // Switching tools (or Esc) cancels an object drag instead of dropping it.
  if (gesture?.drag) gesture.moving = false;
  finishGesture();
  tool = value;
  moveObject = null;
  $('viewport').classList.toggle('pan-tool', tool === 'pan');
  $('viewport').classList.toggle('move-tool', tool === 'select');
  for (const button of document.querySelectorAll('[data-tool]'))
    button.setAttribute('aria-pressed', String(button.dataset.tool === tool));
  $('active-tool').textContent = tools[tool]?.label || 'Move';
  $('grate-brush').hidden = tool !== 'grate';
  $('conveyor-brush').hidden = tool !== 'conveyor';
  $('bridge-brush').hidden = tool !== 'bridge';
  $('spike-brush').hidden = tool !== 'spikes';
  $('torch-brush').hidden = tool !== 'torch';
  refreshHover();
  invalidate();
}
for (const [name, items] of groups) {
  const group = element('section', undefined, 'tool-group');
  group.append(element('h2', name.toUpperCase()));
  const grid = element('div', undefined, 'tool-grid');
  for (const [id, glyph, label, color] of items) {
    const button = element('button', undefined, 'tool'),
      description = name + ' · ' + label;
    button.dataset.tool = id;
    button.title = description;
    button.setAttribute('aria-label', description);
    button.style.setProperty('--tool-color', color || '#a7bba4');
    button.append(toolIcon(id, glyph));
    grid.append(button);
  }
  group.append(grid);
  $('palette').append(group);
}
const panButton = element('button', '✥');
panButton.dataset.tool = 'pan';
panButton.title = 'Hand tool (H)';
panButton.setAttribute('aria-label', 'Hand tool');
document.querySelector('.basic-tools').append(panButton);
const orbitButton = element('button', '⟳');
orbitButton.dataset.tool = 'orbit';
orbitButton.title = 'Orbit camera · right mouse button';
orbitButton.setAttribute('aria-label', 'Orbit camera');
document.querySelector('.basic-tools').append(orbitButton);
// Native title tooltips cannot render keyboard keycaps.
for (const [i, button] of [...document.querySelectorAll('button[title]')].entries()) {
  const match = /^(.*?) \((Ctrl\+[ZY]|[VXFH])\)$/.exec(JellyEditorI18n.source(button, 'title'));
  if (!match) continue;
  const tooltip = element('span', undefined, 'shortcut-tooltip');
  tooltip.id = 'shortcut-tip-' + i;
  tooltip.setAttribute('role', 'tooltip');
  tooltip.append(document.createTextNode(match[1] + ' '));
  match[2].split('+').forEach((key, index) => {
    if (index) tooltip.append('+');
    tooltip.append(element('kbd', key));
  });
  button.removeAttribute('title');
  button.classList.add('has-shortcut');
  button.setAttribute('aria-describedby', tooltip.id);
  button.append(tooltip);
}

document
  .querySelectorAll('[data-tool]')
  .forEach((button) => (button.onclick = () => selectTool(button.dataset.tool)));
const colliderLabel = element('label', 'Colliders'),
  colliderToggle = element('input');
colliderToggle.type = 'checkbox';
colliderToggle.id = 'preview-colliders';
colliderLabel.prepend(colliderToggle);
document.querySelector('.camera-buttons').append(colliderLabel);
const projection = element('fieldset', undefined, 'projection-options');
projection.id = 'editor-projection';
projection.append(element('legend', 'Camera projection', 'visually-hidden'));
for (const [value, text] of [
  ['ortho', 'Isometric'],
  ['perspective', 'Perspective'],
]) {
  const label = element('label'),
    input = element('input');
  input.type = 'radio';
  input.name = 'camera-projection';
  input.value = value;
  input.checked = previewCamera.mode === value;
  input.onchange = () => {
    stopStartViewPreview();
    previewCamera.mode = input.value;
    refreshHover();
    invalidate();
  };
  label.append(input, element('span', text));
  projection.append(label);
}
document.querySelector('.camera-buttons').prepend(projection);
const spatialGridLabel = element('label', 'Grid'),
  spatialGrid = element('input');
spatialGrid.type = 'checkbox';
spatialGrid.checked = true;
spatialGrid.id = 'spatial-grid';
spatialGridLabel.prepend(spatialGrid);
document.querySelector('.camera-buttons').append(spatialGridLabel);
const zoomButtons = element('div', undefined, 'zoom-buttons');
for (const [id, text, factor, label] of [
  ['zoom-out', '−', 0.8, 'Zoom out'],
  ['zoom-in', '+', 1.25, 'Zoom in'],
]) {
  const button = element('button', text);
  button.id = id;
  button.title = label;
  button.setAttribute('aria-label', label);
  button.onclick = () => {
    stopStartViewPreview();
    previewZoom = Math.max(0.5, Math.min(3, previewZoom * factor));
    $('zoom-label').textContent = Math.round(previewZoom * 100) + '%';
    refreshHover();
  };
  zoomButtons.append(button);
  if (id === 'zoom-out') {
    const zoomLabel = element('span', '100%');
    zoomLabel.id = 'zoom-label';
    zoomButtons.append(zoomLabel);
  }
}
document.querySelector('.viewport-toolbar').insertBefore(zoomButtons, $('fit'));
const grateBrush = element('div', undefined, 'conveyor-brush');
grateBrush.id = 'grate-brush';
grateBrush.hidden = true;
const grateSettings = { axis: 'x', plane: 'vertical', offset: 0 };
function renderGrateBrush() {
  grateBrush.replaceChildren();
  grateControls(grateBrush, 'brush', grateSettings, (property, value) => {
    grateSettings[property] = value;
    renderGrateBrush();
    refreshHover();
    invalidate();
  });
}
renderGrateBrush();
document.querySelector('.viewport-toolbar').append(grateBrush);
const conveyorBrush = element('div', undefined, 'conveyor-brush');
conveyorBrush.id = 'conveyor-brush';
conveyorBrush.hidden = true;
const beltDirection = { value: '0,1' };
directionRadios(conveyorBrush, 'Belt', beltDirection.value, 'belt-direction', (v) => {
  beltDirection.value = v;
  refreshHover();
  invalidate();
});
conveyorBrush.dataset.object = 'conveyor-brush';
// Speed presets as colour swatches; the number still takes any speed, and the swatch of the
// nearest preset (the colour the belt will wear) follows it.
const beltPresetChoices = BELT_SPEEDS.map((p) => [p.speed, p.name, p.color, p.label]),
  beltPreset = (speed) => BELT_SPEEDS[beltTier(speed)].speed;
colorRadios(
  conveyorBrush,
  'Belt speed',
  BELT_SPEEDS[0].speed,
  beltPresetChoices,
  (v) => {
    beltSpeed.value = v;
    refreshHover();
    invalidate();
  },
  'belt-speed-brush',
);
const speedLabel = element('label', 'cells/s '),
  beltSpeed = element('input');
beltSpeed.id = 'belt-speed';
beltSpeed.type = 'number';
beltSpeed.min = '.2';
beltSpeed.max = '2.5';
beltSpeed.step = '.1';
beltSpeed.value = String(BELT_SPEEDS[0].speed);
beltSpeed.setAttribute('aria-label', 'Conveyor speed');
beltSpeed.oninput = () => {
  const preset = String(beltPreset(Number(beltSpeed.value) || 0.85));
  for (const input of document.querySelectorAll('input[name="belt-speed-brush"]'))
    input.checked = input.value === preset;
};
speedLabel.append(beltSpeed);
conveyorBrush.append(speedLabel);
document.querySelector('.viewport-toolbar').append(conveyorBrush);
const bridgeBrush = element('div', undefined, 'conveyor-brush');
bridgeBrush.id = 'bridge-brush';
bridgeBrush.hidden = true;
bridgeBrush.dataset.object = 'bridge-brush';
const bridgeColor = { value: '' },
  bridgeColors = [
    ['', 'Plain wooden', '#cba778'],
    ...L.characters.map((c, i) => [String(i), c.name, c.color]),
  ];
colorRadios(
  bridgeBrush,
  'Bridge material',
  bridgeColor.value,
  bridgeColors,
  (v) => {
    bridgeColor.value = v;
    refreshHover();
    invalidate();
  },
  'bridge-color-brush',
);
document.querySelector('.viewport-toolbar').append(bridgeBrush);
const spikeColors = [
  ['', 'Neutral', '#d4dbe5'],
  ...L.characters.map((c, i) => [String(i), c.name, c.color]),
];
const spikeBrush = element('div', undefined, 'conveyor-brush');
spikeBrush.id = 'spike-brush';
spikeBrush.hidden = true;
const spikeFace = { value: 'auto' },
  spikeColor = { value: '' };
faceRadios(
  spikeBrush,
  'Spike attachment',
  spikeFace.value,
  'spike-face',
  (v) => {
    spikeFace.value = v;
    refreshHover();
    invalidate();
  },
  true,
  true,
);
document.querySelector('.viewport-toolbar').append(spikeBrush);
spikeBrush.dataset.object = 'spike-brush';
colorRadios(spikeBrush, 'Spike color', spikeColor.value, spikeColors, (v) => {
  spikeColor.value = v;
  refreshHover();
  invalidate();
});
const torchBrush = element('div', undefined, 'conveyor-brush'),
  torchFace = { value: 'auto' };
torchBrush.id = 'torch-brush';
torchBrush.hidden = true;
faceRadios(
  torchBrush,
  'Torch attachment',
  torchFace.value,
  'torch-face',
  (v) => {
    torchFace.value = v;
    refreshHover();
    invalidate();
  },
  false,
  true,
);
document.querySelector('.viewport-toolbar').append(torchBrush);
const placementMode = element('select');
placementMode.id = 'placement-mode';
placementMode.setAttribute('aria-label', 'Placement mode');
for (const [value, text] of [
  ['face', 'On face'],
  ['layer', 'On layer Y'],
]) {
  const option = element('option', text);
  option.value = value;
  placementMode.append(option);
}
document.querySelector('.height-control').after(placementMode);
$('brush-height').replaceChildren(
  ...Array.from({ length: 15 }, (_, i) => {
    const option = element('option', `Y ${i - 2}`);
    option.value = i - 2;
    return option;
  }),
);
$('brush-height').value = '0';
// Palette tool id for a placed object, to reuse its icon and colour.
function objectTool(key, index, p) {
  if (key === 'blocks')
    return p.lava ? 'lava' : p.color !== undefined ? 'color-' + p.color : 'floor';
  if (key === 'tiles') return 'floor';
  if (key === 'walls') return p.half < 0.4 ? 'torch' : 'floor';
  if (key === 'spawns') return 'spawn-' + index;
  if (key === 'goals') return 'goal-' + index;
  if (key === 'portals') return 'portal-' + p.color;
  if (key === 'crates') return p.barrel ? 'barrel' : p.large ? 'crate-large' : 'crate';
  if (key === 'pickups') return p.kind;
  return {
    grates: 'grate',
    torches: 'torch',
    drones: 'drone',
    beholders: 'beholder',
    plates: 'plate',
    runes: 'rune',
    sigils: 'sigil',
    bridges: 'bridge',
    lifts: 'lift',
    conveyors: 'conveyor',
    spikes: 'spikes',
    archers: 'archer',
  }[key];
}
function cellObjects(x, z, y) {
  const result = [];
  for (const key of [
    'blocks',
    'tiles',
    'walls',
    'grates',
    'torches',
    'drones',
    'beholders',
    'spawns',
    'goals',
    'plates',
    'runes',
    'sigils',
    'bridges',
    'lifts',
    'conveyors',
    'spikes',
    'portals',
    'crates',
    'archers',
    'pickups',
  ])
    model.map[key].forEach((p, index) => {
      if (
        p &&
        p.x === x &&
        p.z === z &&
        (y === undefined ||
          Math.abs((p.y ?? p.base ?? p.height ?? L.surfaceY(model.map, x, z) ?? 0) - y) < 0.01)
      )
        result.push({ key, index, p });
    });
  return result;
}
function field(card, label, value, options, onChange) {
  const row = element('label', label),
    control = element(options?.values ? 'select' : 'input');
  if (/(?:^| · )[XYZ]$/.test(label)) {
    row.className = 'coordinate-field';
    row.textContent = label.slice(-1);
  }
  if (options?.values)
    for (const [v, name] of options.values) {
      const option = element('option', name);
      option.value = v;
      control.append(option);
    }
  else {
    control.type = 'number';
    control.min = options?.min ?? 0;
    control.max = options?.max ?? 3;
    control.step = options?.step ?? 1;
  }
  control.id = `property-${card.dataset.object}-${card.querySelectorAll('input,select').length}`;
  control.value = value;
  control.setAttribute('aria-label', label);
  control.onchange = () => {
    const focused = document.activeElement === control;
    onChange(options?.values ? control.value : Number(control.value));
    // Property edits rebuild the inspector. Keep repeated key presses on the new input.
    if (focused) $(control.id)?.focus({ preventScroll: true });
  };
  row.append(control);
  card.append(row);
  return control;
}
function faceRadios(card, title, value, name, onChange, top = false, auto = false) {
  const choices = [
    ...(auto ? [['auto', 'A', 'Automatic face']] : []),
    ...(top ? [['top', '⊥', 'Floor · up', '+Y']] : []),
    ['north', '↑', 'North', '−Z'],
    ['east', '→', 'East', '+X'],
    ['south', '↓', 'South', '+Z'],
    ['west', '←', 'West', '−X'],
  ];
  directionRadios(card, title, value, name, onChange, choices);
}
function directionRadios(
  card,
  title,
  value,
  name,
  onChange,
  choices = [
    ['0,-1', '↑', 'North', '−Z'],
    ['1,0', '→', 'East', '+X'],
    ['0,1', '↓', 'South', '+Z'],
    ['-1,0', '←', 'West', '−X'],
  ],
) {
  const group = element('fieldset', undefined, 'block-colors direction-radios'),
    options = element('div', undefined, 'direction-options'),
    legend = element('legend', title);
  // Groups the R key turns show its keys, with turning arrows for the action.
  if (TURNABLE_GROUPS.has(title)) {
    const keys = element('span', undefined, 'turn-keys'),
      hint = 'R turns clockwise, Shift+R counterclockwise';
    keys.title = hint;
    keys.setAttribute('aria-label', hint);
    keys.setAttribute('role', 'note');
    const arrow = (glyph) => {
      const icon = element('span', glyph, 'turn-arrow');
      icon.setAttribute('aria-hidden', 'true');
      return icon;
    };
    keys.append(arrow('↻'), element('kbd', 'R'), arrow('↺'), element('kbd', 'Shift'), '+');
    keys.append(element('kbd', 'R'));
    legend.append(keys);
  }
  group.append(legend);
  for (const [v, arrow, label, axis] of choices) {
    const row = element('label'),
      input = element('input'),
      icon = element('span', arrow),
      description = axis && !label.includes(axis) ? `${label} · ${axis}` : label;
    input.type = 'radio';
    input.name = name;
    input.value = v;
    input.checked = v === value;
    input.setAttribute('aria-label', description);
    row.title = description;
    input.onchange = () => {
      const focused = document.activeElement === input;
      onChange(v);
      if (focused)
        document
          .querySelector('input[name="' + name + '"][value="' + v + '"]')
          ?.focus({ preventScroll: true });
    };
    if (axis) {
      row.classList.add('axis-option');
      row.style.setProperty('--axis-color', axisColors[axis.at(-1)]);
      icon.append(element('small', axis));
    }
    row.append(input, icon);
    options.append(row);
  }
  group.append(options);
  card.append(group);
  return group;
}
function droneAxisControls(card, p, onChange) {
  const group = element('fieldset', undefined, 'block-colors direction-radios'),
    options = element('div', undefined, 'direction-options');
  group.append(element('legend', 'Follow axes'));
  for (const axis of ['x', 'y', 'z']) {
    const row = element('label', undefined, 'axis-option'),
      input = element('input'),
      letter = axis.toUpperCase();
    row.style.setProperty('--axis-color', axisColors[letter]);
    input.type = 'checkbox';
    input.name = 'follow-' + card.dataset.object;
    input.id = input.name + '-' + axis;
    input.value = axis;
    input.checked = p.follow?.includes(axis) ?? false;
    input.setAttribute('aria-label', 'Follow along ' + letter);
    row.title = 'Follow along ' + letter;
    input.onchange = () => {
      const focused = document.activeElement === input;
      onChange(['x', 'y', 'z'].filter((a) => (a === axis ? input.checked : p.follow?.includes(a))));
      if (focused) document.getElementById(input.id)?.focus({ preventScroll: true });
    };
    row.append(input, element('span', letter));
    options.append(row);
  }
  group.append(options);
  card.append(
    group,
    element(
      'p',
      'Enabled axes follow the target. Without a target, the drone stays in place. Hover height is preserved.',
      'empty-state',
    ),
  );
}
function grateControls(card, name, p, onChange) {
  directionRadios(
    card,
    'Grate plane',
    p.plane ?? 'vertical',
    'grate-plane-' + name,
    (v) => onChange('plane', v),
    [
      ['vertical', '▥', 'Vertical'],
      ['horizontal', '▱', 'Horizontal'],
    ],
  );
  directionRadios(
    card,
    'Grate direction',
    p.axis,
    'grate-axis-' + name,
    (v) => onChange('axis', v),
    grateAxes,
  );
  const sides =
    p.plane === 'horizontal'
      ? [
          ['⊥', 'Bottom boundary', '−Y'],
          ['⊤', 'Top boundary', '+Y'],
        ]
      : p.axis === 'z'
        ? [
            ['←', 'West boundary', '−X'],
            ['→', 'East boundary', '+X'],
          ]
        : [
            ['↑', 'North boundary', '−Z'],
            ['↓', 'South boundary', '+Z'],
          ];
  directionRadios(
    card,
    'Position in cell',
    String(p.offset ?? 0),
    'grate-offset-' + name,
    (v) => onChange('offset', Number(v)),
    [
      ['-0.5', ...sides[0]],
      ['0', '⊙', 'Cell centre'],
      ['0.5', ...sides[1]],
    ],
  );
}
function colorRadios(
  card,
  title,
  value,
  choices,
  onChange,
  groupName = 'color-' + card.dataset.object,
) {
  const group = element('fieldset', undefined, 'block-colors'),
    options = element('div', undefined, 'color-options');
  group.append(element('legend', title));
  for (const [v, name, color, text] of choices) {
    const label = element('label', undefined, 'color-swatch'),
      input = element('input');
    // A short mark on the swatch (a speed preset's ×2) where the colour alone says too little.
    if (text) label.append(element('span', text));
    label.style.setProperty('--swatch', color);
    label.title = name;
    input.type = 'radio';
    input.name = groupName;
    input.value = String(v);
    input.checked = String(v) === String(value);
    input.setAttribute('aria-label', name);
    input.onchange = () => {
      const focused = document.activeElement === input;
      const nextName = onChange(v) || input.name;
      if (focused)
        document
          .querySelector('input[name="' + nextName + '"][value="' + v + '"]')
          ?.focus({ preventScroll: true });
    };
    label.append(input);
    options.append(label);
  }
  group.append(options);
  card.append(group);
}
// Card title buttons: line icons, with the localized action kept for tooltips and screen readers.
const cardActionIcons = {
  move: 'M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3',
  delete: 'M4 7h16M10 3h4M6 7l1 13h10l1-13M10 11v6M14 11v6',
};
function cardAction(kind, label) {
  const button = element('button', undefined, 'card-action ' + kind);
  button.type = 'button';
  button.title = label;
  button.setAttribute('aria-label', label);
  button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${cardActionIcons[kind]}"/></svg>`;
  return button;
}
const runeOps = [
  ['=', '=', 'Sum equals the number'],
  ['>', '>', 'Sum is greater than the number'],
  ['<', '<', 'Sum is less than the number'],
];
// Rune and sigil cards: the group colour, then the condition where it lives (the sigil, or a
// lone rune), and how the group stands.
function runeProperties(card, key, index, p, set) {
  colorRadios(
    card,
    'Group',
    p.color,
    Object.entries(plateGroupNames).map(([v, name]) => [v, name, triggerColors[v]]),
    (v) => set('color', v),
  );
  const group = L.runeGroups(model.map).find((g) => g.color === p.color),
    count = group?.runes.length ?? 0,
    owns = key === 'sigils' || (count === 1 && !group?.sigil);
  if (owns) {
    directionRadios(
      card,
      'Face sum condition',
      p.op || '=',
      'rune-op-' + card.dataset.object,
      (v) =>
        edit((map) => {
          map[key][index].op = v;
          map[key][index].value ??= 6;
        }),
      runeOps,
    );
    field(card, 'Number', p.value ?? 6, { min: 1, max: 24 }, (v) =>
      edit((map) => {
        map[key][index].value = Math.max(1, Math.min(24, Math.round(v) || 1));
        map[key][index].op ??= '=';
      }),
    );
  }
  const links = [
    ...model.map.bridges,
    ...model.map.spikes,
    ...model.map.lifts,
    ...model.map.drones.filter((d) => d.beamMode?.startsWith('trigger-')),
  ].filter((b) => b.plate && plateGroup(b.plate) === p.color).length;
  card.append(
    element(
      'p',
      `Runes in group: ${count} · ${group?.value != null ? runeLabel(group.op, group.value, count === 1 && !group.sigil) : 'no condition set'} · mechanisms: ${links}. ${
        owns
          ? 'Jellies stand on every rune of the group; when the sum of their values meets the condition, the group fires like a pressure plate. A cube and a D20 count their top face, a D4 its top corner, a meeple, pawn or LEGO brick 1.'
          : 'The sigil of its colour sets the group condition.'
      }`,
      'empty-state',
    ),
  );
}
function renderProperties() {
  const root = $('properties');
  root.replaceChildren();
  $('selected-coords').textContent = selected
    ? `${selected.x} / ${selected.y ?? 0} / ${selected.z}`
    : '—';
  if (!selected) {
    root.append(element('p', 'Select a cell on the map.', 'empty-state'));
    return;
  }
  const items = cellObjects(selected.x, selected.z, selected.y);
  if (!items.length) {
    root.append(element('p', 'Empty', 'empty-state'));
    return;
  }
  for (const { key, index, p } of items) {
    const card = element('div', undefined, 'object-card'),
      head = element('div', undefined, 'object-head');
    card.dataset.object = `${key}-${index}`;
    let label = labels[key];
    if (key === 'blocks' && p.color !== undefined) label = 'Energy block';
    if (key === 'blocks' && p.lava) label = 'Lava';
    if (key === 'spawns' || key === 'goals') label += ` · ${names[index]}`;
    if (key === 'pickups') label = p.kind === 'shield' ? 'Wooden shield' : 'Iron sword';
    if (key === 'walls' && p.half < 0.4) label = 'Torch';
    if (key === 'crates' && p.large) label = p.barrel ? 'Barrel' : 'Large crate';
    // The same icon and colour as the palette tool that places this object.
    const tool = tools[objectTool(key, index, p)],
      marker = tool ? toolIcon(objectTool(key, index, p), tool.glyph) : element('span', '◇');
    marker.classList.add('marker');
    head.style.setProperty('--tool-color', tool?.color || '#a7bba4');
    head.append(marker, element('span', label));
    card.append(head);
    const set = (property, value) =>
      edit((map) => {
        map[key][index][property] = value;
      });
    if (key === 'spawns' || key === 'goals')
      colorRadios(
        card,
        'Color',
        index,
        L.characters.map((c, i) => [i, c.name, c.color]),
        (v) => {
          edit((map) => {
            const target = Number(v);
            [map[key][index], map[key][target]] = [map[key][target], map[key][index]];
          });
          return 'color-' + key + '-' + v;
        },
      );
    if (key === 'blocks' || key === 'grates')
      for (const axis of ['x', 'y', 'z'])
        field(
          card,
          axis.toUpperCase(),
          p[axis],
          {
            min: axis === 'y' ? -2 : -Number.MAX_SAFE_INTEGER,
            max: axis === 'y' ? 12 : Number.MAX_SAFE_INTEGER,
          },
          (value) => {
            const q = { ...p, [axis]: value };
            try {
              if (model.move(key, index, q.x, q.z, q.y)) {
                selected = q;
                changed();
              }
            } catch (error) {
              toast(error.message);
              renderPanels();
            }
          },
        );
    if (key === 'blocks') {
      const palette = element('fieldset', undefined, 'block-colors');
      palette.append(element('legend', 'Block color'));
      const options = element('div', undefined, 'color-options');
      for (const [value, name, color] of [
        ['', 'Plain stone', '#918878'],
        ...L.characters.map((c, i) => [String(i), c.name, c.color]),
        ['lava', 'Lava', '#ff6a1a'],
      ]) {
        const label = element('label', undefined, 'color-swatch'),
          radio = element('input');
        label.style.setProperty('--swatch', color);
        label.title = name;
        radio.type = 'radio';
        radio.name = 'block-color-' + index;
        radio.id = 'block-color-' + index + '-' + (value || 'stone');
        radio.value = value;
        radio.checked = (p.lava ? 'lava' : String(p.color ?? '')) === value;
        radio.setAttribute('aria-label', name);
        radio.onchange = () => {
          const focused = document.activeElement === radio;
          edit((map) => {
            const block = map.blocks[index];
            delete block.color;
            delete block.lava;
            if (value === 'lava') block.lava = true;
            else if (value !== '') block.color = Number(value);
          });
          if (focused) $(radio.id)?.focus({ preventScroll: true });
        };
        label.append(radio);
        options.append(label);
      }
      palette.append(options);
      card.append(palette);
      if (p.color !== undefined)
        card.append(
          element('p', `Only passes ${names[p.color]}. Crates cannot pass.`, 'empty-state'),
        );
      if (p.lava) card.append(element('p', 'Jellies burn; crates ride across.', 'empty-state'));
    }
    if (key === 'tiles')
      field(card, 'Floor height', p.height, { min: 0, max: 3 }, (value) =>
        edit(() => model.paint('floor', p.x, p.z, { height: value })),
      );
    if (key === 'torches') {
      faceRadios(card, 'Torch attachment', p.face, 'face-' + card.dataset.object, (v) =>
        set('face', v),
      );
      for (const axis of ['x', 'y', 'z'])
        field(
          card,
          'Torch · ' + axis.toUpperCase(),
          p[axis],
          {
            min: axis === 'y' ? -2 : -Number.MAX_SAFE_INTEGER,
            max: axis === 'y' ? 12 : Number.MAX_SAFE_INTEGER,
          },
          (value) => {
            const q = { ...p, [axis]: value };
            try {
              if (model.move(key, index, q.x, q.z, q.y)) {
                selected = { x: q.x, y: q.y, z: q.z };
                changed();
              }
            } catch (error) {
              toast(error.message);
              renderPanels();
            }
          },
        );
    }
    if (key === 'drones') {
      colorRadios(
        card,
        'Drone target',
        p.target,
        [[-1, 'No target', '#a5adb3'], ...L.characters.map((c, i) => [i, c.name, c.color])],
        (v) => set('target', Number(v)),
        'target-' + card.dataset.object,
      );
      droneAxisControls(card, p, (follow) => set('follow', follow));
      directionRadios(
        card,
        'Beam aiming',
        p.direction ? 'fixed' : 'target',
        'aim-mode-' + card.dataset.object,
        (v) =>
          edit((map) => {
            if (v === 'fixed') map.drones[index].direction = 'south';
            else delete map.drones[index].direction;
          }),
        [
          ['target', 'Track target', 'Track target'],
          ['fixed', 'Fixed direction', 'Fixed direction'],
        ],
      ).classList.add('text-radios');
      if (p.direction)
        faceRadios(
          card,
          'Beam direction',
          p.direction,
          'beam-direction-' + card.dataset.object,
          (v) => set('direction', v),
        );
      directionRadios(
        card,
        'Laser beam',
        p.beamMode ?? 'always',
        'beam-mode-' + card.dataset.object,
        (v) =>
          edit((map) => {
            const d = map.drones[index];
            if (v === 'always') delete d.beamMode;
            else d.beamMode = v;
            if (v.startsWith('trigger-') && !d.plate) d.plate = triggerSources()[0]?.color || '';
          }),
        [
          ['always', 'Always on', 'Always on'],
          ['off', 'Always off', 'Always off'],
          ['trigger-on', 'On with trigger', 'Enable beam with trigger'],
          ['trigger-off', 'Off with trigger', 'Disable beam with trigger'],
        ],
      ).classList.add('text-radios');
      if (p.beamMode?.startsWith('trigger-')) {
        colorRadios(
          card,
          'Trigger group',
          plateGroupValue(p.plate) || '',
          [
            ['', 'None', '#777e78'],
            ...plateGroupOptions().map(([v, name]) => [
              v,
              name,
              L.portalColor(v)?.color || '#777e78',
            ]),
            ...(p.plate && !triggerSources().some((q) => q.id === p.plate || q.color === p.plate)
              ? [[p.plate, 'Trigger deleted', '#777e78']]
              : []),
          ],
          (v) =>
            edit((map) => {
              if (v) map.drones[index].plate = v;
              else delete map.drones[index].plate;
            }),
          'beam-trigger-' + card.dataset.object,
        );
      }
      card.append(
        element(
          'p',
          p.direction
            ? 'The fixed beam keeps its direction as the drone moves and works without a target.'
            : 'The beam aims at the selected target. Without a target, no beam is emitted.',
          'empty-state',
        ),
      );
      colorRadios(
        card,
        'Beam color',
        p.color,
        L.characters.map((c, i) => [i, c.name, c.color]),
        (v) => set('color', Number(v)),
      );
      field(card, 'Hover height', p.hover, { min: 0, max: 6, step: 0.1 }, (v) => set('hover', v));
      for (const axis of ['x', 'y', 'z'])
        field(
          card,
          'Drone · ' + axis.toUpperCase(),
          p[axis],
          {
            min: axis === 'y' ? -2 : -Number.MAX_SAFE_INTEGER,
            max: axis === 'y' ? 12 : Number.MAX_SAFE_INTEGER,
          },
          (value) => {
            const q = { ...p, [axis]: value };
            try {
              if (model.move(key, index, q.x, q.z, q.y)) {
                selected = { x: q.x, y: q.y, z: q.z };
                changed();
              }
            } catch (error) {
              toast(error.message);
              renderPanels();
            }
          },
        );
    }
    if (key === 'beholders') {
      directionRadios(
        card,
        'Gaze direction',
        `${p.dx},${p.dz}`,
        'gaze-' + card.dataset.object,
        (v) =>
          edit((map) => {
            const [dx, dz] = v.split(',').map(Number);
            Object.assign(map.beholders[index], { dx, dz });
          }),
      );
      colorRadios(
        card,
        'Sleep',
        plateGroupValue(p.sleep) || '',
        triggerGroupChoices(p.sleep, 'Always awake'),
        (v) =>
          edit((map) => {
            if (v) map.beholders[index].sleep = v;
            else delete map.beholders[index].sleep;
          }),
        'sleep-' + card.dataset.object,
      );
      card.append(
        element(
          'p',
          'Activates its group while a living jelly crosses the beam. Walls and crates block sight. While its sleep group is active, the beholder sleeps and does not look; the eyes on its stalks show that colour.',
          'empty-state',
        ),
      );
    }
    if (key === 'plates' || key === 'beholders') {
      colorRadios(
        card,
        'Color',
        p.color,
        [
          ['green', 'Green', colors[0]],
          ['blue', 'Blue', colors[1]],
          ['red', 'Red', colors[2]],
          ['violet', 'Violet', colors[3]],
          ['amber', 'Gold', '#edb65b'],
          ['dark', 'Stone grey', '#777e78'],
        ],
        (v) => set('color', v),
      );
      card.append(
        element(
          'p',
          `${plateGroupNames[p.color]} · triggers: ${[...model.map.bridges, ...model.map.spikes, ...model.map.lifts, ...model.map.drones.filter((d) => d.beamMode?.startsWith('trigger-'))].filter((b) => b.plate && plateGroup(b.plate) === p.color).length + model.map.beholders.filter((b) => b.sleep && plateGroup(b.sleep) === p.color).length}`,
          'empty-state',
        ),
      );
    }
    if (key === 'runes' || key === 'sigils') runeProperties(card, key, index, p, set);
    if (key === 'bridges') {
      colorRadios(
        card,
        'Bridge material',
        p.color ?? '',
        bridgeColors,
        (v) =>
          edit((map) => {
            if (v === '') delete map.bridges[index].color;
            else map.bridges[index].color = Number(v);
          }),
        'bridge-color-' + card.dataset.object,
      );
      colorRadios(
        card,
        'Pressure plate group',
        plateGroupValue(p.plate) || '',
        [
          ['', 'None', '#777e78'],
          ...plateGroupOptions().map(([v, name]) => [
            v,
            name,
            L.portalColor(v)?.color || '#777e78',
          ]),
        ],
        (v) => set('plate', v),
        'trigger-' + card.dataset.object,
      );
    }
    if (key === 'lifts') {
      field(card, 'Lower level', p.base, { min: -2, max: 12 }, (v) =>
        edit((map) => {
          map.lifts[index].base = v;
          map.lifts[index].y = v;
          model.cube(p.x, v, p.z);
        }),
      );
      field(card, 'Upper level', p.top, { min: -2, max: 12 }, (v) => set('top', v));
      colorRadios(
        card,
        'Triggering',
        plateGroupValue(p.plate) || '',
        triggerGroupChoices(p.plate, 'On entry'),
        (v) =>
          edit((map) => {
            if (v) map.lifts[index].plate = v;
            else delete map.lifts[index].plate;
          }),
        'trigger-' + card.dataset.object,
      );
    }
    if (key === 'spikes') {
      colorRadios(card, 'Spike color', p.color ?? '', spikeColors, (v) =>
        edit((map) => {
          if (v === '') delete map.spikes[index].color;
          else map.spikes[index].color = Number(v);
        }),
      );
      faceRadios(
        card,
        'Spike attachment',
        p.face || 'top',
        'face-' + card.dataset.object,
        (v) =>
          edit((map) => {
            if (v === 'top') delete map.spikes[index].face;
            else map.spikes[index].face = v;
          }),
        true,
      );
      field(
        card,
        'Y attachment',
        p.y ?? L.surfaceY(model.map, p.x, p.z) ?? 0,
        { min: -2, max: 12 },
        (v) => {
          try {
            if (model.move('spikes', index, p.x, p.z, v)) {
              selected = { x: p.x, y: v, z: p.z };
              changed();
            }
          } catch (error) {
            toast(error.message);
            renderPanels();
          }
        },
      );
      colorRadios(
        card,
        'Pressure plate group',
        plateGroupValue(p.plate) || '',
        [
          ['', 'No pressure plate', '#d4dbe5'],
          ...plateGroupOptions().map(([value, name]) => [value, name, triggerColors[value]]),
          ...(p.plate && !triggerSources().some((b) => b.id === p.plate || b.color === p.plate)
            ? [[p.plate, 'Pressure plate removed', '#777e78']]
            : []),
        ],
        (v) =>
          edit((map) => {
            if (v) map.spikes[index].plate = v;
            else delete map.spikes[index].plate;
          }),
        'trigger-' + card.dataset.object,
      );
      field(
        card,
        'Cycle, s (0 — constant)',
        p.cycle ?? 5.8,
        { min: 0, max: 3600, step: 0.1 },
        (v) => set('cycle', v),
      ).disabled = !!p.plate;
      const enabledRow = element('label', 'Enabled'),
        enabled = element('input');
      enabled.type = 'checkbox';
      enabled.checked = p.enabled !== false;
      enabled.setAttribute('aria-label', 'Enabled');
      enabled.disabled = !!p.plate;
      enabled.onchange = () => {
        const focused = document.activeElement === enabled;
        set('enabled', enabled.checked);
        if (focused)
          document
            .querySelector('[data-object="spikes-' + index + '"] input[type="checkbox"]')
            ?.focus({ preventScroll: true });
      };
      enabledRow.append(enabled);
      card.append(enabledRow);
      field(card, 'Cycle offset, s', p.offset, { min: 0, max: 3600, step: 0.1 }, (v) =>
        set('offset', v),
      ).disabled = !!p.plate || p.cycle === 0;
      card.append(
        element(
          'p',
          p.plate
            ? 'Spikes extend while the plate is pressed.'
            : p.cycle === 0
              ? 'The checkbox sets the constant state.'
              : 'The checkbox sets the initial cycle state.',
          'empty-state',
        ),
      );
    }
    if (key === 'portals') {
      colorRadios(
        card,
        'Portal color',
        p.color,
        L.portalColors.map((p) => [p.id, p.name, p.color]),
        (v) => set('color', v),
      );
      const chain = model.map.portals.filter((q) => q.color === p.color),
        order = chain.indexOf(p) + 1;
      field(card, 'Chain order', order, { min: 1, max: chain.length }, (v) => {
        try {
          if (model.orderPortal(index, v)) {
            changed();
            document
              .querySelector('#properties [data-object^="portals-"] input')
              ?.focus({ preventScroll: true });
          }
        } catch (error) {
          toast(error.message);
          renderPanels();
        }
      });
      card.append(
        element(
          'p',
          chain.length > 1
            ? `Transition ${order} → ${(order % chain.length) + 1}`
            : 'Add another portal of this color.',
          'empty-state',
        ),
      );
    }
    if (key === 'grates') {
      grateControls(card, card.dataset.object, p, set);
      card.append(
        element(
          'p',
          'Slimes pass through the grate. Crates and other objects are blocked.',
          'empty-state',
        ),
      );
    }
    if (key === 'conveyors') {
      directionRadios(
        card,
        'Belt direction',
        `${p.dx},${p.dz}`,
        'direction-' + card.dataset.object,
        (v) => {
          beltDirection.value = v;
          document
            .querySelectorAll('input[name="belt-direction"]')
            .forEach((input) => (input.checked = input.value === v));
          edit((map) => {
            [map.conveyors[index].dx, map.conveyors[index].dz] = v.split(',').map(Number);
          });
        },
      );
      const speedTo = (v) => {
        beltSpeed.value = v;
        beltSpeed.oninput();
        set('speed', v);
      };
      colorRadios(
        card,
        'Belt speed',
        beltPreset(p.speed),
        beltPresetChoices,
        speedTo,
        'belt-speed-' + card.dataset.object,
      );
      field(card, 'Belt speed, cells/s', p.speed, { min: 0.2, max: 2.5, step: 0.1 }, speedTo);
    }
    if (key === 'crates' && p.barrel)
      directionRadios(
        card,
        'Barrel axis',
        p.barrel,
        'barrel-axis-' + card.dataset.object,
        (v) =>
          edit((map) => {
            map.crates[index].barrel = v;
          }),
        [
          ['x', '↔', 'Along X: rolls along Z', 'X'],
          ['z', '↕', 'Along Z: rolls along X', 'Z'],
        ],
      );
    if (key === 'archers') {
      directionRadios(
        card,
        'Direction',
        `${p.dx},${p.dz}`,
        'direction-' + card.dataset.object,
        (v) =>
          edit((map) => {
            [map.archers[index].dx, map.archers[index].dz] = v.split(',').map(Number);
          }),
      );
      field(card, 'Shot interval, s', p.interval, { min: 0.6, max: 10, step: 0.1 }, (v) =>
        set('interval', v),
      );
      field(card, 'First shot, s', p.firstShot, { min: 0.1, max: 10, step: 0.1 }, (v) =>
        set('firstShot', v),
      );
    }
    const actions = element('span', undefined, 'object-actions');
    if (key !== 'tiles') {
      const move = cardAction('move', 'Move object');
      move.onclick = () => {
        selectTool('select');
        moveObject = { key, index };
        $('active-tool').replaceChildren(
          document.createTextNode('Select a new cell · '),
          element('kbd', 'Esc'),
          document.createTextNode(' — cancel'),
        );
      };
      actions.append(move);
    }
    const remove = cardAction('delete', key === 'tiles' ? 'Remove floor' : 'Delete');
    remove.onclick = () => {
      if (model.remove(key, index)) changed();
    };
    actions.append(remove);
    head.append(actions);
    root.append(card);
  }
}
function renderIssues() {
  const errors = L.issues(model.map),
    root = $('issues');
  root.replaceChildren();
  $('validate').textContent = errors.length ? `⚠ Issues: ${errors.length}` : '✓ Ready to play';
  $('validate').className = 'validation-button ' + (errors.length ? 'invalid' : 'valid');
  const checklist = element('ul', undefined, 'readiness-checklist');
  const checks = [
    [model.map.spawns.some(Boolean), 'At least one character added'],
    [
      model.map.spawns.some(Boolean) && model.map.spawns.every((p, i) => !p || model.map.goals[i]),
      'Each character has a goal',
    ],
    [!errors.length, 'Object placement and connections are valid'],
  ];
  for (const [passed, label] of checks) {
    const item = element('li', undefined, passed ? 'valid' : 'invalid'),
      mark = element('span', passed ? '☑' : '☐', 'checklist-mark');
    mark.setAttribute('aria-hidden', 'true');
    item.append(mark, element('span', label));
    item.setAttribute('aria-label', label + ' · ' + (passed ? 'Complete' : 'Incomplete'));
    checklist.append(item);
  }
  root.append(checklist);
  if (!errors.length) return;
  const list = element('ul');
  for (const error of errors.slice(0, expandedIssues ? 100 : 3)) list.append(element('li', error));
  root.append(list);
  if (errors.length > 3 && !expandedIssues) {
    const more = element('button', `More ${errors.length - 3}`);
    more.onclick = () => {
      expandedIssues = true;
      renderIssues();
    };
    root.append(more);
  }
}
function renderPanels() {
  $('level-name').value = model.map.name;
  $('undo').disabled = !model.undoStack.length;
  $('redo').disabled = !model.redoStack.length;
  $('stats').replaceChildren(
    element('span', `${model.map.blocks.length} cubes`),
    element(
      'span',
      `${Object.keys(L.limits)
        .filter((k) => !['tiles', 'blocks'].includes(k))
        .reduce((n, k) => n + model.map[k].length, 0)} objects`,
    ),
  );
  renderTheme();
  renderStartCamera();
  renderProperties();
  renderIssues();
}
// The level's look: the usual dungeon, or a Dark World twin's violet witch-light.
function renderTheme() {
  const host = $('level-theme');
  host.replaceChildren();
  colorRadios(
    host,
    'Atmosphere',
    model.map.theme || 'light',
    [
      ['light', 'Ordinary', '#d39a45'],
      ['dark', 'Dark (Dark World)', '#9b5cff'],
    ],
    (value) =>
      edit((map) => {
        if (value === 'dark') map.theme = 'dark';
        else delete map.theme;
      }),
    'level-theme',
  );
}
function renderStartCamera() {
  const view = LevelCamera.settings(model.map);
  $('start-camera-yaw').value = view.yaw + '°';
  $('start-camera-pitch').value = view.pitch + '°';
  $('save-start-camera').disabled = !!startViewPreview;
  $('reset-start-camera').disabled = !!startViewPreview || !model.map.camera;
  const button = $('preview-start-camera');
  button.textContent = startViewPreview ? 'Back to editing' : 'Preview';
  button.setAttribute('aria-pressed', String(!!startViewPreview));
}
function stopStartViewPreview() {
  if (!startViewPreview) return;
  const saved = startViewPreview.saved;
  startViewPreview = null;
  for (const key of Object.keys(previewCamera))
    if (!(key in saved.camera)) delete previewCamera[key];
  Object.assign(previewCamera, saved.camera);
  previewAngle = saved.angle;
  previewTargetAngle = saved.targetAngle;
  previewTargetPitch = saved.targetPitch;
  previewZoom = saved.zoom;
  document
    .querySelectorAll('#editor-projection input')
    .forEach((input) => (input.checked = input.value === previewCamera.mode));
  renderStartCamera();
  refreshHover();
  invalidate();
}
function startCameraPreview() {
  if (startViewPreview) {
    stopStartViewPreview();
    return;
  }
  if (!model.map.spawns.some(Boolean)) {
    toast('Add a character to preview the starting view.');
    return;
  }
  if (!previewRenderer?.ready) return;
  finishGesture();
  panKeys.clear();
  if (previewDirty || !previewRuntime) rebuildPreview();
  startViewPreview = {
    definition: L.copy(model.map),
    elapsed: 0,
    scale: 1,
    zoom: null,
    saved: {
      camera: { ...previewCamera },
      angle: previewAngle,
      targetAngle: previewTargetAngle,
      targetPitch: previewTargetPitch,
      zoom: previewZoom,
    },
  };
  previewCamera.mode = 'perspective';
  previewCamera.fov = 45;
  document
    .querySelectorAll('#editor-projection input')
    .forEach((input) => (input.checked = input.value === previewCamera.mode));
  updateStartViewPreview(0);
  renderStartCamera();
  invalidate();
}
function updateStartViewPreview(dt) {
  if (!startViewPreview) return;
  if (!document.hidden) startViewPreview.elapsed += dt;
  const pose = LevelCamera.intro(
      startViewPreview.definition,
      startViewPreview.elapsed,
      reducedMotion,
    ),
    r = $('viewport').getBoundingClientRect();
  previewAngle = previewTargetAngle = pose.angle;
  previewCamera.pitch = previewTargetPitch = pose.pitch;
  const target = SharedCamera.target(
    previewRuntime.players,
    startViewPreview.definition,
    previewCamera,
    pose.angle,
    r.width,
    r.height,
    pose.overview,
  );
  const snap = startViewPreview.zoom === null || reducedMotion,
    tracking = snap ? 1 : 1 - Math.exp(-dt * 3);
  for (const key of ['x', 'z', 'targetY', 'focusHeight', 'frameY'])
    previewCamera[key] =
      (previewCamera[key] ?? target[key]) +
      (target[key] - (previewCamera[key] ?? target[key])) * tracking;
  const zoomRate = target.zoom < startViewPreview.zoom ? 6 : 1.8;
  startViewPreview.zoom = snap
    ? target.zoom
    : startViewPreview.zoom +
      (target.zoom - startViewPreview.zoom) * (1 - Math.exp(-dt * zoomRate));
  startViewPreview.scale = Math.min(r.width / 16, r.height / 12) * startViewPreview.zoom;
}
$('save-start-camera').onclick = () => {
  finishGesture();
  const yaw = ((((previewAngle * 180) / Math.PI + 45) % 360) + 360) % 360;
  edit((map) => {
    map.camera = {
      yaw: (Math.round(yaw * 100) / 100) % 360,
      pitch: Math.round(previewCamera.pitch * 100) / 100,
    };
  });
  toast('Starting view saved.');
};
$('reset-start-camera').onclick = () => {
  edit((map) => {
    delete map.camera;
  });
  toast('Starting view reset.');
};
$('preview-start-camera').onclick = startCameraPreview;
function screenFrame() {
  const r = $('viewport').getBoundingClientRect();
  return S.frame(previewCamera, previewAngle, r.width, r.height, previewScale());
}
function screenRay(event) {
  const r = $('viewport').getBoundingClientRect();
  return S.ray(screenFrame(), event.clientX - r.left, event.clientY - r.top, r.width, r.height);
}
function editorBoxes() {
  return S.boxes(model.map, {
    droneOrigin: (p) => previewRuntime?.world.droneOrigin(p) ?? L.droneOrigin(p),
    beholderOrigin: previewRuntime ? (p) => previewRuntime.world.beholderOrigin(p) : undefined,
  });
}
function point(event) {
  pickBounds ??= editorBoxes();
  const layer = Number($('brush-height').value),
    painting = !['select', 'erase', 'pan', 'orbit'].includes(tool) && !event.shiftKey;
  if (gesture?.tool === 'spikes' && gesture.face && gesture.face !== 'top') return gesture.start;
  if (gesture?.tool === 'torch') return gesture.start;
  if (!gesture && painting && placementMode.value === 'layer') {
    const hit = S.plane(screenRay(event), layer);
    return hit
      ? { x: Math.round(hit.position[0]), y: layer, z: Math.round(hit.position[2]), hit }
      : null;
  }
  const brushErase = gesture?.tool === 'erase' && !gesture.rectangle,
    p = S.pick(
      screenRay(event),
      brushErase && gesture.eraseLayer
        ? pickBounds.filter((b) => eraseLayer(b.key) === gesture.eraseLayer)
        : moveObject
          ? // What is being moved is never its own target.
            ((group) => pickBounds.filter((b) => !group.has(b.key + ':' + b.index)))(
              new Set(dragGroup().map((o) => o.key + ':' + o.index)),
            )
          : pickBounds,
      null,
      layer,
      brushErase ? null : (gesture?.planeY ?? null),
    );
  if (!p) return null;
  if (gesture?.tool === 'erase') return p;
  if (gesture && !gesture.drag) {
    p.y = gesture.blockY;
    p.x += gesture.offsetX || 0;
    p.z += gesture.offsetZ || 0;
    return p;
  }
  p.y ??= layer;
  if (painting && tool === 'spikes') {
    p.face =
      spikeFace.value === 'auto'
        ? p.key === 'spikes'
          ? p.face
          : p.key === 'blocks' && p.hit.axis !== 1
            ? ['west', 'east', 'north', 'south'][
                (p.hit.axis === 2 ? 2 : 0) + (p.hit.sign > 0 ? 1 : 0)
              ]
            : 'top'
        : spikeFace.value;
  }
  if (painting && tool === 'torch')
    p.face =
      torchFace.value === 'auto'
        ? p.key === 'torches'
          ? p.face
          : p.key === 'blocks' && p.hit.axis !== 1
            ? ['west', 'east', 'north', 'south'][
                (p.hit.axis === 2 ? 2 : 0) + (p.hit.sign > 0 ? 1 : 0)
              ]
            : 'south'
        : torchFace.value;
  if (
    ['blocks', 'grates'].includes(p.key) &&
    ((painting && cubeTool(tool)) || ['blocks', 'grates'].includes(moveObject?.key)) &&
    placementMode.value === 'face'
  ) {
    if (p.hit.axis === 0) p.x += p.hit.sign;
    if (p.hit.axis === 1) p.y += p.hit.sign;
    if (p.hit.axis === 2) p.z += p.hit.sign;
  }
  return p;
}
function refreshHover() {
  if (lastPointer && !gesture?.pan && !gesture?.orbit) hover = point(lastPointer);
  $('cell-info').textContent = inside(hover)
    ? `X ${hover.x} / Y ${hover.y ?? 0} / Z ${hover.z}`
    : 'X — / Y — / Z —';
}
function inside(p) {
  return (
    p &&
    Number.isSafeInteger(p.x) &&
    Number.isSafeInteger(p.z) &&
    (p.y === undefined || (p.y >= -2 && p.y <= 12))
  );
}
function invalidate() {
  if (previewRenderer?.ready) drawSpatialOverlay();
}
// Objects in the area go first; terrain is only erased once no objects remain there.
function eraseTargets(a, b, y, all = editorBoxes()) {
  const seen = new Set(),
    boxes = all.filter((box) => {
      const id = box.key + ':' + box.index;
      if (seen.has(id)) return false;
      seen.add(id);
      return (
        Number.isInteger(box.index) &&
        box.x >= Math.min(a.x, b.x) &&
        box.x <= Math.max(a.x, b.x) &&
        box.z >= Math.min(a.z, b.z) &&
        box.z <= Math.max(a.z, b.z) &&
        Math.abs((box.y ?? 0) - y) < 0.01
      );
    }),
    objects = boxes.filter((box) => eraseLayer(box.key) === 'objects');
  return objects.length ? objects : boxes;
}
function eraseBoxes(boxes) {
  let removed = false;
  // Descending indices keep the remaining indices valid while splicing.
  for (const box of [...boxes].sort((p, q) => q.index - p.index))
    removed = model.eraseObject(box.key, box.index) || removed;
  if (removed) {
    previewDirty = true;
    pickBounds = null;
    spatialCells = null;
  }
  return removed;
}
// The brush settings a tool paints cell p with, at layer y.
function paintOptions(p, activeTool, y) {
  const [dx, dz] = beltDirection.value.split(',').map(Number),
    speed = Math.max(0.2, Math.min(2.5, Number(beltSpeed.value) || 0.85));
  return {
    height: y,
    y,
    voxel: true,
    dx,
    dz,
    speed,
    ...(activeTool === 'grate' ? grateSettings : {}),
    ...(activeTool === 'torch'
      ? {
          face: gesture?.face || p.face || (torchFace.value === 'auto' ? 'south' : torchFace.value),
        }
      : {}),
    ...(activeTool === 'spikes'
      ? {
          face: gesture?.face || p.face || (spikeFace.value === 'auto' ? 'top' : spikeFace.value),
          color: spikeColor.value === '' ? null : Number(spikeColor.value),
        }
      : {}),
    ...(activeTool === 'bridge'
      ? { color: bridgeColor.value === '' ? null : Number(bridgeColor.value) }
      : {}),
  };
}
// The pick boxes a tool would add at cell p: painted into an empty map, so the ghost has the
// object's real size. Cached per tool and cell while the pointer rests.
let ghostCache = { key: '', boxes: [] };
function placedBoxes(activeTool, p, y) {
  const options = paintOptions(p, activeTool, y),
    key = JSON.stringify([activeTool, p.x, p.z, options]);
  if (ghostCache.key !== key) {
    let boxes = [];
    try {
      const probe = new M.Model(L.blank());
      probe.paint(activeTool, p.x, p.z, options);
      boxes = S.boxes(probe.map);
    } catch {
      boxes = [];
    }
    ghostCache = { key, boxes };
  }
  return ghostCache.boxes;
}
// What a move carries: the picked object, plus a stone cube's riders unless Alt tears it off.
function dragGroup() {
  if (!moveObject) return [];
  return [
    moveObject,
    ...(moveObject.key === 'blocks' && !moveObject.alone ? model.riders(moveObject.index) : []),
  ];
}
// The moved group's pick boxes, shifted from its current cell to cell p.
function movedBoxes(p, y) {
  const origin = model.map[moveObject.key][moveObject.index];
  if (!origin) return [];
  const d = [p.x - origin.x, origin.y === undefined ? 0 : y - origin.y, p.z - origin.z],
    group = new Set(dragGroup().map((o) => o.key + ':' + o.index)),
    main = moveObject.key + ':' + moveObject.index;
  return (pickBounds ??= editorBoxes())
    .filter((b) => group.has(b.key + ':' + b.index))
    .sort((a, b) => (b.key + ':' + b.index === main) - (a.key + ':' + a.index === main))
    .map((b) => ({
      ...b,
      min: b.min.map((v, k) => v + d[k]),
      max: b.max.map((v, k) => v + d[k]),
    }));
}
function paintCell(p, activeTool) {
  if (activeTool === 'erase') {
    if (gesture && !gesture.eraseLayer) gesture.eraseLayer = eraseLayer(p.key);
    if (
      p.key &&
      Number.isInteger(p.index) &&
      (!gesture?.eraseLayer || eraseLayer(p.key) === gesture.eraseLayer)
    )
      eraseBoxes([p]);
    selected = { x: p.x, y: p.y ?? 0, z: p.z };
    return;
  }
  const y = p.y ?? gesture?.blockY ?? Number($('brush-height').value);
  if (!inside({ ...p, y })) return;
  try {
    model.paint(activeTool, p.x, p.z, paintOptions(p, activeTool, y));
    previewDirty = true;
    pickBounds = null;
    spatialCells = null;
  } catch (error) {
    toast(error.message);
  }
  selected = { x: p.x, y, z: p.z };
}
// Moves the object picked for moving to cell p; false when the move is refused.
function dropObject(p) {
  try {
    if (
      model.move(
        moveObject.key,
        moveObject.index,
        p.x,
        p.z,
        p.y ?? Number($('brush-height').value),
        { carry: !moveObject.alone },
      )
    )
      changed();
    selected = { x: p.x, y: p.y, z: p.z };
    moveObject = null;
    return true;
  } catch (error) {
    toast(error.message);
    return false;
  }
}
function finishGesture() {
  if (!gesture) return;
  if (gesture.drag) {
    const moving = gesture.moving;
    gesture = null;
    $('viewport').classList.remove('object-drag');
    if (moving && (!inside(hover) || !dropObject(hover))) moveObject = null;
    renderProperties();
    refreshHover();
    invalidate();
    return;
  }
  if (gesture.pan || gesture.orbit) {
    gesture = null;
    $('viewport').classList.remove('camera-drag');
    refreshHover();
    invalidate();
    return;
  }
  if (gesture.rectangle && gesture.tool === 'erase') {
    if (inside(hover)) eraseBoxes(eraseTargets(gesture.start, hover, gesture.blockY));
  } else if (gesture.rectangle && inside(hover))
    for (let z = Math.min(gesture.start.z, hover.z); z <= Math.max(gesture.start.z, hover.z); z++)
      for (let x = Math.min(gesture.start.x, hover.x); x <= Math.max(gesture.start.x, hover.x); x++)
        paintCell({ x, z }, gesture.tool);
  const changedMap = model.commit();
  gesture = null;
  if (changedMap) changed();
  else {
    renderProperties();
    invalidate();
  }
  refreshHover();
}
$('viewport').addEventListener('pointerdown', (event) => {
  if (startViewPreview) {
    stopStartViewPreview();
    event.preventDefault();
    return;
  }
  if (![0, 1, 2].includes(event.button) || gesture) return;
  event.preventDefault();
  $('viewport').focus();
  lastPointer = event;
  const p = point(event);
  hover = p;
  if (event.button === 2 || tool === 'orbit' || space || event.button === 1 || tool === 'pan') {
    const orbit = !space && event.button !== 1 && (event.button === 2 || tool === 'orbit');
    gesture = { pan: !orbit, orbit, x: event.clientX, y: event.clientY };
    $('viewport').classList.add('camera-drag');
    $('viewport').setPointerCapture(event.pointerId);
    return;
  }
  if (!inside(p)) return;
  selected = { x: p.x, y: p.y, z: p.z };
  if (moveObject) {
    if (dropObject(p)) selectTool('select');
    return;
  }
  const activeTool = event.button === 2 || event.shiftKey ? 'erase' : tool;
  if (activeTool === 'select') {
    // The move tool selects the cell; dragging an object carries it to another cell.
    if (p.key) {
      gesture = {
        tool: 'select',
        drag: { key: p.key, index: p.index, alone: event.altKey },
        x: event.clientX,
        y: event.clientY,
      };
      $('viewport').setPointerCapture(event.pointerId);
    }
    renderProperties();
    invalidate();
    return;
  }
  model.begin();
  const rectangle =
    document.querySelector('input[name="brush-shape"]:checked').value === 'rectangle' &&
    (cubeTool(activeTool) || ['conveyor', 'erase'].includes(activeTool));
  gesture = {
    start: p,
    last: p,
    tool: activeTool,
    eraseLayer: null,
    face: p.face,
    blockY: p.y ?? Number($('brush-height').value),
    // A rectangular erase stays on the clicked layer, even when it starts on a tall object.
    planeY: rectangle && activeTool === 'erase' ? p.y : (p.hit?.position[1] ?? p.y),
    offsetX: p.hit ? p.x - Math.round(p.hit.position[0]) : 0,
    offsetZ: p.hit ? p.z - Math.round(p.hit.position[2]) : 0,
    rectangle,
  };
  if (!gesture.rectangle) paintCell(p, activeTool);
  $('viewport').setPointerCapture(event.pointerId);
  invalidate();
});
$('viewport').addEventListener('pointermove', (event) => {
  lastPointer = event;
  if (gesture?.orbit) {
    previewTargetAngle -= (event.clientX - gesture.x) * 0.008;
    previewTargetPitch = Math.max(
      20,
      Math.min(85, previewTargetPitch + (event.clientY - gesture.y) * 0.25),
    );
    gesture.x = event.clientX;
    gesture.y = event.clientY;
    return;
  }
  if (gesture?.pan) {
    const dx = event.clientX - gesture.x,
      dy = event.clientY - gesture.y;
    gesture.x = event.clientX;
    gesture.y = event.clientY;
    panView(dx, dy, event.clientX, event.clientY);
    invalidate();
    return;
  }
  // Alt tears a stone cube off the objects standing on it; it can change mid-drag.
  if (gesture?.drag) gesture.drag.alone = event.altKey;
  if (
    gesture?.drag &&
    !gesture.moving &&
    Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 4
  ) {
    gesture.moving = true;
    moveObject = gesture.drag;
    $('viewport').classList.add('object-drag');
  }
  refreshHover();
  if (gesture?.drag) {
    invalidate();
    return;
  }
  if (gesture?.tool === 'erase' && !gesture.rectangle) {
    if (inside(hover)) paintCell(hover, 'erase');
    gesture.last = hover;
    invalidate();
    return;
  }
  if (gesture && !gesture.rectangle && inside(hover)) {
    const a = gesture.last,
      b = hover,
      steps = Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z));
    for (let i = 1; i <= steps; i++)
      paintCell(
        {
          x: Math.round(a.x + ((b.x - a.x) * i) / steps),
          z: Math.round(a.z + ((b.z - a.z) * i) / steps),
        },
        gesture.tool,
      );
    gesture.last = hover;
  }
  invalidate();
});
$('viewport').addEventListener('pointerup', finishGesture);
$('viewport').addEventListener('pointercancel', finishGesture);
$('viewport').addEventListener('lostpointercapture', finishGesture);
$('viewport').addEventListener('contextmenu', (event) => event.preventDefault());
$('viewport').addEventListener('pointerleave', () => {
  if (!gesture) {
    lastPointer = null;
    hover = null;
    invalidate();
  }
});
$('viewport').addEventListener(
  'wheel',
  (event) => {
    event.preventDefault();
    stopStartViewPreview();
    previewZoom = Math.max(0.5, Math.min(3, previewZoom * Math.exp(-event.deltaY * 0.001)));
    $('zoom-label').textContent = Math.round(previewZoom * 100) + '%';
    refreshHover();
  },
  { passive: false },
);
function areaPoints() {
  return Object.keys(L.limits)
    .concat(['spawns', 'goals'])
    .flatMap((key) => model.map[key].filter(Boolean));
}
function gridCells() {
  if (spatialCells) return spatialCells;
  const cells = new Set(),
    points = areaPoints();
  if (!points.length) points.push({ x: 0, z: 0 });
  for (const p of points)
    for (let dz = -3; dz <= 3; dz++)
      for (let dx = -3; dx <= 3; dx++) cells.add(`${p.x + dx},${p.z + dz}`);
  return (spatialCells = Array.from(cells, (cell) => {
    const [x, z] = cell.split(',').map(Number);
    return { x, z, cell };
  }));
}
function areaBounds() {
  const points = areaPoints();
  if (!points.length) return { minX: -3, maxX: 3, minZ: -3, maxZ: 3 };
  return {
    minX: Math.min(...points.map((p) => p.x)) - 3,
    maxX: Math.max(...points.map((p) => p.x)) + 3,
    minZ: Math.min(...points.map((p) => p.z)) - 3,
    maxZ: Math.max(...points.map((p) => p.z)) + 3,
  };
}
// The level's bounding box. fit() frames it; the camera stays put while the map is edited.
let previewFitCorners = null,
  previewFit = null;
function levelCorners() {
  const points = areaPoints();
  if (!points.length) points.push({ x: -3, z: -3 }, { x: 3, z: 3 });
  const xs = points.map((p) => p.x),
    zs = points.map((p) => p.z),
    ys = points.map((p) => p.y ?? p.height ?? p.base ?? 0),
    x = [Math.min(...xs) - 0.5, Math.max(...xs) + 0.5],
    y = [Math.min(...ys) - 1, Math.max(...ys) + 1.2],
    z = [Math.min(...zs) - 0.5, Math.max(...zs) + 0.5];
  return x.flatMap((px) => y.flatMap((py) => z.map((pz) => [px, py, pz])));
}
function fit() {
  stopStartViewPreview();
  previewZoom = 1;
  previewFitCorners = levelCorners();
  previewFit = null;
  const [x0, y0, z0] = previewFitCorners[0],
    [x1, y1, z1] = previewFitCorners[7];
  previewCamera.x = (x0 + x1) / 2;
  previewCamera.z = (z0 + z1) / 2;
  previewCamera.targetY = (y0 + y1) / 2;
  $('zoom-label').textContent = '100%';
  refreshHover();
  invalidate();
}
// Largest scale at which the whole level box projects inside the viewport with a margin,
// centred vertically through frameY (as in the game camera). Works for both projections.
function fitView(width, height) {
  const margin = 0.05,
    camera = { ...previewCamera, frameY: 0.5 };
  let frameY = 0.5;
  const fits = (scale) => {
    const frame = S.frame(camera, previewAngle, width, height, scale),
      points = previewFitCorners.map((corner) =>
        JellyGPU.projectPoint(frame, ...corner, width, height),
      ),
      top = Math.min(...points.map((p) => p.y)),
      bottom = Math.max(...points.map((p) => p.y));
    frameY = 0.5 + (height * 0.5 - (top + bottom) / 2) / height;
    return (
      points.every((p) => p.visible && p.x >= width * margin && p.x <= width * (1 - margin)) &&
      bottom - top <= height * (1 - 2 * margin)
    );
  };
  let lower = 1,
    upper = 1000;
  if (!fits(upper)) {
    for (let i = 0; i < 24; i++) {
      const middle = Math.sqrt(lower * upper);
      if (fits(middle)) lower = middle;
      else upper = middle;
    }
    upper = lower;
    fits(lower);
  }
  return { scale: upper, frameY };
}
function previewScale() {
  if (startViewPreview) return startViewPreview.scale;
  const r = $('viewport').getBoundingClientRect(),
    width = Math.max(1, r.width),
    height = Math.max(1, r.height),
    key = [width, height, previewCamera.mode, previewCamera.fov].join(':');
  previewFitCorners ??= levelCorners();
  if (previewFit?.key !== key) {
    previewFit = { key, ...fitView(width, height) };
    previewCamera.frameY = previewFit.frameY;
  }
  return previewFit.scale * previewZoom;
}
// A small orientation gizmo in the viewport corner: world X, Y and Z as the camera sees them.
const gizmoAxes = [
  { axis: [1, 0, 0], label: 'X', color: axisColors.X },
  { axis: [0, 1, 0], label: 'Y', color: axisColors.Y },
  { axis: [0, 0, 1], label: 'Z', color: axisColors.Z },
];
function drawAxisGizmo(ctx, frame, width, height) {
  const view = frame.view,
    right = (() => {
      const v = [view[2], 0, -view[0]],
        l = Math.hypot(...v) || 1;
      return v.map((c) => c / l);
    })(),
    up = [
      view[1] * right[2] - view[2] * right[1],
      view[2] * right[0] - view[0] * right[2],
      view[0] * right[1] - view[1] * right[0],
    ],
    dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    radius = 30,
    cx = width - radius - 22,
    cy = height - radius - 22,
    ends = gizmoAxes
      .flatMap(({ axis, label, color }) =>
        [1, -1].map((sign) => ({
          label,
          color,
          positive: sign > 0,
          x: cx + dot(axis, right) * sign * radius,
          y: cy - dot(axis, up) * sign * radius,
          depth: dot(axis, view) * sign,
        })),
      )
      .sort((a, b) => a.depth - b.depth);
  ctx.save();
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.arc(cx, cy, radius + 14, 0, Math.PI * 2);
  ctx.fillStyle = '#0b141366';
  ctx.fill();
  ctx.strokeStyle = '#a7c9b130';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.font = '700 10px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const end of ends) {
    // Axes pointing away from the camera are drawn first and dimmer.
    ctx.globalAlpha = end.depth < -0.2 ? 0.55 : 1;
    if (end.positive) {
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(end.x, end.y);
      ctx.strokeStyle = end.color;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(end.x, end.y, end.positive ? 8 : 5, 0, Math.PI * 2);
    if (end.positive) {
      ctx.fillStyle = end.color;
      ctx.fill();
      ctx.fillStyle = '#0b1413';
      ctx.fillText(end.label, end.x, end.y + 0.5);
    } else {
      ctx.fillStyle = '#0b141399';
      ctx.fill();
      ctx.strokeStyle = end.color;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }
  ctx.restore();
}
function drawSpatialOverlay() {
  const canvas = $('spatial-overlay'),
    r = $('viewport').getBoundingClientRect(),
    ratio = Math.min(devicePixelRatio || 1, 2),
    w = Math.round(r.width * ratio),
    h = Math.round(r.height * ratio);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, r.width, r.height);
  if (startViewPreview) return;
  const frame = screenFrame(),
    project = (p) => JellyGPU.projectPoint(frame, ...p, r.width, r.height);
  function path(points, color, fill = null, dashed = false) {
    const ps = points.map(project);
    if (ps.some((p) => !p.visible)) return;
    ctx.beginPath();
    ps.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
    ctx.setLineDash(dashed ? [5, 4] : []);
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    ctx.strokeStyle = color;
    ctx.stroke();
  }
  // The wireframe of an object's pick box: the eraser and the selection tool outline whole objects.
  function outlineBox(box, color, dashed = false) {
    const [x, y, z] = box.min,
      [X, Y, Z] = box.max;
    for (const h of [y, Y])
      path(
        [
          [x, h, z],
          [X, h, z],
          [X, h, Z],
          [x, h, Z],
        ],
        color,
        null,
        dashed,
      );
    for (const [a, b] of [
      [x, z],
      [x, Z],
      [X, z],
      [X, Z],
    ])
      path(
        [
          [a, y, b],
          [a, Y, b],
        ],
        color,
        null,
        dashed,
      );
  }
  function square(p, y, color, fill = null, dashed = false) {
    path(
      [
        [p.x - 0.48, y, p.z - 0.48],
        [p.x + 0.48, y, p.z - 0.48],
        [p.x + 0.48, y, p.z + 0.48],
        [p.x - 0.48, y, p.z + 0.48],
      ],
      color,
      fill,
      dashed,
    );
  }
  const layer = Number($('brush-height').value),
    floor = (x, z) => previewRuntime?.world.heightAt(x, z) ?? layer,
    occupiedLayer = new Set(
      model.map.blocks.filter((b) => b.y === layer).map((b) => `${b.x},${b.z}`),
    );
  if (spatialGrid.checked) {
    ctx.lineWidth = 0.7;
    for (const p of gridCells()) if (!occupiedLayer.has(p.cell)) square(p, layer, '#a7c9b124');
  }
  if ($('connections').checked) {
    ctx.lineWidth = 1;
    const line = (a, b, color, arrow = false) => {
      const ps = [a, b].map((p) => project([p.x, (p.y ?? floor(p.x, p.z)) + 0.15, p.z]));
      if (ps.some((p) => !p.visible)) return;
      ctx.beginPath();
      ctx.moveTo(ps[0].x, ps[0].y);
      ctx.lineTo(ps[1].x, ps[1].y);
      ctx.strokeStyle = color;
      ctx.setLineDash([4, 5]);
      ctx.stroke();
      if (arrow) {
        const angle = Math.atan2(ps[1].y - ps[0].y, ps[1].x - ps[0].x),
          x = ps[0].x + (ps[1].x - ps[0].x) * 0.65,
          y = ps[0].y + (ps[1].y - ps[0].y) * 0.65;
        ctx.setLineDash([]);
        ctx.beginPath();
        for (const side of [-1, 1]) {
          ctx.moveTo(x, y);
          ctx.lineTo(x - Math.cos(angle + side * 0.5) * 8, y - Math.sin(angle + side * 0.5) * 8);
        }
        ctx.stroke();
      }
    };
    for (const b of [
      ...model.map.bridges,
      ...model.map.spikes,
      ...model.map.lifts,
      ...model.map.drones.filter((d) => d.beamMode?.startsWith('trigger-')),
    ])
      for (const p of triggerSources().filter((p) => b.plate && p.color === plateGroup(b.plate)))
        line(p, b, '#d4e9a88a');
    // What puts a beholder to sleep: a cooler line in the sleep group's colour.
    for (const b of model.map.beholders)
      for (const p of triggerSources().filter(
        (p) => p !== b && b.sleep && p.color === plateGroup(b.sleep),
      ))
        line(p, b, (triggerColors[p.color] || '#b9c8f0') + '8a');
    for (const color of L.portalColors) {
      const chain = model.map.portals.filter((p) => p.color === color.id);
      chain.forEach((p, i) => {
        if (chain.length > 1) line(p, chain[(i + 1) % chain.length], color.color + '88', true);
        const q = project([p.x, (p.y ?? floor(p.x, p.z)) + 0.2, p.z]);
        if (q.visible) {
          ctx.fillStyle = color.color;
          ctx.font = '12px Arial';
          ctx.fillText(
            `${i + 1}→${chain.length > 1 ? ((i + 1) % chain.length) + 1 : '—'}`,
            q.x + 8,
            q.y + 14,
          );
        }
      });
    }
  }
  // A following crystal flies straight to its target: keep a ghost where it was placed.
  ctx.lineWidth = 1.5;
  for (const d of model.map.drones) {
    if (!d.follow?.length) continue;
    const base = d.y ?? L.surfaceY(model.map, d.x, d.z) ?? 0,
      rest = L.droneOrigin(d, base),
      now = previewRuntime?.world.droneOrigin(d) ?? rest;
    if (Math.hypot(...now.map((v, k) => v - rest[k])) < 0.05) continue;
    const color = colors[d.color] ?? '#ffffff',
      [x, y, z] = rest,
      // Height and radius of the crystal's rings, as in droneGeometry.
      profile = [
        [-0.56, 0],
        [-0.22, 0.255],
        [0.19, 0.28],
        [0.36, 0.19],
        [0.56, 0],
      ];
    for (const [ax, az] of [
      [1, 0],
      [0, 1],
    ])
      path(
        [
          ...profile.map(([h, r]) => [x + ax * r, y + h, z + az * r]),
          ...profile
            .slice(1, -1)
            .reverse()
            .map(([h, r]) => [x - ax * r, y + h, z - az * r]),
        ],
        color + 'e0',
        color + '26',
        true,
      );
    square(d, base + 0.045, color + 'b0', color + '1c', true);
    path(
      Array.from({ length: 8 }, (_, i) => [
        x + Math.cos((i * Math.PI) / 4) * 0.28,
        y + 0.19,
        z + Math.sin((i * Math.PI) / 4) * 0.28,
      ]),
      color + 'e0',
      null,
      true,
    );
    const ps = [rest, now].map(project);
    if (ps.every((p) => p.visible)) {
      ctx.beginPath();
      ctx.moveTo(ps[0].x, ps[0].y);
      ctx.lineTo(ps[1].x, ps[1].y);
      ctx.strokeStyle = color + 'a0';
      ctx.setLineDash([2, 4]);
      ctx.stroke();
    }
  }
  drawAxisGizmo(ctx, frame, r.width, r.height);
  ctx.lineWidth = 2;
  if (selected) {
    square(selected, (selected.y ?? floor(selected.x, selected.z)) + 0.04, '#e2edb4', '#d6eea714');
    // A drag carries only the object or tile the ray hit, so only it stays outlined.
    const picked = new Set(
      moveObject
        ? dragGroup().map((o) => o.key + ':' + o.index)
        : cellObjects(selected.x, selected.z, selected.y).map((o) => o.key + ':' + o.index),
    );
    for (const box of (pickBounds ??= editorBoxes()))
      if (picked.has(box.key + ':' + box.index)) outlineBox(box, '#e2edb4');
  }
  if (gesture?.pan || gesture?.orbit || !inside(hover) || ['pan', 'orbit'].includes(tool)) return;
  const active = gesture?.tool || tool,
    isErase = active === 'erase',
    color = isErase ? '#f2a78b' : tools[active]?.color || '#ceecaa',
    fill = isErase ? '#ef8c732b' : color + '24';
  const eraseRectangle = isErase
    ? gesture
      ? gesture.rectangle
      : document.querySelector('input[name="brush-shape"]:checked').value === 'rectangle'
    : false;
  if (eraseRectangle || (isErase && hover.key)) {
    const all = editorBoxes(),
      start = gesture?.start || hover,
      areaY = gesture ? gesture.blockY : (hover.y ?? layer),
      targets = new Set(
        eraseRectangle
          ? eraseTargets(start, hover, areaY, all).map((b) => b.key + ':' + b.index)
          : [hover.key + ':' + hover.index],
      );
    if (eraseRectangle)
      for (let z = Math.min(start.z, hover.z); z <= Math.max(start.z, hover.z); z++)
        for (let x = Math.min(start.x, hover.x); x <= Math.max(start.x, hover.x); x++)
          square({ x, z }, areaY + 0.04, color, fill, true);
    for (const box of all.filter((b) => targets.has(b.key + ':' + b.index)))
      outlineBox(box, color, true);
    return;
  }
  if (active === 'drone' || moveObject?.key === 'drones') {
    const d = moveObject ? model.map.drones[moveObject.index] : { hover: 0, color: 3 },
      y = L.droneOrigin({ ...d, x: hover.x, y: hover.y ?? layer, z: hover.z })[1],
      x = hover.x,
      z = hover.z;
    path(
      [
        [x, y - 0.56, z],
        [x - 0.22, y, z],
        [x, y + 0.56, z],
        [x + 0.22, y, z],
      ],
      colors[d.color],
      fill,
      true,
    );
    path(
      [
        [x, y, z - 0.22],
        [x, y + 0.56, z],
        [x, y, z + 0.22],
        [x, y - 0.56, z],
      ],
      colors[d.color],
      null,
      true,
    );
    return;
  }
  if (active === 'torch' || moveObject?.key === 'torches') {
    const torch = moveObject
        ? { ...model.map.torches[moveObject.index], ...hover }
        : {
            ...hover,
            face: hover.face || (torchFace.value === 'auto' ? 'south' : torchFace.value),
          },
      f = L.torchFrame({ ...torch, y: torch.y ?? layer });
    const local = (u, y, n) =>
      f.origin.map((p, k) => p + f.u[k] * u + (k === 1 ? y : 0) + f.n[k] * n);
    path(
      [
        local(-0.1, -0.27, 0.04),
        local(0.1, -0.27, 0.04),
        local(0.1, 0.17, 0.04),
        local(-0.1, 0.17, 0.04),
      ],
      ghostColor('torches'),
      null,
      true,
    );
    path([local(0, -0.23, 0.15), local(0, 0.1, 0.25), local(0, 0.47, 0.25)], '#efbd72', null, true);
    return;
  }
  if (active === 'spikes' || moveObject?.key === 'spikes') {
    const trap = moveObject
        ? { ...model.map.spikes[moveObject.index], ...hover }
        : { ...hover, face: hover.face || (spikeFace.value === 'auto' ? 'top' : spikeFace.value) },
      f = JellyLevelFeatures.spikeFrame(trap, trap.y ?? layer);
    const projectLocal = (u, n, v) =>
        f.origin.map((p, k) => p + f.u[k] * u + f.n[k] * n + f.v[k] * v),
      tint = moveObject
        ? trap.color === undefined
          ? '#d4dbe5'
          : colors[trap.color]
        : spikeColor.value === ''
          ? '#d4dbe5'
          : colors[Number(spikeColor.value)];
    for (const u of [-0.21, 0.21])
      for (const v of [-0.21, 0.21]) {
        const rim = [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ].map(([x, z]) => projectLocal(u + x * 0.132, 0.012, v + z * 0.132));
        path(rim, tint, null, true);
        for (const sign of [-1, 1])
          path(
            [
              projectLocal(u + sign * 0.075, 0.015, v - 0.075),
              projectLocal(u, 0.255, v),
              projectLocal(u + sign * 0.075, 0.015, v + 0.075),
            ],
            tint,
            null,
            true,
          );
      }
    return;
  }
  if (gesture?.rectangle) {
    for (let z = Math.min(gesture.start.z, hover.z); z <= Math.max(gesture.start.z, hover.z); z++)
      for (let x = Math.min(gesture.start.x, hover.x); x <= Math.max(gesture.start.x, hover.x); x++)
        square({ x, z }, gesture.blockY + 0.04, color, fill, true);
    return;
  }
  const y = hover.y ?? layer;
  if (active === 'grate' || moveObject?.key === 'grates') {
    const p = moveObject?.key === 'grates' ? model.map.grates[moveObject.index] : grateSettings,
      corners = grateCorners({ ...p, x: hover.x, y, z: hover.z }),
      tint = ghostColor('grates');
    path([...corners, corners[0]], tint, tint + '24', true);
    return;
  }
  if (active === 'select' && !moveObject) {
    square(hover, y + 0.045, color, fill);
    const box =
      hover.key &&
      (pickBounds ??= editorBoxes()).find((b) => b.key === hover.key && b.index === hover.index);
    if (box) outlineBox(box, color, true);
    return;
  }
  // The ghost is the real pick box of what lands here: the moved group or the new object.
  const ghosts = moveObject ? movedBoxes(hover, y) : placedBoxes(active, hover, y);
  if (!ghosts.length) {
    square(hover, y + 0.045, color, fill, true);
    return;
  }
  for (const [i, box] of ghosts.entries()) {
    const tint = ghostColor(box.key);
    if (!i)
      path(
        [
          [box.min[0], box.min[1], box.min[2]],
          [box.max[0], box.min[1], box.min[2]],
          [box.max[0], box.min[1], box.max[2]],
          [box.min[0], box.min[1], box.max[2]],
        ],
        tint,
        tint + '24',
        true,
      );
    outlineBox(box, tint, true);
  }
}
function rebuildPreview() {
  const featureTime = previewRuntime?.world.featureTime ?? 0;
  previewRuntime = L.instantiate(model.map, JellyPhysics, JellySoftBody);
  previewRuntime.effects = new JellyEffects.System({ reducedMotion: true });
  previewRuntime.won = false;
  previewRuntime.reducedMotion = true;
  previewRuntime.beholderMotion = !reducedMotion;
  previewRuntime.world.featureTime = featureTime;
  previewRuntime.bridges.forEach((b) => (b.progress = 1));
  previewRuntime.world.droneBeams = previewRuntime.world.traceDrones(
    previewRuntime.bodies,
    previewRuntime.soft,
  );
  previewRenderer.bridgeKey = undefined;
  previewRenderer.decorationKey = undefined;
  previewRenderer.propGeometryKey = undefined;
  previewRenderer.goalGlowStrength = [];
  previewRenderer.goalWinGlow = 0;
  pickBounds = null;
  previewDirty = false;
}
let beholderGlyphs = new Map();
function previewTick(t) {
  previewFrame = 0;
  if (!previewRenderer?.ready) return;
  const dt = Math.min(0.05, (t - previewLast) / 1000 || 0.016);
  previewLast = t;
  if (fpsLast) {
    fpsElapsed += (t - fpsLast) / 1000;
    fpsFrames++;
    if (fpsElapsed >= 0.5) {
      $('editor-fps').textContent = Math.round(fpsFrames / fpsElapsed) + ' FPS';
      fpsElapsed = 0;
      fpsFrames = 0;
    }
  }
  fpsLast = t;
  if (previewDirty) rebuildPreview();
  previewRuntime.world.featureTime += dt;
  previewRuntime.world.beholderBeams = previewRuntime.world.traceBeholders(previewRuntime.bodies);
  previewRuntime.world.updateDroneFollowing(previewRuntime.bodies, dt);
  previewRuntime.world.droneBeams = previewRuntime.world.traceDrones(
    previewRuntime.bodies,
    previewRuntime.soft,
  );
  previewRuntime.effects.step(dt, previewRuntime.world, [], previewRuntime.players);
  previewRuntime.world.stepSpikes(previewRuntime.bodies, dt);
  // The editor's single toggle shows both the masonry and the object colliders.
  previewRenderer.colliders = previewRenderer.objectColliders = $('preview-colliders').checked;
  previewRenderer.render(
    previewRuntime,
    previewRuntime.players,
    previewCamera,
    previewAngle,
    reducedMotion ? 0 : t / 1000,
    previewScale(),
    dt,
  );
  drawSpatialOverlay();
  const frame = screenFrame(),
    r = $('viewport').getBoundingClientRect();
  beholderGlyphs = syncBeholderGlyphs(
    $('beholder-glyphs'),
    startViewPreview ? [] : previewRuntime.effects.particles,
    (x, y, z) => JellyGPU.projectPoint(frame, x, y, z, r.width, r.height),
    beholderGlyphs,
  );
  previewFrame = requestAnimationFrame(previewTick);
}
function panView(dx, dy, clientX, clientY) {
  const r = $('viewport').getBoundingClientRect();
  clientX ??= r.left + r.width / 2;
  clientY ??= r.top + r.height / 2;
  const a = S.plane(
      screenRay({ clientX: clientX - dx, clientY: clientY - dy }),
      previewCamera.targetY || 0,
    ),
    b = S.plane(screenRay({ clientX, clientY }), previewCamera.targetY || 0);
  if (a && b) {
    previewCamera.x += a.position[0] - b.position[0];
    previewCamera.z += a.position[2] - b.position[2];
  }
}
function cameraTick(t) {
  const dt = Math.min(0.05, (t - cameraLast) / 1000 || 0.016);
  cameraLast = t;
  if (startViewPreview) {
    updateStartViewPreview(dt);
    requestAnimationFrame(cameraTick);
    return;
  }
  const angleDelta = previewTargetAngle - previewAngle,
    pitchDelta = previewTargetPitch - previewCamera.pitch;
  let moved = false;
  if (Math.abs(angleDelta) > 1e-6 || Math.abs(pitchDelta) > 1e-6) {
    const blend = reducedMotion ? 1 : 1 - Math.exp(-dt * 11);
    previewAngle =
      Math.abs(angleDelta) < 0.0001 ? previewTargetAngle : previewAngle + angleDelta * blend;
    previewCamera.pitch =
      Math.abs(pitchDelta) < 0.0001 ? previewTargetPitch : previewCamera.pitch + pitchDelta * blend;
    moved = true;
  }
  if (
    panKeys.size &&
    !editingField(document.activeElement) &&
    (!gesture || gesture.pan || gesture.orbit)
  ) {
    const x =
      Number(panKeys.has('KeyD') || panKeys.has('ArrowRight')) -
      Number(panKeys.has('KeyA') || panKeys.has('ArrowLeft'));
    const y =
      Number(panKeys.has('KeyS') || panKeys.has('ArrowDown')) -
      Number(panKeys.has('KeyW') || panKeys.has('ArrowUp'));
    const length = Math.hypot(x, y);
    if (length) {
      panView((-x / length) * 320 * dt, (-y / length) * 320 * dt);
      moved = true;
    }
  }
  if (moved) {
    refreshHover();
    invalidate();
  }
  requestAnimationFrame(cameraTick);
}
async function initPreview() {
  $('gpu-message').hidden = false;
  $('gpu-message').textContent = 'Loading 3D…';
  try {
    previewRenderer = new JellyGPU.Renderer($('preview'), JellySoftBody);
    previewRenderer.onFailure = (message) => {
      $('gpu-message').hidden = false;
      $('gpu-message').textContent = message;
    };
    previewPromise = previewRenderer.init();
    await previewPromise;
    $('gpu-message').hidden = true;
    if (!previewFrame) previewFrame = requestAnimationFrame(previewTick);
  } catch (error) {
    $('gpu-message').hidden = false;
    $('gpu-message').textContent = error.message;
  }
}
function turnCamera(delta) {
  stopStartViewPreview();
  previewTargetAngle += delta;
}
$('fit').onclick = fit;
$('rotate-left').onclick = () => turnCamera(-Math.PI / 4);
$('rotate-right').onclick = () => turnCamera(Math.PI / 4);
$('connections').onchange = invalidate;
$('brush-height').onchange = () => {
  refreshHover();
  invalidate();
};
$('undo').onclick = () => {
  finishGesture();
  if (model.undo()) {
    moveObject = null;
    selected = null;
    changed();
  }
};
$('redo').onclick = () => {
  if (model.redo()) {
    selected = null;
    changed();
  }
};
$('level-name').onchange = (event) =>
  edit((map) => {
    map.name = event.target.value.trim() || 'Untitled';
  });
function replaceMap(map, filename = sourceFilename) {
  finishGesture();
  const changedMap = model.load(L.voxelize(map));
  sourceFilename = filename;
  if (changedMap) {
    selected = null;
    moveObject = null;
    expandedIssues = false;
    changed();
    if (model.map.camera) {
      previewAngle = previewTargetAngle = LevelCamera.angle(model.map);
      previewCamera.pitch = previewTargetPitch = model.map.camera.pitch;
    }
    fit();
  } else save();
}
// Map files the editor knows: the campaign in its order, then other files in levels/.
const otherLevelFiles = [];
const knownLevelFiles = () => [...JellyLevelCatalog.standard, ...otherLevelFiles];
$('new').onclick = () => {
  const map = L.blank();
  const used = new Set([
    model.map.name,
    ...knownLevelFiles().map((file) => file.replace(/\.json$/i, '')),
  ]);
  map.name = M.randomLevelName(used);
  replaceMap(map, null);
};
const campaignTitle = (key) =>
  `${L.levelNumber(key)}. ${L.displayName(L.level(key), JellyI18n.language)}`;
function levelEntry(file, title) {
  const item = element('li'),
    button = element('button', title);
  button.type = 'button';
  button.dataset.file = file;
  button.onclick = () => openLevelFile(file);
  item.append(button);
  return item;
}
function renderLevelList() {
  $('campaign-levels').replaceChildren(
    ...JellyLevelCatalog.standard.map((file) => levelEntry(file, campaignTitle(L.keyOf(file)))),
  );
  // Other maps keep their file names.
  $('other-levels').replaceChildren(
    ...otherLevelFiles.map((file) => levelEntry(file, file.replace(/\.json$/i, ''))),
  );
  $('other-levels-section').hidden = !otherLevelFiles.length;
  markOpenLevel();
}
function markOpenLevel() {
  for (const button of $('levels-dialog').querySelectorAll('[data-file]'))
    if (button.dataset.file === sourceFilename) button.setAttribute('aria-current', 'true');
    else button.removeAttribute('aria-current');
}
async function openLevelFile(file) {
  $('levels-dialog').close();
  // A map the game loaded at start (campaign or extra) opens from there.
  if (L.levelKind(L.keyOf(file))) return replaceMap(L.level(L.keyOf(file)), file);
  try {
    const response = await fetch('levels/' + file, { cache: 'no-store' });
    if (!response.ok) throw Error(response.status + ' ' + response.statusText);
    replaceMap(L.read(await response.json()), file);
  } catch (error) {
    toast('Could not open the map: ' + error.message);
  }
}
renderLevelList();
addEventListener('languagechange', renderLevelList);
// Maps in levels/ outside the campaign, listed by the dev server or the build's index.
fetch('levels/index.json', { cache: 'no-store' })
  .then((response) => (response.ok ? response.json() : { levels: [] }))
  .then(({ levels = [] }) => {
    otherLevelFiles.push(...levels.filter((file) => !JellyLevelCatalog.standard.includes(file)));
    renderLevelList();
  })
  .catch(() => {});
$('open-levels').onclick = () => {
  finishGesture();
  markOpenLevel();
  $('levels-dialog').showModal();
  ($('levels-dialog').querySelector('[aria-current]') ?? $('close-levels')).focus();
};
$('close-levels').onclick = () => $('levels-dialog').close();
// A click on the backdrop lands on the dialog itself.
$('levels-dialog').onclick = (event) => {
  if (event.target === $('levels-dialog')) $('levels-dialog').close();
};
// A copy of the open map under a file name of its own, e.g. to start its Dark World twin:
// save it to levels/ and pair the two in levels/catalog.js (dark).
$('duplicate-map').onclick = () => {
  $('levels-dialog').close();
  const taken = new Set(knownLevelFiles()),
    base =
      (sourceFilename || model.map.name)
        .replace(/\.json$/i, '')
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'level';
  let file = base + '-copy.json';
  for (let n = 2; taken.has(file); n++) file = `${base}-copy-${n}.json`;
  const copy = L.copy(model.map);
  copy.name = `${model.map.name} (copy)`.slice(0, 80);
  if (copy.names)
    for (const [language, name] of Object.entries(copy.names))
      copy.names[language] =
        `${name} (${JellyI18n?.messages[language]?.copySuffix ?? 'copy'})`.slice(0, 80);
  replaceMap(copy, file);
  toast(`Created a copy: ${file}. Save it to levels/.`);
};
$('validate').onclick = () => {
  expandedIssues = !expandedIssues;
  renderIssues();
  if (!L.issues(model.map).length) toast('The level is ready to play.');
};
$('export').onclick = () => {
  const blob = new Blob([JSON.stringify(model.map, null, 2) + '\n'], { type: 'application/json' }),
    url = URL.createObjectURL(blob),
    link = element('a');
  link.href = url;
  link.download =
    sourceFilename ||
    (model.map.name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').trim() || 'level') + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  toast('Level saved to a file.');
};
$('import').onclick = () => $('file').click();
$('file').onchange = async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    if (file.size > 1024 * 1024) throw new Error('File is too large (maximum 1 MB).');
    const imported = L.read(await file.text());
    replaceMap(imported, file.name);
    toast('Level loaded.');
  } catch (error) {
    toast('Could not load the file: ' + error.message);
  }
  event.target.value = '';
};
$('play').onclick = () => {
  finishGesture();
  const errors = L.issues(model.map);
  if (errors.length) {
    expandedIssues = true;
    renderIssues();
    toast('Fix the issues in the level panel before playing.');
    $('validate').focus();
    return;
  }
  try {
    if (!save()) return;
    localStorage.setItem(L.PLAY_KEY, JSON.stringify(L.read(model.map)));
    location.href = './?level=editor';
  } catch (error) {
    toast('Could not prepare level test: ' + error.message);
  }
};
// R turns what has a direction a quarter turn clockwise (Shift+R the other way): the active
// tool's brush if it has a direction, otherwise the objects in the selected cell.
function turnBrush(turns) {
  const face = (setting, name) => {
    if (setting.value === 'auto' || setting.value === 'top') return false;
    setting.value = JellyEditorModel.turnFace(setting.value, turns);
    for (const input of document.querySelectorAll(`input[name="${name}"]`))
      input.checked = input.value === setting.value;
    return true;
  };
  if (tool === 'conveyor') {
    const [dx, dz] = beltDirection.value.split(',').map(Number);
    beltDirection.value = JellyEditorModel.turnVector(dx, dz, turns).join(',');
    for (const input of document.querySelectorAll('input[name="belt-direction"]'))
      input.checked = input.value === beltDirection.value;
    return true;
  }
  if (tool === 'grate') {
    JellyEditorModel.turnObject('grates', grateSettings, turns);
    renderGrateBrush();
    return true;
  }
  if (tool === 'spikes') return face(spikeFace, 'spike-face');
  if (tool === 'torch') return face(torchFace, 'torch-face');
  return false;
}
function turnObjects(turns) {
  if (turnBrush(turns)) {
    refreshHover();
    invalidate();
    return;
  }
  if (!selected) return;
  const targets = cellObjects(selected.x, selected.z, selected.y).filter(({ key, p }) =>
    JellyEditorModel.turnObject(key, structuredClone(p), turns),
  );
  if (targets.length)
    edit((map) => {
      for (const { key, index } of targets)
        JellyEditorModel.turnObject(key, map[key][index], turns);
    });
}
addEventListener('keydown', (event) => {
  // The levels popup keeps its own keys: Tab, Enter, Escape.
  if ($('levels-dialog').open) return;
  if ((event.ctrlKey || event.metaKey) && event.code === 'KeyS') {
    event.preventDefault();
    if (event.target.closest('input,select,textarea')) event.target.blur();
    save();
    return;
  }
  if (
    event.target.matches('input[type="number"]') &&
    ['ArrowUp', 'ArrowDown'].includes(event.code) &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey
  ) {
    event.preventDefault();
    const input = event.target,
      step = Number.isInteger(Number(input.step || 1)) ? 1 : 0.1;
    const value =
      Math.round(((Number(input.value) || 0) + (event.code === 'ArrowUp' ? step : -step)) * 1e10) /
      1e10;
    const next = Math.max(
      input.min === '' ? -Infinity : Number(input.min),
      Math.min(input.max === '' ? Infinity : Number(input.max), value),
    );
    if (next !== Number(input.value) || input.value === '') {
      input.value = next;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return;
  }
  if (editingField(event.target)) return;
  if (startViewPreview) {
    stopStartViewPreview();
    if (event.code === 'Escape') {
      event.preventDefault();
      return;
    }
  }
  if ((event.ctrlKey || event.metaKey) && event.code === 'KeyZ') {
    event.preventDefault();
    (event.shiftKey ? $('redo') : $('undo')).click();
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.code === 'KeyY') {
    event.preventDefault();
    $('redo').click();
    return;
  }
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  if (panCodes.has(event.code)) {
    event.preventDefault();
    panKeys.add(event.code);
    return;
  }
  if (event.code === 'Space' && event.target.closest('button,a')) return;
  if (event.code === 'Space') {
    event.preventDefault();
    space = true;
  }
  if (event.code === 'Escape') {
    moveObject = null;
    selectTool('select');
  }
  if (event.code === 'KeyF') {
    event.preventDefault();
    fit();
  }
  if (event.code === 'KeyV') selectTool('select');
  if (event.code === 'KeyB') selectTool('floor');
  if (event.code === 'KeyX') selectTool('erase');
  if (event.code === 'KeyH') selectTool('pan');
  if (!event.repeat && event.code === 'KeyQ') turnCamera(-Math.PI / 4);
  if (!event.repeat && event.code === 'KeyE') turnCamera(Math.PI / 4);
  if (event.code === 'KeyR') {
    event.preventDefault();
    turnObjects(event.shiftKey ? -1 : 1);
  }
  if (event.code === 'Delete' && selected) {
    const targets = eraseTargets(selected, selected, selected.y ?? 0);
    edit(() => eraseBoxes(targets));
  }
});
addEventListener('keyup', (event) => {
  panKeys.delete(event.code);
  if (event.code === 'Space') space = false;
});
addEventListener('focusin', (event) => {
  if (editingField(event.target)) {
    panKeys.clear();
    space = false;
  }
});
function releaseCameraKeys() {
  panKeys.clear();
  space = false;
  finishGesture();
}
addEventListener('blur', releaseCameraKeys);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) releaseCameraKeys();
});
new ResizeObserver(() => {
  refreshHover();
  invalidate();
}).observe($('viewport'));
selectTool('select');
renderPanels();
fit();
requestAnimationFrame(cameraTick);
initPreview();
if (startupError) {
  $('save-status').textContent = 'Draft not loaded';
  toast(startupError);
}
