import { grateKey } from '../world/grates.js';
import * as levelFormat from '../world/levels.js';

const riderKeys = [
  'walls',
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
];
const surface = ['plates', 'runes', 'sigils', 'bridges', 'lifts', 'spikes', 'portals', 'conveyors'],
  props = ['crates', 'archers', 'pickups'];
export class Model {
  constructor(map) {
    this.map = levelFormat.read(map);
    this.undoStack = [];
    this.redoStack = [];
    this.before = null;
  }
  begin() {
    if (!this.before) this.before = levelFormat.copy(this.map);
  }
  commit() {
    if (!this.before) return false;
    const before = this.before;
    this.before = null;
    if (JSON.stringify(before) === JSON.stringify(this.map)) return false;
    this.undoStack.push(before);
    if (this.undoStack.length > 80) this.undoStack.shift();
    this.redoStack = [];
    return true;
  }
  change(fn) {
    this.begin();
    try {
      fn(this.map);
      this.map = levelFormat.read(this.map);
      return this.commit();
    } catch (error) {
      this.map = this.before;
      this.before = null;
      throw error;
    }
  }
  undo() {
    if (!this.undoStack.length) return false;
    this.redoStack.push(levelFormat.copy(this.map));
    this.map = this.undoStack.pop();
    return true;
  }
  redo() {
    if (!this.redoStack.length) return false;
    this.undoStack.push(levelFormat.copy(this.map));
    this.map = this.redoStack.pop();
    return true;
  }
  load(map) {
    const next = levelFormat.read(map);
    return this.change(() => {
      this.map = next;
    });
  }
  // A new rune joins its colour's group; the first rune of a colour, with no sigil yet, gets
  // its own number so it works alone. A sigil starts at Σ = 7.
  runeDefaults(key, existing, options = {}) {
    const color = options.color || existing?.color || 'violet',
      id = existing?.id || this.id(key === 'runes' ? 'rune' : 'sigil');
    if (key === 'sigils')
      return { id, color, op: existing?.op || '=', value: existing?.value ?? 7 };
    const lone =
      !this.map.runes.some((r) => r.color === color && r !== existing) &&
      !this.map.sigils.some((s) => s.color === color);
    return {
      id,
      color,
      ...(existing?.value !== undefined
        ? { op: existing.op || '=', value: existing.value }
        : lone
          ? { op: '=', value: 6 }
          : {}),
    };
  }
  id(prefix) {
    const used = new Set(
      [
        ...this.map.plates,
        ...this.map.beholders,
        ...this.map.pickups,
        ...(this.map.runes || []),
        ...(this.map.sigils || []),
      ].map((p) => p.id),
    );
    let n = 1;
    while (used.has(`${prefix}-${n}`)) n++;
    return `${prefix}-${n}`;
  }
  at(key, x, z, y) {
    return this.map[key].find(
      (p) =>
        p &&
        p.x === x &&
        p.z === z &&
        (y === undefined ||
          Math.abs(
            (p.y ?? (key === 'tiles' ? p.height : (levelFormat.surfaceY(this.map, x, z) ?? 0))) - y,
          ) < 0.01),
    );
  }
  layer(y) {
    if (!Number.isInteger(y) || y < -2 || y > 12)
      throw new Error('Y layer must be an integer from −2 to 12.');
  }
  cube(x, y, z) {
    this.layer(y);
    this.map.grates = this.map.grates.filter(
      (p) => p.x !== x || p.y !== y || p.z !== z || p.offset,
    );
    let p = this.at('blocks', x, z, y);
    if (!p) {
      if (this.map.blocks.length >= levelFormat.limits.blocks)
        throw new Error('Stone cube limit reached.');
      p = { x, y, z };
      this.map.blocks.push(p);
    }
    return p;
  }
  paintVoxel(tool, x, y, z, options = {}) {
    if (tool === 'select') return;
    if (tool === 'erase') {
      this.erase(x, z, y);
      return;
    }
    if (
      tool === 'floor' ||
      tool === 'cube' ||
      tool === 'wall' ||
      tool === 'lava' ||
      /^color-[0-4]$/.test(tool)
    ) {
      const p = this.cube(x, y, z);
      if (tool.startsWith('color-')) p.color = Number(tool.slice(-1));
      else delete p.color;
      if (tool === 'lava') p.lava = true;
      else delete p.lava;
      return;
    }
    if (tool === 'grate') {
      this.layer(y);
      const p = {
          x,
          y,
          z,
          axis: options.axis ?? 'x',
          ...(options.plane === 'horizontal' ? { plane: 'horizontal' } : {}),
          ...(options.offset ? { offset: options.offset } : {}),
        },
        existing = this.map.grates.find((q) => grateKey(q) === grateKey(p));
      if (existing) {
        existing.axis = p.axis;
        return;
      }
      if (this.map.grates.length >= levelFormat.limits.grates)
        throw new Error('Grate limit reached.');
      // Boundary sections can share a cell with stone; only an interior section replaces it.
      if (!p.offset) {
        const grates = this.map.grates;
        this.erase(x, z, y);
        this.map.grates = grates;
      }
      this.map.grates.push(p);
      return;
    }
    // Floor objects never add stone under themselves: the floor is painted separately.
    if (/^(spawn|goal)-[0-4]$/.test(tool)) {
      this.layer(y);
      this.map[tool.startsWith('spawn') ? 'spawns' : 'goals'][Number(tool.slice(-1))] = { x, y, z };
      return;
    }
    if (tool === 'drone') {
      const p = this.at('drones', x, z, y);
      if (p) return;
      if (this.map.drones.length >= levelFormat.limits.drones)
        throw new Error('The map already has eight drones.');
      this.map.drones.push({ x, y, z, color: 3, target: -1, hover: 0 });
      return;
    }
    if (tool === 'beholder') {
      if (this.at('beholders', x, z, y)) return;
      if (this.map.beholders.length >= levelFormat.limits.beholders)
        throw new Error('Object limit reached.');
      this.map.beholders.push({
        x,
        y,
        z,
        id: this.id('beholder'),
        color: options.color || 'red',
        dx: 0,
        dz: 1,
      });
      return;
    }
    if (tool === 'torch') {
      const face = options.face || 'south';
      if (!Object.hasOwn(levelFormat.wallFaces, face))
        throw new Error('Attach the torch to a side face.');
      if (this.map.torches.some((p) => p.x === x && p.y === y && p.z === z && p.face === face))
        return;
      if (this.map.torches.length >= levelFormat.limits.torches)
        throw new Error('The map already has eight torches.');
      const block = this.at('blocks', x, z, y);
      if (block?.color !== undefined) throw new Error('A torch needs a plain stone block.');
      this.cube(x, y, z);
      this.map.torches.push({ x, y, z, face });
      return;
    }
    const key =
      tool.startsWith('portal-') && levelFormat.portalColor(tool.slice(7))
        ? 'portals'
        : {
            plate: 'plates',
            rune: 'runes',
            sigil: 'sigils',
            bridge: 'bridges',
            lift: 'lifts',
            spikes: 'spikes',
            conveyor: 'conveyors',
            crate: 'crates',
            'crate-large': 'crates',
            barrel: 'crates',
            archer: 'archers',
            shield: 'pickups',
            sword: 'pickups',
          }[tool];
    if (!key) return;
    if (key === 'spikes') {
      const face = options.face || 'top',
        same = (p) => p.x === x && p.z === z && p.y === y,
        existing = this.map.spikes.find((p) => same(p) && (p.face || 'top') === face);
      if (!existing && this.map.spikes.length >= levelFormat.limits.spikes)
        throw new Error('Object limit reached.');
      // Wall spikes hang on a stone block; floor spikes leave the floor to the brush.
      if (face === 'top') this.layer(y);
      else this.cube(x, y, z);
      if (face === 'top') {
        for (const other of surface.filter((k) => k !== 'spikes'))
          this.map[other] = this.map[other].filter((p) => !same(p));
        this.map.walls = this.map.walls.filter((p) => !same(p));
      }
      this.map.spikes = this.map.spikes.filter((p) => !same(p) || (p.face || 'top') !== face);
      const color = options.color === null ? undefined : (options.color ?? existing?.color);
      this.map.spikes.push({
        ...existing,
        x,
        y,
        z,
        offset: existing?.offset || 0,
        ...(face === 'top' ? {} : { face }),
        ...(color === undefined ? {} : { color }),
      });
      if (face === 'top') delete this.map.spikes.at(-1).face;
      if (color === undefined) delete this.map.spikes.at(-1).color;
      return;
    }
    const existing = this.at(key, x, z, y);
    if (!existing && this.map[key].length >= levelFormat.limits[key])
      throw new Error('Object limit reached.');
    if (key === 'portals' && existing?.color === tool.slice(7)) return;
    this.layer(y);
    const groups = surface.includes(key)
      ? surface
      : props.includes(key)
        ? props
        : ['walls', ...surface, ...props];
    for (const other of groups)
      this.map[other] = this.map[other].filter((p) => p.x !== x || p.z !== z || p.y !== y);
    if (key !== 'walls')
      this.map.walls = this.map.walls.filter((p) => p.x !== x || p.z !== z || p.y !== y);
    const p = { x, y, z };
    if (key === 'walls') Object.assign(p, { half: 0.17, base: y, height: 0.56 });
    if (key === 'plates')
      Object.assign(p, {
        id: existing?.id || this.id('plate'),
        color: options.color || existing?.color || 'red',
      });
    if (key === 'runes' || key === 'sigils')
      Object.assign(p, this.runeDefaults(key, existing, options));
    if (key === 'bridges')
      Object.assign(p, {
        plate:
          existing?.plate ||
          options.plate ||
          this.map.plates[0]?.id ||
          this.map.beholders[0]?.id ||
          '',
        ...(Number.isInteger(options.color)
          ? { color: options.color }
          : Number.isInteger(existing?.color)
            ? { color: existing.color }
            : {}),
      });
    if (key === 'lifts')
      Object.assign(p, {
        base: y,
        top: existing?.top ?? Math.min(12, y + 1),
        ...(existing?.plate ? { plate: existing.plate } : {}),
      });
    if (key === 'spikes') p.offset = existing?.offset || 0;
    if (key === 'conveyors')
      Object.assign(p, { dx: options.dx ?? 0, dz: options.dz ?? 1, speed: options.speed ?? 0.85 });
    if (key === 'portals') p.color = tool.slice(7);
    if (key === 'archers')
      Object.assign(p, {
        dx: existing?.dx ?? 0,
        dz: existing?.dz ?? 1,
        interval: existing?.interval ?? 2.4,
        firstShot: existing?.firstShot ?? 1.6,
      });
    if (key === 'pickups') Object.assign(p, { id: existing?.id || this.id(tool), kind: tool });
    if (key === 'crates' && tool === 'crate-large') p.large = true;
    if (key === 'crates' && tool === 'barrel')
      Object.assign(p, { large: true, barrel: existing?.barrel ?? 'x' });
    this.map[key].push(p);
  }
  ensureFloor(x, z, height = 0) {
    let p = this.at('tiles', x, z);
    if (!p) {
      p = { x, z, height };
      this.map.tiles.push(p);
    }
    return p;
  }
  erase(x, z, y) {
    const hit = (p) =>
      p && p.x === x && p.z === z && (y === undefined || (p.y ?? p.height ?? 0) === y);
    for (const key of Object.keys(levelFormat.limits))
      this.map[key] = this.map[key].filter((p) => !hit(p));
    for (const key of ['spawns', 'goals'])
      this.map[key] = this.map[key].map((p) => (hit(p) ? null : p));
  }
  paint(tool, x, z, options = {}) {
    if (!Number.isSafeInteger(x) || !Number.isSafeInteger(z) || tool === 'select') return;
    if (tool === 'torch' || tool === 'drone' || tool === 'beholder' || tool === 'grate') {
      this.paintVoxel(tool, x, options.y ?? options.height ?? 0, z, options);
      return;
    }
    if (options.voxel || tool === 'cube' || tool === 'lava' || /^color-[0-4]$/.test(tool)) {
      this.paintVoxel(tool, x, options.y ?? options.height ?? 0, z, options);
      return;
    }
    const height = options.height ?? 0;
    if (tool === 'erase') {
      this.erase(x, z);
      return;
    }
    if (tool === 'floor') {
      const tile = this.ensureFloor(x, z, height),
        old = tile.height;
      tile.height = height;
      const wall = this.at('walls', x, z);
      if (wall) wall.base += height - old;
      const bridge = this.at('bridges', x, z);
      if (bridge) bridge.y = height;
      const lift = this.at('lifts', x, z);
      if (lift) {
        lift.base = height;
        lift.top = Math.min(3, Math.max(height + 1, lift.top + height - old));
      }
      return;
    }
    if (/^(spawn|goal)-[0-4]$/.test(tool)) {
      this.ensureFloor(x, z, height);
      this.map[tool.startsWith('spawn') ? 'spawns' : 'goals'][Number(tool.slice(-1))] = { x, z };
      return;
    }
    const key =
      tool.startsWith('portal-') && levelFormat.portalColor(tool.slice(7))
        ? 'portals'
        : {
            wall: 'walls',
            plate: 'plates',
            rune: 'runes',
            sigil: 'sigils',
            bridge: 'bridges',
            lift: 'lifts',
            spikes: 'spikes',
            conveyor: 'conveyors',
            crate: 'crates',
            'crate-large': 'crates',
            barrel: 'crates',
            archer: 'archers',
            shield: 'pickups',
            sword: 'pickups',
          }[tool];
    if (!key) return;
    if (!this.at(key, x, z) && this.map[key].length >= levelFormat.limits[key])
      throw new Error(`Object limit reached (${levelFormat.limits[key]}).`);
    const existing = this.at(key, x, z);
    if (existing && key === 'conveyors') {
      Object.assign(existing, {
        dx: options.dx ?? existing.dx,
        dz: options.dz ?? existing.dz,
        speed: options.speed ?? existing.speed,
      });
      return;
    }
    if (
      existing &&
      ((key === 'pickups' && existing.kind === tool) ||
        (key === 'portals' && existing.color === tool.slice(7)) ||
        !['pickups', 'portals', 'walls'].includes(key))
    )
      return;
    const floor = this.ensureFloor(x, z, height);
    const group = surface.includes(key)
      ? surface
      : props.includes(key)
        ? props
        : ['walls', ...surface, ...props];
    for (const other of group)
      this.map[other] = this.map[other].filter((p) => p.x !== x || p.z !== z);
    if (key !== 'walls') this.map.walls = this.map.walls.filter((p) => p.x !== x || p.z !== z);
    const p = { x, z };
    if (key === 'walls') Object.assign(p, { half: 0.5, base: floor.height, height: 1.4 });
    if (key === 'plates') Object.assign(p, { id: this.id('plate'), color: options.color || 'red' });
    if (key === 'runes' || key === 'sigils')
      Object.assign(p, this.runeDefaults(key, null, options));
    if (key === 'bridges')
      Object.assign(p, {
        plate: options.plate || this.map.plates[0]?.id || this.map.beholders[0]?.id || '',
        y: floor.height,
        ...(Number.isInteger(options.color) ? { color: options.color } : {}),
      });
    if (key === 'lifts')
      Object.assign(p, { base: floor.height, top: Math.min(3, floor.height + 1) });
    if (key === 'spikes')
      Object.assign(p, {
        offset: 0,
        ...(Number.isInteger(options.color) ? { color: options.color } : {}),
      });
    if (key === 'conveyors')
      Object.assign(p, { dx: options.dx ?? 0, dz: options.dz ?? 1, speed: options.speed ?? 0.85 });
    if (key === 'portals') p.color = tool.slice(7);
    if (key === 'archers') Object.assign(p, { dx: 0, dz: 1, interval: 2.4, firstShot: 1.6 });
    if (key === 'pickups') Object.assign(p, { id: this.id(tool), kind: tool });
    if (key === 'crates' && tool === 'crate-large') p.large = true;
    if (key === 'crates' && tool === 'barrel') Object.assign(p, { large: true, barrel: 'x' });
    this.map[key].push(p);
  }
  eraseObject(key, index) {
    if (
      !Object.hasOwn(this.map, key) ||
      !Array.isArray(this.map[key]) ||
      !Number.isInteger(index) ||
      !this.map[key][index]
    )
      return false;
    if (key === 'spawns' || key === 'goals') this.map[key][index] = null;
    else this.map[key].splice(index, 1);
    return true;
  }
  remove(key, index) {
    return this.change(() => this.eraseObject(key, index));
  }
  orderPortal(index, order) {
    return this.change((map) => {
      const portal = map.portals[index],
        indices = map.portals.flatMap((p, i) => (p.color === portal.color ? [i] : []));
      if (!Number.isInteger(order) || order < 1 || order > indices.length)
        throw new Error('Check the portal number in the chain.');
      const chain = indices.map((i) => map.portals[i]);
      chain.splice(chain.indexOf(portal), 1);
      chain.splice(order - 1, 0, portal);
      indices.forEach((i, n) => (map.portals[i] = chain[n]));
    });
  }
  // Objects that stand on stone cube `index` or hang on its sides: they share its cell and Y.
  riders(index) {
    const b = this.map.blocks[index],
      result = [];
    if (!b) return result;
    for (const key of riderKeys)
      (this.map[key] || []).forEach((p, i) => {
        if (p && p.x === b.x && p.z === b.z && p.y === b.y) result.push({ key, index: i });
      });
    return result;
  }
  // Moves one object; a stone cube carries its riders along unless `carry` is false.
  move(key, index, x, z, height = 0, { carry = false } = {}) {
    return this.change((map) => {
      const riders = carry && key === 'blocks' ? this.riders(index) : [],
        dy = height - (map[key][index].y ?? height);
      this.relocate(key, index, x, z, height);
      for (const r of riders) this.relocate(r.key, r.index, x, z, map[r.key][r.index].y + dy);
    });
  }
  relocate(key, index, x, z, height) {
    const map = this.map,
      p = map[key][index],
      voxel = key === 'blocks' || key === 'beholders' || p.y !== undefined;
    if (
      this.map[key].some(
        (q, j) =>
          j !== index &&
          q &&
          (key === 'grates'
            ? grateKey(q) === grateKey({ ...p, x, y: height, z })
            : q.x === x && q.z === z && (!voxel || q.y === height)) &&
          (!['spikes', 'torches'].includes(key) || (q.face || 'top') === (p.face || 'top')),
      )
    )
      throw new Error('This cell already contains an object of this type.');
    if (voxel) {
      if (key === 'blocks' || key === 'grates') {
        const other = key === 'blocks' ? 'grates' : 'blocks';
        if (
          key === 'grates'
            ? !p.offset && this.at(other, x, z, height)
            : this.map.grates.some((g) => g.x === x && g.y === height && g.z === z && !g.offset)
        )
          throw new Error('This cell already contains another block.');
        this.layer(height);
        if (!Number.isInteger(height)) throw new Error('Y must be an integer.');
      } else if (key === 'torches' || (key === 'spikes' && p.face && p.face !== 'top'))
        this.cube(x, height, z);
      else this.layer(height);
      const delta = height - (p.y || 0);
      Object.assign(p, { x, y: height, z });
      if (key === 'walls') p.base += delta;
      if (key === 'lifts') {
        p.base = height;
        p.top = Math.min(12, p.top + delta);
      }
      return;
    }
    const previousHeight = this.at('tiles', p.x, p.z)?.height || 0,
      floor = this.ensureFloor(x, z, height);
    Object.assign(p, { x, z });
    if (key === 'walls') p.base += floor.height - previousHeight;
    if (key === 'bridges') p.y = floor.height;
    if (key === 'lifts') {
      p.base = floor.height;
      p.top = Math.min(3, p.base + 1);
    }
  }
  resize(size) {
    return this.change((map) => {
      map.size = size;
      for (const key of Object.keys(levelFormat.limits))
        map[key] = map[key].filter((p) => p.x < size && p.z < size);
      for (const key of ['spawns', 'goals'])
        map[key] = map[key].map((p) => (p && (p.x >= size || p.z >= size) ? null : p));
    });
  }
}
const NAME_ADJECTIVES = [
  'amber',
  'ancient',
  'arcane',
  'ashen',
  'bouncy',
  'bronze',
  'chilled',
  'copper',
  'crystal',
  'cursed',
  'deep',
  'dusky',
  'emerald',
  'forgotten',
  'frosted',
  'gilded',
  'hidden',
  'hollow',
  'iron',
  'mossy',
  'quiet',
  'runic',
  'sunken',
  'wobbly',
];
const NAME_NOUNS = [
  'alcove',
  'arch',
  'bastion',
  'bridge',
  'chamber',
  'citadel',
  'corridor',
  'courtyard',
  'crypt',
  'dungeon',
  'gallery',
  'gate',
  'hall',
  'keep',
  'labyrinth',
  'passage',
  'portal',
  'sanctum',
  'shaft',
  'shrine',
  'tower',
  'trial',
  'vault',
  'well',
];

export function randomLevelName(used = new Set(), random = Math.random) {
  const taken = used instanceof Set ? used : new Set(used);
  const pick = (list) => list[Math.floor(random() * list.length) % list.length];
  for (let attempt = 0; attempt < 64; attempt++) {
    const candidate = `${pick(NAME_ADJECTIVES)}-${pick(NAME_NOUNS)}-${Math.floor(random() * 99) + 1}`;
    if (!taken.has(candidate)) return candidate;
  }
  let fallback = 1;
  while (taken.has(`new-level-${fallback}`)) fallback++;
  return `new-level-${fallback}`;
}

export { surface, props };
// Turning objects a quarter turn about the vertical: turns 1 is clockwise seen from above with
// north up (north → east → south → west), -1 the other way.
const FACES = ['north', 'east', 'south', 'west'];
export const turnFace = (face, turns) =>
  FACES.includes(face) ? FACES[(FACES.indexOf(face) + turns + 4) % 4] : face;
// A grid direction (dx, dz) turned: clockwise takes north (0, -1) to east (1, 0).
export const turnVector = (dx, dz, turns) => (turns > 0 ? [-dz || 0, dx] : [dz, -dx || 0]);
// Turns one object in place; returns whether it has a direction to turn.
export function turnObject(key, p, turns) {
  if (key === 'conveyors' || key === 'archers' || key === 'beholders') {
    [p.dx, p.dz] = turnVector(p.dx || 0, p.dz ?? 1, turns);
    return true;
  }
  if (key === 'torches' || (key === 'spikes' && p.face && p.face !== 'top')) {
    p.face = turnFace(p.face, turns);
    return true;
  }
  if (key === 'drones' && p.direction) {
    p.direction = turnFace(p.direction, turns);
    return true;
  }
  if (key === 'crates' && p.barrel) {
    p.barrel = p.barrel === 'x' ? 'z' : 'x';
    return true;
  }
  if (key === 'grates') {
    // A standing grate's offset runs across its axis: along z for axis x, along x for axis z.
    // Turned, the boundary it stands on turns with it; a lying grate only turns its bars.
    const offset = p.offset ?? 0,
      standing = p.plane !== 'horizontal';
    if (standing && offset) p.offset = (p.axis === 'z') === turns > 0 ? offset : -offset;
    p.axis = p.axis === 'z' ? 'x' : 'z';
    return true;
  }
  return false;
}
