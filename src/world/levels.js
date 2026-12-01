import { grateKey } from './grates.js';
import { levelPillars } from './pillars.js';
import * as campaign from '../../levels/catalog.js';
import * as DMath from './det-math.js';
import { RUNE_OPS, runeConditionMet } from './runes.js';
// Shared editable map format. No live physics state is stored in level files.
const DRAFT_KEY = 'jelly-dnd.editor.v1',
  PLAY_KEY = 'jelly-dnd.play.v1',
  EDITOR_LEVEL_KEY = 'jelly-dnd.editor.open-level';
const copy = (value) => JSON.parse(JSON.stringify(value));
const characters = [
  { name: 'Мох', color: '#9ddd56', glyph: 'ᛉ', keys: 'W A S D' },
  { name: 'Иней', color: '#477bff', glyph: 'ᛟ', keys: '↑ ← ↓ →' },
  { name: 'Уголёк', color: '#ef5346', glyph: 'ᛋ', keys: 'I J K L' },
  { name: 'Аметист', color: '#bb70ef', glyph: 'ᛜ', keys: 'T F G H' },
  { name: 'Янтарь', color: '#edc34e', glyph: 'ᛞ', keys: '8 4 5 6 (Num)' },
];
const portalColors = [
  { id: 'green', name: 'Зелёный', color: characters[0].color, glow: [0.12, 0.9, 0.16] },
  { id: 'blue', name: 'Синий', color: characters[1].color, glow: [0.025, 0.17, 1] },
  { id: 'red', name: 'Красный', color: characters[2].color, glow: [1, 0.065, 0.035] },
  { id: 'violet', name: 'Фиолетовый', color: characters[3].color, glow: [0.7, 0.045, 1] },
  { id: 'amber', name: 'Янтарный', color: '#edb65b', glow: [1, 0.34, 0.025] },
];
const portalColor = (id) => portalColors.find((p) => p.id === id);
const TRIGGER_COLORS = ['green', 'blue', 'red', 'violet', 'amber', 'dark'];
// Everything a mechanism may name as its trigger (by id or by colour).
const triggerList = (map) => [
  ...map.plates,
  ...(map.beholders || []),
  ...(map.runes || []),
  ...(map.sigils || []),
];
// The rune groups of a map, one per colour: its runes, its sigil (if any) and the condition,
// with every id a mechanism may use to name it. A sigil with no runes of its colour yet still
// makes a group (after the others, so their trigger indices stay put): it shows, but never fires.
function runeGroups(map) {
  const colors = [...new Set([...(map.runes || []), ...(map.sigils || [])].map((r) => r.color))];
  return colors.map((color) => {
    const runes = (map.runes || []).filter((r) => r.color === color),
      sigil = (map.sigils || []).find((s) => s.color === color) || null,
      source = sigil || (runes.length === 1 ? runes[0] : null);
    return {
      id: sigil?.id ?? runes[0].id,
      ids: [...runes.map((r) => r.id), ...(sigil ? [sigil.id] : [])],
      color,
      kind: 'runes',
      op: source?.op ?? '=',
      value: source?.value ?? null,
      runes,
      sigil,
    };
  });
}

const limits = {
  blocks: 4096,
  tiles: 256,
  walls: 256,
  grates: 256,
  torches: 8,
  drones: 8,
  beholders: 8,
  plates: 16,
  runes: 16,
  sigils: 8,
  bridges: 16,
  lifts: 16,
  spikes: 32,
  portals: 64,
  conveyors: 256,
  crates: 16,
  archers: 16,
  pickups: 8,
};
const wallFaces = { north: [0, 0, -1], east: [1, 0, 0], south: [0, 0, 1], west: [-1, 0, 0] };
function torchFrame(p) {
  const n = wallFaces[p.face] || wallFaces.south,
    origin = [p.x + n[0] * 0.49, p.y - 0.5, p.z + n[2] * 0.49];
  return {
    origin,
    n,
    u: [n[2], 0, -n[0]],
    light: origin.map((v, k) => v + n[k] * 0.25 + (k === 1 ? 0.32 : 0)),
  };
}
// Hover measures extra clearance above a crystal resting just clear of its tile.
function droneOrigin(p, base = 0, target = null) {
  const origin = [p.x, (p.y ?? base) + 0.64 + (p.hover ?? 0), p.z];
  if (target) {
    if (p.follow?.includes('x')) origin[0] = target.x;
    if (p.follow?.includes('y')) origin[1] = (target.y ?? 0) + 0.64 + (p.hover ?? 0);
    if (p.follow?.includes('z')) origin[2] = target.z;
  }
  return origin;
}
function blank() {
  return {
    version: 1,
    name: 'Новое подземелье',
    size: 16,
    blocks: [],
    tiles: [],
    walls: [],
    grates: [],
    torches: [],
    drones: [],
    beholders: [],
    spawns: characters.map(() => null),
    goals: characters.map(() => null),
    plates: [],
    runes: [],
    sigils: [],
    bridges: [],
    lifts: [],
    spikes: [],
    portals: [],
    conveyors: [],
    crates: [],
    archers: [],
    pickups: [],
  };
}
function surfaceY(map, x, z, ceiling = Infinity) {
  const ys = [
    ...map.tiles.filter((p) => p.x === x && p.z === z).map((p) => p.height),
    ...(map.blocks || []).filter((p) => p.x === x && p.z === z).map((p) => p.y),
  ].filter((y) => y <= ceiling + 0.001);
  return ys.length ? Math.max(...ys) : null;
}
function voxelize(input) {
  const map = read(input),
    occupied = new Set(map.blocks.map((p) => `${p.x},${p.y},${p.z}`));
  const add = (x, y, z) => {
    const key = `${x},${y},${z}`;
    if (!occupied.has(key)) {
      occupied.add(key);
      map.blocks.push({ x, y, z });
    }
  };
  for (const key of [
    'spawns',
    'goals',
    'plates',
    'runes',
    'sigils',
    'bridges',
    'spikes',
    'portals',
    'conveyors',
    'crates',
    'archers',
    'pickups',
    'drones',
    'beholders',
  ])
    for (const p of map[key]) if (p) p.y ??= surfaceY(map, p.x, p.z) ?? 0;
  for (const p of map.lifts) p.y = p.base;
  for (const p of map.tiles) for (let y = 0; y <= Math.ceil(p.height); y++) add(p.x, y, p.z);
  for (const p of map.walls)
    if (p.half >= 0.4)
      for (let y = Math.max(-2, Math.floor(p.base) + 1); y <= Math.ceil(p.base + p.height); y++)
        add(p.x, y, p.z);
  map.tiles = [];
  map.walls = map.walls.filter((p) => p.half < 0.4).map((p) => ({ ...p, y: p.base }));
  return read(map);
}
// Maps in levels/ that the catalog names nowhere: they come last among the extra levels.
let unlisted = [];
function configureUnlisted(files) {
  const listed = new Set([
    ...campaign.standard,
    ...catalogExtraFiles(),
    ...darkFiles(),
    campaign.lobby,
    campaign.lobby4,
  ]);
  unlisted = [...new Set(files)].filter((file) => !listed.has(file));
}
function getExtraFiles() {
  return [...catalogExtraFiles(), ...unlisted];
}
function catalogExtraFiles() {
  if (!Array.isArray(campaign.extra)) return [];
  return campaign.extra.flatMap((entry) =>
    typeof entry === 'string'
      ? [entry]
      : Array.isArray(entry.levels)
        ? entry.levels
        : entry.file
          ? [entry.file]
          : [],
  );
}
// Dark World: the catalog's `dark` pairs a level's file with its darker twin's. The twin opens
// once the level is finished in a run that has put out every torch (see progression.js).
function darkPairs() {
  const pairs = campaign.dark;
  if (!pairs || typeof pairs !== 'object' || Array.isArray(pairs)) return [];
  return Object.entries(pairs).filter(
    ([light, dark]) => typeof light === 'string' && typeof dark === 'string',
  );
}
function darkFiles() {
  return darkPairs().map(([, dark]) => dark);
}
const mapsByFile = new Map();
// A level is known by its key: its file name without ".json" (01-first-steps, lobby-4…).
// Addresses (?level=…), progress, network orders and the editor all go by it. The numbers the
// menu shows (01., E27.) follow the catalog's order and are only ever shown.
const keyOf = (file) => String(file).replace(/\.json$/i, '');
function campaignKeys() {
  return campaign.standard.map(keyOf);
}
function extraKeys() {
  return getExtraFiles().map(keyOf);
}
function darkKeys() {
  return darkFiles().map(keyOf);
}
// The Dark World twin of the level `key`, or null when it has none.
function darkOf(key) {
  const pair = darkPairs().find(([light]) => keyOf(light) === key);
  return pair ? keyOf(pair[1]) : null;
}
// The level a Dark World twin `key` belongs to, or null when `key` is no twin.
function lightOf(key) {
  const pair = darkPairs().find(([, dark]) => keyOf(dark) === key);
  return pair ? keyOf(pair[0]) : null;
}
// 'campaign', 'extra', 'dark', 'lobby', or '' for a key the game does not know.
function levelKind(key) {
  if (campaignKeys().includes(key)) return 'campaign';
  if (extraKeys().includes(key)) return 'extra';
  if (darkKeys().includes(key)) return 'dark';
  return lobbyFile(key) ? 'lobby' : '';
}
function levelFile(key) {
  return levelKind(key) ? (lobbyFile(key) ?? key + '.json') : null;
}
// The level `key` as loaded (configureMaps).
function level(key) {
  const file = levelFile(key);
  if (!file) throw Error('Unknown level: ' + key);
  const data = mapsByFile.get(file);
  if (!data) throw Error('Level has not been loaded: ' + key);
  return copy(data);
}
// What the menu shows before a level's name: "01" in the campaign, "E27" among the extras.
function levelNumber(key) {
  // A Dark World twin shares its level's number, marked with a crescent: "04☾".
  const light = lightOf(key);
  if (light) return levelNumber(light) + '☾';
  const campaignAt = campaignKeys().indexOf(key);
  if (campaignAt >= 0) return String(campaignAt + 1).padStart(2, '0');
  const extraAt = extraKeys().indexOf(key);
  return extraAt >= 0 ? 'E' + String(extraAt + 1).padStart(2, '0') : '';
}
// The level after `key` in its own list (the campaign or the extras), or null at its end.
function nextLevel(key) {
  // After a Dark World twin comes whatever follows its level.
  const light = lightOf(key);
  if (light) return nextLevel(light);
  for (const list of [campaignKeys(), extraKeys()]) {
    const at = list.indexOf(key);
    if (at >= 0) return list[at + 1] ?? null;
  }
  return null;
}
// Loaded maps, by level key.
function configureMaps(maps) {
  for (const [key, map] of Object.entries(maps))
    mapsByFile.set(levelFile(key) ?? keyOf(key) + '.json', copy(map));
}
// By position in the catalog's lists: for tools and tests, never to tell levels apart.
function standardLevel(n) {
  const key = campaignKeys()[n - 1];
  if (!key) throw Error('Unknown standard level: ' + n);
  return level(key);
}
function extraLevel(n) {
  const key = extraKeys()[n - 1];
  if (!key) throw Error('Unknown extra level: ' + n);
  return level(key);
}
// The network lobbies (see levels/catalog.js): one for two, one for four. Their finishes are
// colour pads; they count for no progress.
function lobbyFile(key) {
  if (campaign.lobby && key === keyOf(campaign.lobby)) return campaign.lobby;
  if (campaign.lobby4 && key === keyOf(campaign.lobby4)) return campaign.lobby4;
  return undefined;
}
// Players a lobby is for: 2 or 4, or 0 when `key` is no lobby.
function lobbyPlayers(key) {
  const file = lobbyFile(key);
  return !file ? 0 : file === campaign.lobby4 ? 4 : 2;
}
function lobbyKey(players = 2) {
  return keyOf(players === 4 ? campaign.lobby4 : campaign.lobby);
}
function lobbyLevel(key = lobbyKey()) {
  if (!lobbyFile(key)) throw Error('Unknown lobby: ' + key);
  return level(key);
}
// The extra levels for four (the catalog group with players: 4), as level keys.
function fourPlayerLevels() {
  return (Array.isArray(campaign.extra) ? campaign.extra : [])
    .flatMap((entry) => (entry?.players === 4 && Array.isArray(entry.levels) ? entry.levels : []))
    .map(keyOf);
}
function displayName(map, language = 'en') {
  return map.names?.[language] || map.name;
}
function read(input) {
  const data = typeof input === 'string' ? JSON.parse(input) : input;
  const fail = (message) => {
    throw new Error(message);
  };
  if (!data || typeof data !== 'object' || Array.isArray(data) || data.version !== 1)
    fail('Нужен файл уровня Jelly & Bones версии 1.');
  if (!Number.isSafeInteger(data.size) || data.size < 8) fail('Недопустимый размер карты.');
  const map = blank();
  map.size = data.size;
  map.name =
    typeof data.name === 'string'
      ? data.name.trim().slice(0, 80) || 'Без названия'
      : 'Без названия';
  if (typeof data.subcat === 'string') map.subcat = data.subcat.trim();
  // A Dark World map: the same dungeon in violet witch-light (see levelMood in the renderer).
  if (data.theme === 'dark') map.theme = 'dark';
  if (data.names && typeof data.names === 'object' && !Array.isArray(data.names))
    map.names = Object.fromEntries(
      Object.entries(data.names)
        .filter(
          ([lang, value]) =>
            /^[a-z]{2,8}(?:-[a-z0-9]{2,8})?$/i.test(lang) &&
            typeof value === 'string' &&
            value.trim(),
        )
        .map(([lang, value]) => [lang, value.trim().slice(0, 80)]),
    );
  const number = (value, fallback, min, max) => {
    if (value === undefined) return fallback;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max)
      fail('Недопустимое числовое свойство объекта.');
    return value;
  };
  if (data.camera !== undefined) {
    if (!data.camera || typeof data.camera !== 'object' || Array.isArray(data.camera))
      fail('Неверный стартовый ракурс.');
    map.camera = {
      yaw: number(data.camera.yaw, 0, 0, 360) % 360,
      pitch: number(data.camera.pitch, 55, 20, 85),
    };
  }
  const id = (value, fallback) => {
    if (value === undefined) return fallback;
    if (typeof value !== 'string' || !value.trim() || value.length > 64)
      fail('Неверный идентификатор объекта.');
    return value;
  };
  const point = (p) => {
    if (!p || !Number.isSafeInteger(p.x) || !Number.isSafeInteger(p.z))
      fail('Координаты X и Z должны быть целыми.');
    map.size = Math.max(map.size, Math.abs(p.x) + 1, Math.abs(p.z) + 1);
    return { x: p.x, z: p.z, ...(p.y === undefined ? {} : { y: number(p.y, 0, -2, 12) }) };
  };
  const list = (key, convert, max = limits[key]) => {
    const items = data[key] ?? [];
    if (!Array.isArray(items) || items.length > max) fail(`Слишком много объектов: ${key}.`);
    const cells = new Set();
    map[key] = items.map((p, i) => {
      const q = point(p),
        cell =
          key === 'grates'
            ? grateKey({ ...p, ...q })
            : `${q.x},${q.y ?? ''},${q.z}` +
              (key === 'spikes' || key === 'torches' ? ',' + (p.face || 'top') : '');
      if (cells.has(cell)) fail(`Два объекта одного типа в одной клетке: ${key}.`);
      cells.add(cell);
      return { ...q, ...convert(p, i) };
    });
  };
  list('blocks', (p) => {
    if (!Number.isInteger(p.y)) fail('Координата Y куба должна быть целой.');
    if (
      p.color !== undefined &&
      (!Number.isInteger(p.color) || p.color < 0 || p.color >= characters.length)
    )
      fail('Цвет куба должен соответствовать одному из персонажей.');
    if (p.lava !== undefined && p.lava !== true) fail('Флаг лавы куба должен быть true.');
    if (p.lava && p.color !== undefined) fail('Куб не может быть одновременно лавой и цветным.');
    return {
      y: p.y,
      ...(p.color === undefined ? {} : { color: p.color }),
      ...(p.lava ? { lava: true } : {}),
    };
  });
  list('tiles', (p) => ({ height: number(p.height, 0, 0, 3) }));
  list('walls', (p) => ({
    half: number(p.half, 0.5, 0.1, 0.5),
    base: number(p.base, 0, -2, 12),
    height: number(p.height, 1.4, 0.1, 6),
  }));
  list('grates', (p) => {
    if (!Number.isInteger(p.y)) fail('Координата Y решётки должна быть целой.');
    if (p.axis !== undefined && p.axis !== 'x' && p.axis !== 'z')
      fail('Ось решётки должна быть x или z.');
    if (p.plane !== undefined && !['vertical', 'horizontal'].includes(p.plane))
      fail('Положение решётки должно быть вертикальным или горизонтальным.');
    if (p.offset !== undefined && ![-0.5, 0, 0.5].includes(p.offset))
      fail('Решётку можно поставить в центре или на границе клетки.');
    return {
      y: p.y,
      axis: p.axis ?? 'x',
      ...(p.plane === 'horizontal' ? { plane: 'horizontal' } : {}),
      ...(p.offset ? { offset: p.offset } : {}),
    };
  });
  if (
    map.grates.some(
      (g) => !g.offset && map.blocks.some((b) => b.x === g.x && b.y === g.y && b.z === g.z),
    )
  )
    fail('Решётка и каменный куб не могут занимать одну клетку.');
  list('torches', (p) => {
    if (!Number.isInteger(p.y)) fail('Для факела укажите целый Y блока крепления.');
    if (!Object.hasOwn(wallFaces, p.face)) fail('Выберите боковую грань крепления факела.');
    return { face: p.face };
  });
  // Older maps stored free-standing torches as narrow walls. Attach those lights
  // to the nearest existing masonry face once, while importing the definition.
  const oldTorches = map.walls.filter((p) => p.half < 0.4);
  map.walls = map.walls.filter((p) => p.half >= 0.4);
  if (oldTorches.length + map.torches.length > limits.torches)
    fail('На карте может быть не более восьми факелов.');
  for (const old of oldTorches) {
    const candidates = [];
    for (const b of [
      ...map.blocks,
      ...map.walls.map((w) => ({
        x: w.x,
        y: Math.max(-2, Math.min(12, Math.round(old.base) + 1)),
        z: w.z,
        base: w.base,
        height: w.height,
      })),
    ]) {
      if (
        b.color !== undefined ||
        (b.base !== undefined && (b.y - 0.5 < b.base || b.y - 0.5 > b.base + b.height))
      )
        continue;
      for (const [face, n] of Object.entries(wallFaces)) {
        const distance = DMath.hypot(
          old.x - b.x - n[0] * 0.7,
          old.z - b.z - n[2] * 0.7,
          old.base + 0.5 - (b.y - 0.5),
        );
        candidates.push({ x: b.x, y: b.y, z: b.z, face, distance });
      }
    }
    candidates.sort((a, b) => a.distance - b.distance);
    const best = candidates[0] || {
      x: old.x,
      y: Math.min(12, Math.round(old.base) + 1),
      z: old.z,
      face: 'south',
    };
    const { x, y, z, face } = best;
    if (!map.torches.some((p) => p.x === x && p.y === y && p.z === z && p.face === face))
      map.torches.push({ x, y, z, face });
  }
  if (map.torches.length > limits.torches) fail('На карте может быть не более восьми факелов.');
  for (const key of ['spawns', 'goals']) {
    if (!Array.isArray(data[key]) || data[key].length < 1 || data[key].length > characters.length)
      fail('Допустимо от одного до пяти слотов персонажей.');
    map[key] = Array.from({ length: characters.length }, (_, i) =>
      data[key][i] == null ? null : point(data[key][i]),
    );
  }
  list('plates', (p, i) => ({
    id: id(p.id, `plate-${i + 1}`),
    color: TRIGGER_COLORS.includes(p.color) ? p.color : 'red',
  }));
  if (new Set(map.plates.map((p) => p.id)).size !== map.plates.length)
    fail('Идентификаторы кнопок должны быть уникальными.');
  // Number runes: a cube jelly on each rune of a colour group shows a die face on top, and the
  // group fires once their sum meets its condition. A group of several runes takes its
  // condition from the sigil of its colour; a lone rune may carry its own.
  const runeCondition = (p, what) => {
    if (p.op !== undefined && !RUNE_OPS.includes(p.op)) fail(`Неверное условие: ${what}.`);
    if (p.value !== undefined && (!Number.isInteger(p.value) || p.value < 1 || p.value > 24))
      fail(`Число ${what} должно быть от 1 до 24.`);
    return {
      ...(p.op !== undefined || p.value !== undefined ? { op: p.op ?? '=' } : {}),
      ...(p.value !== undefined ? { value: p.value } : {}),
    };
  };
  const runeColor = (p) => (TRIGGER_COLORS.includes(p.color) ? p.color : 'violet');
  list('runes', (p, i) => ({
    id: id(p.id, `rune-${i + 1}`),
    color: runeColor(p),
    ...runeCondition(p, 'руны'),
  }));
  list('sigils', (p, i) => {
    const condition = runeCondition({ op: '=', value: 7, ...p }, 'сигила');
    return { id: id(p.id, `sigil-${i + 1}`), color: runeColor(p), ...condition };
  });
  if (new Set(map.sigils.map((p) => p.color)).size !== map.sigils.length)
    fail('У каждого цвета рун может быть только один сигил.');
  list('beholders', (p, i) => {
    const dx = number(p.dx, 0, -1, 1),
      dz = number(p.dz, 1, -1, 1);
    if (!Number.isInteger(dx) || !Number.isInteger(dz) || Math.abs(dx) + Math.abs(dz) !== 1)
      fail('Бехольдер должен смотреть вдоль сетки.');
    if (p.sleep !== undefined && typeof p.sleep !== 'string')
      fail('Неверный триггер сна бехольдера.');
    return {
      id: id(p.id, `beholder-${i + 1}`),
      color: ['green', 'blue', 'red', 'violet', 'amber', 'dark'].includes(p.color)
        ? p.color
        : 'red',
      dx,
      dz,
      ...(p.sleep ? { sleep: p.sleep } : {}),
    };
  });
  const triggers = [...map.plates, ...(map.beholders || []), ...map.runes, ...map.sigils];
  if (new Set(triggers.map((p) => p.id)).size !== triggers.length)
    fail('Идентификаторы триггеров должны быть уникальными.');
  list('bridges', (p) => {
    const color =
        Number.isInteger(p.color) && p.color >= 0 && p.color < characters.length ? p.color : null,
      spectral = p.type === 'spectral' || (p.type !== 'wood' && color !== null);
    return {
      plate: typeof p.plate === 'string' ? p.plate : '',
      y: number(p.y, 0, -2, 12),
      ...(spectral ? { color: color ?? 1 } : {}),
    };
  });
  list('lifts', (p) => {
    if (p.plate !== undefined && typeof p.plate !== 'string') fail('Неверный триггер лифта.');
    return {
      base: number(p.base, 0, -2, 12),
      top: number(p.top, 1, -2, 12),
      ...(p.plate ? { plate: p.plate } : {}),
    };
  });
  list('spikes', (p) => {
    if (p.face !== undefined && !['top', 'north', 'east', 'south', 'west'].includes(p.face))
      fail('Неизвестная сторона крепления шипов.');
    if (
      p.color !== undefined &&
      (!Number.isInteger(p.color) || p.color < 0 || p.color >= characters.length)
    )
      fail('Неизвестный цвет шипов.');
    if (p.face && p.face !== 'top' && !Number.isInteger(p.y))
      fail('Для настенных шипов укажите целый Y блока крепления.');
    if (p.enabled !== undefined && typeof p.enabled !== 'boolean')
      fail('Состояние шипов должно быть вкл/выкл.');
    if (p.plate !== undefined && typeof p.plate !== 'string') fail('Неверная кнопка шипов.');
    return {
      offset: number(p.offset, 0, 0, 3600),
      ...(p.cycle === undefined ? {} : { cycle: number(p.cycle, 5.8, 0, 3600) }),
      ...(p.enabled === undefined ? {} : { enabled: p.enabled }),
      ...(p.plate ? { plate: p.plate } : {}),
      ...(p.face && p.face !== 'top' ? { face: p.face } : {}),
      ...(p.color === undefined ? {} : { color: p.color }),
    };
  });
  list('portals', (p) => {
    if (!portalColor(p.color)) fail('Неизвестный цвет портала.');
    return { color: p.color };
  });
  // A barrel is a large crate lying along its axis ('x' or 'z').
  list('crates', (p) => {
    if (p.barrel !== undefined && p.barrel !== 'x' && p.barrel !== 'z')
      fail('Ось бочки должна быть x или z.');
    return p.barrel ? { large: true, barrel: p.barrel } : p.large ? { large: true } : {};
  });
  list('drones', (p) => {
    const color = p.color ?? 3,
      target = p.target ?? -1;
    if (!Number.isInteger(color) || color < 0 || color >= characters.length)
      fail('Неизвестный цвет луча дрона.');
    if (!Number.isInteger(target) || target < -1 || target >= characters.length)
      fail('Неизвестная цель дрона.');
    if (p.direction !== undefined && !['north', 'east', 'south', 'west'].includes(p.direction))
      fail('Неизвестное направление луча дрона.');
    if (
      p.beamMode !== undefined &&
      !['always', 'off', 'trigger-on', 'trigger-off'].includes(p.beamMode)
    )
      fail('Неизвестный режим луча дрона.');
    if (p.plate !== undefined && typeof p.plate !== 'string') fail('Неверный триггер луча дрона.');
    if (
      p.follow !== undefined &&
      (!Array.isArray(p.follow) ||
        p.follow.some((axis) => !['x', 'y', 'z'].includes(axis)) ||
        new Set(p.follow).size !== p.follow.length)
    )
      fail('Для движения дрона выберите оси X, Y или Z.');
    return {
      color,
      target,
      hover: number(p.hover, 0, 0, 6),
      ...(p.direction ? { direction: p.direction } : {}),
      ...(p.beamMode && p.beamMode !== 'always' ? { beamMode: p.beamMode } : {}),
      ...(p.plate ? { plate: p.plate } : {}),
      ...(p.follow?.length
        ? { follow: ['x', 'y', 'z'].filter((axis) => p.follow.includes(axis)) }
        : {}),
    };
  });
  list('conveyors', (p) => {
    const dx = number(p.dx, 0, -1, 1),
      dz = number(p.dz, 1, -1, 1);
    if (Math.abs(dx) + Math.abs(dz) !== 1 || !Number.isInteger(dx) || !Number.isInteger(dz))
      fail('Конвейер должен двигаться вдоль сетки.');
    return { dx, dz, speed: number(p.speed, 0.85, 0.2, 2.5) };
  });
  list('archers', (p) => {
    const dx = number(p.dx, 0, -1, 1),
      dz = number(p.dz, 1, -1, 1);
    if (Math.abs(dx) + Math.abs(dz) !== 1 || !Number.isInteger(dx) || !Number.isInteger(dz))
      fail('Лучник должен смотреть вдоль сетки.');
    return {
      dx,
      dz,
      interval: number(p.interval, 2.4, 0.6, 10),
      firstShot: number(p.firstShot, 1.6, 0.1, 10),
    };
  });
  list('pickups', (p, i) => {
    if (!['shield', 'sword'].includes(p.kind)) fail('Неизвестный предмет.');
    return { id: id(p.id, `item-${i + 1}`), kind: p.kind };
  });
  if (new Set(map.pickups.map((p) => p.id)).size !== map.pickups.length)
    fail('Идентификаторы предметов должны быть уникальными.');
  // Bridges and lifts fill their own cell. Older maps also kept a stone cube there, which
  // play and rendering always ignored; drop it so the editor no longer shows or counts it.
  map.blocks = map.blocks.filter(
    (b) =>
      !map.bridges.some((q) => q.x === b.x && q.z === b.z && (q.y ?? 0) === b.y) &&
      !map.lifts.some((q) => q.x === b.x && q.z === b.z && q.base === b.y),
  );
  return map;
}
function issues(map) {
  const result = [],
    height = (p) => p.y ?? surfaceY(map, p.x, p.z),
    tile = (p) =>
      height(p) !== null &&
      (map.tiles.some((t) => t.x === p.x && t.z === p.z && Math.abs(t.height - height(p)) < 0.01) ||
        map.blocks?.some((t) => t.x === p.x && t.z === p.z && t.y === height(p))),
    at = (a, p) =>
      a.some(
        (q) =>
          q &&
          q.x === p.x &&
          q.z === p.z &&
          Math.abs((q.y ?? surfaceY(map, q.x, q.z) ?? 0) - (height(p) ?? 0)) < 0.1,
      );
  const names = characters.map((p) => p.name);
  if (!map.spawns.some(Boolean)) result.push('Добавьте хотя бы одного персонажа.');
  for (const key of ['spawns', 'goals'])
    map[key].forEach((p, i) => {
      const label = `${key === 'spawns' ? 'Спавн' : 'Финиш'}: ${names[i]}`;
      if (!p) {
        if (key === 'goals' && map.spawns[i]) result.push(`${label} не установлен.`);
        return;
      }
      if (!tile(p) || at(map.bridges, p) || at(map.lifts, p))
        result.push(`${label} должен стоять на постоянной площадке.`);
      if (map.blocks?.some((b) => b.lava && b.x === p.x && b.z === p.z && b.y === height(p)))
        result.push(`${label} не может стоять на лаве.`);
      if (
        map.blocks?.some((b) => b.x === p.x && b.z === p.z && b.y === height(p) && b.color === i) &&
        !map.tiles.some((t) => t.x === p.x && t.z === p.z && t.height === height(p))
      )
        result.push(`${label}: куб провалится сквозь площадку своего цвета.`);
      if (
        at(map.walls, p) ||
        at(
          map.spikes.filter((s) => !s.face && (s.color === undefined || s.color !== i)),
          p,
        ) ||
        at(map.portals, p) ||
        at(map.archers, p) ||
        at(map.beholders || [], p) ||
        (key === 'spawns' && at(map.crates, p))
      )
        result.push(`${label} перекрыт другим объектом.`);
      if (key === 'goals' && at(map.conveyors, p))
        result.push(`${label} не должен находиться на конвейере.`);
      if (
        map.blocks?.some(
          (b) =>
            b.color !== i &&
            b.x === p.x &&
            b.z === p.z &&
            b.y > height(p) &&
            b.y - 1 < height(p) + 0.86,
        )
      )
        result.push(`${label}: недостаточно места над кубом.`);
    });
  if (map.spawns.filter(Boolean).some((p, i, a) => a.some((q, j) => j !== i && at([q], p))))
    result.push('Спавны персонажей должны находиться в разных клетках.');
  if (map.goals.filter(Boolean).some((p, i, a) => a.some((q, j) => j !== i && at([q], p))))
    result.push('Финиши должны находиться в разных клетках.');
  for (const color of portalColors) {
    const count = map.portals.filter((p) => p.color === color.id).length;
    if (count === 1) result.push(`${color.name} портал: нужно минимум два одного цвета.`);
  }
  for (const b of map.bridges)
    if (!triggerList(map).some((p) => p.id === b.plate || p.color === b.plate))
      result.push(`Мост ${b.x}, ${b.z} не привязан к кнопке.`);
  for (const s of map.spikes)
    if (s.plate && !triggerList(map).some((p) => p.id === s.plate || p.color === s.plate))
      result.push(`Шипы ${s.x}, ${s.z}: связанная кнопка не найдена.`);
  const triggerFound = (ref) => triggerList(map).some((p) => p.id === ref || p.color === ref);
  for (const l of map.lifts) {
    if (l.top <= l.base) result.push(`Верх лифта ${l.x}, ${l.z} должен быть выше основания.`);
    if (l.plate && !triggerFound(l.plate))
      result.push(`Лифт ${l.x}, ${l.z}: связанная кнопка не найдена.`);
  }
  for (const b of map.beholders || [])
    if (b.sleep && !triggerFound(b.sleep))
      result.push(`Бехольдер ${b.x}, ${b.z}: триггер сна не найден.`);
  for (const group of runeGroups(map)) {
    const name = `Руны (${group.color})`;
    if (group.runes.length > 1 && !group.sigil)
      result.push(`${name}: группе из нескольких рун нужен сигил с условием.`);
    if (group.value === null) result.push(`${name}: не задано число условия.`);
  }
  for (const s of map.sigils || [])
    if (!(map.runes || []).some((r) => r.color === s.color))
      result.push(`Сигил ${s.x}, ${s.z}: нет рун его цвета.`);
  const features = [
    'plates',
    'runes',
    'sigils',
    'lifts',
    'spikes',
    'portals',
    'conveyors',
    'crates',
    'archers',
    'pickups',
  ];
  for (const key of [...features, 'bridges'])
    for (const p of map[key] || []) {
      if (key === 'spikes' && p.face) {
        if (!map.blocks.some((b) => b.x === p.x && b.z === p.z && b.y === p.y))
          result.push(`Настенным шипам ${p.x}, ${p.y}, ${p.z} нужен блок крепления.`);
        continue;
      }
      if (key !== 'bridges' && key !== 'lifts' && !tile(p))
        result.push(`Нет пола под объектом ${p.x}, ${p.z}.`);
      if (at(map.walls, p)) result.push(`Объект ${p.x}, ${p.z} перекрыт стеной.`);
      if (key !== 'bridges' && at(map.bridges, p))
        result.push(`Объект ${p.x}, ${p.z} стоит на мосту.`);
    }
  for (const p of map.lifts)
    if (
      features.some(
        (key) =>
          key !== 'lifts' &&
          at(key === 'spikes' ? map[key].filter((s) => !s.face) : map[key] || [], p),
      )
    )
      result.push(`Лифт ${p.x}, ${p.z} перекрыт другим объектом.`);
  for (const p of map.conveyors)
    if (
      ['plates', 'runes', 'sigils', 'spikes', 'portals'].some((key) =>
        at(key === 'spikes' ? map[key].filter((s) => !s.face) : map[key] || [], p),
      )
    )
      result.push(`Конвейер ${p.x}, ${p.z} перекрыт другим механизмом.`);
  for (const p of map.torches || [])
    if (
      !map.blocks.some((b) => b.x === p.x && b.z === p.z && b.y === p.y && b.color === undefined) &&
      !map.walls.some(
        (w) => w.x === p.x && w.z === p.z && p.y - 0.5 >= w.base && p.y - 0.5 <= w.base + w.height,
      )
    )
      result.push(`Факелу ${p.x}, ${p.y}, ${p.z} нужен каменный блок крепления.`);
  for (const p of map.beholders || []) {
    const y = p.y ?? surfaceY(map, p.x, p.z) ?? 0;
    if (
      map.blocks.some((b) => b.x === p.x && b.z === p.z && b.y > y + 0.05 && b.y - 1 < y + 1.4) ||
      map.walls.some(
        (w) => w.x === p.x && w.z === p.z && w.base < y + 1.4 && w.base + w.height > y + 0.05,
      )
    )
      result.push(`Бехольдер ${p.x}, ${p.z} находится внутри камня.`);
  }
  for (const p of map.drones || []) {
    if (
      ['trigger-on', 'trigger-off'].includes(p.beamMode) &&
      !triggerList(map).some((q) => p.plate && (q.id === p.plate || q.color === p.plate))
    )
      result.push(`Триггер луча не найден: ${p.x}, ${p.z}.`);
    if (p.target >= 0 && (!p.direction || p.follow?.length) && !map.spawns[p.target])
      result.push(`Дрон ${p.x}, ${p.z}: выбранная цель не участвует в уровне.`);
    const y = droneOrigin(p, surfaceY(map, p.x, p.z) ?? 0)[1];
    if (
      map.blocks.some((b) => b.x === p.x && b.z === p.z && b.y > y - 0.56 && b.y - 1 < y + 0.56) ||
      map.walls.some(
        (w) => w.x === p.x && w.z === p.z && w.base < y + 0.56 && w.base + w.height > y - 0.56,
      )
    )
      result.push(`Дрон ${p.x}, ${p.z} находится внутри камня.`);
  }
  return [...new Set(result)];
}
function instantiate(map, Physics, Soft) {
  const floor = new Set(map.tiles.map((p) => `${p.x},${p.z}`)),
    plates = copy(map.plates),
    beholders = copy(map.beholders || []),
    groups = runeGroups(copy(map)),
    triggers = [...plates, ...beholders, ...groups],
    bridges = map.bridges.map((p) => ({
      ...p,
      plate: triggers.findIndex(
        (q) => q.id === p.plate || q.color === p.plate || q.ids?.includes(p.plate),
      ),
    }));
  const world = new Physics.World(
    floor,
    bridges,
    plates,
    map.walls.map((p) => ({
      x: p.x,
      z: p.z,
      half: p.half,
      minY: p.base,
      height: p.base + p.height,
    })),
  );
  world.size = map.size;
  world.beholders = beholders;
  world.runeGroups = groups;
  world.grates = copy(map.grates || []);
  world.torches = copy(map.torches || []);
  world.drones = copy(map.drones || []);
  // Directional emitters use authored terrain as their anchor, independent of live supports.
  for (const d of world.drones) if (d.direction) d.y ??= surfaceY(map, d.x, d.z) ?? 0;
  world.blocks = copy(map.blocks || []);
  world.blockColumns = new Map();
  for (const b of world.blocks) {
    const key = `${b.x},${b.z}`;
    if (!world.blockColumns.has(key)) world.blockColumns.set(key, []);
    world.blockColumns.get(key).push(b.y);
  }
  // Lava blocks are solid, but a jelly standing on one burns (see level-features).
  world.lavaBlocks = new Set(world.blocks.filter((b) => b.lava).map((b) => `${b.x},${b.y},${b.z}`));
  world.blockColors = new Map(
    world.blocks.filter((b) => b.color !== undefined).map((b) => [`${b.x},${b.y},${b.z}`, b.color]),
  );
  for (const p of map.tiles) if (p.height) world.heights.set(`${p.x},${p.z}`, p.height);
  world.lifts = map.lifts.map((p) => ({ ...p, height: p.base, target: p.base }));
  // Columns under the map: shared by physics (solid wall segments) and rendering.
  world.pillars = levelPillars(world.blocks.filter((b) => !world.mountedAt(b.x, b.z, b.y)));
  world.spikes = copy(map.spikes);
  world.portals = copy(map.portals);
  world.conveyors = copy(map.conveyors);
  world.archers = copy(map.archers);
  world.pickups = map.pickups.map((p) => ({ ...p, holder: null, durability: 3, destroyed: false }));
  world.goals = map.goals.flatMap((p, slot) => (p ? [{ ...p, slot }] : []));
  const soft = new Soft.System();
  world.soft = soft;
  const slots = map.spawns.flatMap((p, slot) => (p ? [slot] : [])),
    start = slots.map((slot) => ({
      ...map.spawns[slot],
      y: map.spawns[slot].y ?? world.heightAt(map.spawns[slot].x, map.spawns[slot].z) ?? 0,
    }));
  const players = start.map((p, i) => ({
    ...p,
    slot: slots[i],
    spawn: { ...p },
    state: 'alive',
    vy: 0,
    vx: 0,
    vz: 0,
    deaths: 0,
    respawnTimer: 0,
    respawnFlash: 0,
    rx: p.x,
    rz: p.z,
    bounce: 0,
    impact: 0,
    squish: 0,
    squishVelocity: 0,
    portalLock: null,
    portalCooldown: 0,
    portalFlash: 0,
    portalBlocked: false,
    deathReason: null,
    shield: null,
    shieldHP: 0,
    sword: null,
    facingX: 0,
    facingZ: 1,
    launchTimer: 0,
    bashCooldown: 0,
    attackTime: 0,
    attackCooldown: 0,
  }));
  const crates = map.crates.map((p) => {
    const y = p.y ?? world.heightAt(p.x, p.z) ?? 0;
    return {
      ...p,
      y,
      spawn: { ...p, y },
      kind: 'crate',
      state: 'alive',
      vx: 0,
      vy: 0,
      vz: 0,
      deaths: 0,
    };
  });
  const bodies = [...players, ...crates];
  world.bodies = bodies;
  return {
    definition: map,
    floor,
    world,
    soft,
    start,
    players,
    crates,
    bodies,
    plates,
    bridges,
    goals: world.goals,
  };
}
// ?level=<key> opens that level (the first of the campaign when it names none the game
// knows); ?level=editor, the map the editor last sent to play.
function forGame(storage, search = '') {
  const key = /(?:^|[?&])level=([\w-]+)(?:&|$)/.exec(search)?.[1];
  if (key !== 'editor') return read(level(levelKind(key) ? key : campaignKeys()[0]));
  const saved = storage?.getItem(PLAY_KEY);
  if (!saved) throw new Error('Тестовый уровень не найден. Откройте редактор и нажмите «Играть».');
  const map = read(saved),
    errors = issues(map);
  if (errors.length) throw new Error(errors.join('\n'));
  return map;
}
const api = {
  TRIGGER_COLORS,
  RUNE_OPS,
  runeGroups,
  runeConditionMet,
  triggerList,
  DRAFT_KEY,
  PLAY_KEY,
  EDITOR_LEVEL_KEY,
  characters,
  portalColors,
  portalColor,
  limits,
  copy,
  blank,
  read,
  issues,
  instantiate,
  forGame,
  surfaceY,
  voxelize,
  wallFaces,
  torchFrame,
  droneOrigin,
  get campaignKeys() {
    return campaignKeys();
  },
  get extraKeys() {
    return extraKeys();
  },
  get extraFiles() {
    return getExtraFiles();
  },
  get unlistedFiles() {
    return [...unlisted];
  },
  get darkFiles() {
    return darkFiles();
  },
  get darkKeys() {
    return darkKeys();
  },
  darkPairs,
  darkOf,
  lightOf,
  standardLevel,
  extraLevel,
  lobbyLevel,
  lobbyFile,
  lobbyPlayers,
  lobbyKey,
  level,
  levelKind,
  levelFile,
  levelNumber,
  nextLevel,
  keyOf,
  configureUnlisted,
  fourPlayerLevels,
  displayName,
};
export default api;
export {
  TRIGGER_COLORS,
  RUNE_OPS,
  runeGroups,
  runeConditionMet,
  triggerList,
  DRAFT_KEY,
  PLAY_KEY,
  EDITOR_LEVEL_KEY,
  characters,
  portalColors,
  portalColor,
  limits,
  copy,
  blank,
  read,
  issues,
  instantiate,
  forGame,
  surfaceY,
  voxelize,
  wallFaces,
  torchFrame,
  droneOrigin,
  standardLevel,
  extraLevel,
  lobbyLevel,
  lobbyFile,
  lobbyPlayers,
  lobbyKey,
  level,
  levelKind,
  levelFile,
  levelNumber,
  nextLevel,
  keyOf,
  configureUnlisted,
  fourPlayerLevels,
  displayName,
  configureMaps,
  darkPairs,
  darkOf,
  lightOf,
};
