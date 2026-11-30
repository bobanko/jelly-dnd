import Levels from '../world/levels.js';
import { cells as LATTICE_CELLS, NODE_COUNT, RES, WIDTH } from '../world/soft-body.js';
import { shapeChunk } from './chunk-shapes.js';
import {
  JELLY_BONE_CENTER,
  JELLY_BONE_TILT,
  jellySkullBounds,
} from '../renderer/geometry/skull.js';
// Short-lived visual particles. They never become gameplay colliders.
// Live particles at most; the oldest are dropped first.
const MAX_PARTICLES = 160;
export const PORTAL_TRAVEL_TIME = 0.3;
export const JELLY_REMAINS_FADE = 0.7;
const JELLY_REMAINS_LIFE = 3.5,
  JELLY_REMAINS_LIMIT = 15;
const palettes = [
  [0.12, 0.9, 0.16],
  [0.025, 0.17, 1],
  [1, 0.065, 0.035],
  [0.65, 0.1, 1],
  [1, 0.65, 0.035],
];
const runeColors = [
    [0.45, 1, 0.08],
    [0.035, 0.17, 1],
    [1, 0.055, 0.025],
    [0.68, 0.12, 1],
    [1, 0.65, 0.025],
  ],
  RUNE_LIMIT = 32;
// A dying jelly breaks along its lattice cells into rounded chunks: some single cells, some
// two or four glued together. Chunks tumble, bounce off floors and walls, settle on a face
// and finally melt away. Visual only.
const CHUNK_LIMIT = 72,
  CHUNK_GRAVITY = 9,
  CHUNK_MELT = 0.4,
  CHUNK_SHAPES = [
    [2, 1, 1],
    [1, 2, 1],
    [1, 1, 2],
    [2, 2, 1],
    [2, 1, 2],
    [1, 2, 2],
  ],
  IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1];
// Rotation by `angle` about the unit vector `a`, applied on the left of row-major `m`.
function rotate(m, [x, y, z], angle) {
  const c = Math.cos(angle),
    s = Math.sin(angle),
    t = 1 - c,
    r = [
      t * x * x + c,
      t * x * y - s * z,
      t * x * z + s * y,
      t * x * y + s * z,
      t * y * y + c,
      t * y * z - s * x,
      t * x * z - s * y,
      t * y * z + s * x,
      t * z * z + c,
    ],
    out = new Array(9);
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++)
      out[i * 3 + j] = r[i * 3] * m[j] + r[i * 3 + 1] * m[3 + j] + r[i * 3 + 2] * m[6 + j];
  return out;
}
// Half size of a turned chunk along world axis k.
const chunkExtent = (c, k) =>
  Math.abs(c.rotation[k * 3]) * c.half[0] +
  Math.abs(c.rotation[k * 3 + 1]) * c.half[1] +
  Math.abs(c.rotation[k * 3 + 2]) * c.half[2];
const boneFloorOffset = (part) => 0.025 + 0.135 * Math.abs(Math.sin(part.roll));

function stepSkull(skull, dt, world, boxes, reducedMotion) {
  const { position, velocity, omega } = skull,
    previousY = position[1],
    previousBottom = previousY + skull.bounds.min[1],
    previousTop = previousY + skull.bounds.max[1],
    // A crushed jelly may start with its jaw already touching the floor.
    supportCeiling = skull.grounded === undefined ? previousY : previousBottom + 0.002,
    spin = Math.hypot(...omega);
  if (spin > 0.001) {
    skull.rotation = rotate(
      skull.rotation,
      omega.map((v) => v / spin),
      spin * dt,
    );
    skull.bounds = jellySkullBounds(skull.rotation);
  }
  const { min, max } = skull.bounds,
    airDrag = Math.exp(-dt * 0.22);
  velocity[1] -= CHUNK_GRAVITY * dt;
  for (let k = 0; k < 3; k++) position[k] += velocity[k] * dt;
  velocity[0] *= airDrag;
  velocity[2] *= airDrag;
  let floor = null;
  for (const b of boxes) {
    const left = b.x - (b.halfX ?? b.half) - max[0],
      right = b.x + (b.halfX ?? b.half) - min[0],
      back = b.z - (b.halfZ ?? b.half) - max[2],
      front = b.z + (b.halfZ ?? b.half) - min[2];
    if (position[0] <= left || position[0] >= right || position[2] <= back || position[2] >= front)
      continue;
    // Keep support until the whole skull clears an edge, including the last strip of a wall top.
    if (supportCeiling >= b.maxY) {
      floor = Math.max(floor ?? -Infinity, b.maxY);
      continue;
    }
    if (position[1] + max[1] <= b.minY || position[1] + min[1] >= b.maxY) continue;
    if (previousTop <= b.minY + 0.002) {
      position[1] = b.minY - max[1];
      velocity[1] = -Math.abs(velocity[1]) * 0.3;
      continue;
    }
    const dx = position[0] - left < right - position[0] ? left - position[0] : right - position[0],
      dz = position[2] - back < front - position[2] ? back - position[2] : front - position[2],
      axis = Math.abs(dx) < Math.abs(dz) ? 0 : 2,
      push = axis === 0 ? dx : dz;
    position[axis] += push;
    if (velocity[axis] * push < 0) velocity[axis] *= -0.42;
  }
  const terrain = world.heightAt(position[0], position[2], supportCeiling);
  if (terrain !== null && terrain <= supportCeiling + 0.001)
    floor = Math.max(floor ?? -Infinity, terrain);
  const supported =
    floor !== null &&
    (position[1] + min[1] <= floor || (skull.grounded && Math.abs(previousBottom - floor) < 0.002));
  skull.grounded = false;
  if (!supported) {
    for (let k = 0; k < 3; k++) omega[k] *= Math.exp(-0.32 * dt);
    return;
  }
  position[1] = floor - min[1];
  if (!reducedMotion && velocity[1] < -1) {
    velocity[1] *= -0.38;
    velocity[0] *= 0.9;
    velocity[2] *= 0.9;
    return;
  }
  if (velocity[1] > 0) return;
  skull.grounded = true;
  velocity[1] = 0;
  const rub = Math.exp(-2.65 * dt),
    grip = 1 - Math.exp(-15 * dt);
  velocity[0] *= rub;
  velocity[2] *= rub;
  // Rolling contact: forward travel turns the crown over the point touching the ground.
  const roll = [velocity[2] / -min[1], 0, -velocity[0] / -min[1]];
  for (let k = 0; k < 3; k++) omega[k] += (roll[k] - omega[k]) * grip;
  if (Math.hypot(velocity[0], velocity[2]) < 0.018 && Math.hypot(...omega) < 0.16) {
    velocity[0] = velocity[2] = 0;
    omega.fill(0);
  }
}

class System {
  constructor({ reducedMotion = false } = {}) {
    this.reducedMotion = reducedMotion;
    this.particles = [];
    this.rings = [];
    this.runes = [];
    this.bones = [];
    this.jellyRemains = [];
    this.chunks = [];
    this.lasers = [];
    this.laserTimers = new Map();
    this.beholderActive = [];
    this.beholderTimers = [];
    this.beholderFan = [];
    this.beholderAsleep = [];
    this.runeTimers = [];
    this.runeActive = [];
    this.standing = [];
    this.sparkleTimers = [];
    // Per-player materialisation: hidden for `delay`, then grows from a point (visual only).
    this.warps = [];
    this.seed = 1;
  }
  warp(player, delay = 0) {
    this.warps[player] = { age: 0, delay: this.reducedMotion ? 0 : delay };
  }
  warpScale(player) {
    const warp = this.warps[player];
    if (!warp) return 1;
    const t = (warp.age - warp.delay) / (this.reducedMotion ? 0.12 : 0.38);
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    // Ease out with a slight overshoot, like the gel snapping into shape.
    const u = t - 1;
    return 1 + 2.4 * u * u * u + 1.4 * u * u;
  }
  random() {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }
  clear() {
    this.seed = 1;
    this.warps = [];
    this.particles.length = 0;
    this.rings.length = 0;
    this.runes.length = 0;
    this.bones.length = 0;
    this.jellyRemains.length = 0;
    this.chunks.length = 0;
    this.lasers.length = 0;
    this.laserTimers.clear();
    this.beholderActive = [];
    this.beholderTimers = [];
    this.beholderFan = [];
    this.beholderAsleep = [];
    this.runeTimers = [];
    this.runeActive = [];
    this.standing = [];
    this.sparkleTimers = [];
  }
  laserImpact(beam, player, count = this.reducedMotion ? 1 : 3) {
    const direction = beam.from.map((v, k) => v - beam.to[k]),
      length = Math.hypot(...direction);
    if (length < 0.001) return;
    const normal = direction.map((v) => v / length),
      jelly = player && player.kind !== 'crate',
      slot = jelly ? (player.slot ?? beam.hit) : undefined,
      color = jelly ? palettes[slot] : [1, 0.72, 0.24];
    for (let i = 0; i < count; i++) {
      const scatter = normal.map(() => this.random() - 0.5),
        along = scatter.reduce((sum, v, k) => sum + v * normal[k], 0),
        speed = 0.7 + this.random() * 1.5;
      this.particles.push({
        kind: jelly ? 'jelly' : 'spark',
        position: beam.to.map((v, k) => v + normal[k] * 0.015),
        velocity: normal.map(
          (v, k) => v * speed + (scatter[k] - along * v) * 2.8 + (k === 1 ? 0.65 : 0),
        ),
        size: jelly ? 0.025 + this.random() * 0.035 : 0.008 + this.random() * 0.006,
        phase: this.random() * Math.PI * 2,
        color,
        slot,
        age: 0,
        life: this.reducedMotion ? 0.16 : (jelly ? 0.3 : 0.18) + this.random() * 0.16,
      });
    }
    this.particles = this.particles.slice(-MAX_PARTICLES);
  }
  beholderMarks(b, origin, index, kind, count) {
    for (let j = 0; j < count; j++) {
      // A golden-ratio fan: every mark leaves on another side of the eye than the last one,
      // across the screen (see `spread` in the renderer), so they never pile up in depth.
      const fan = ((this.beholderFan[index] ?? this.random()) + 0.618034) % 1,
        side = fan * 2 - 1;
      this.beholderFan[index] = fan;
      this.particles.push({
        kind,
        beholder: index,
        position: [b.x, origin[1] + 0.62 + j * 0.05, b.z],
        velocity: [0, this.reducedMotion ? 0.15 : 0.42 + this.random() * 0.12, 0],
        offset: side * 0.24,
        spread: this.reducedMotion ? 0 : side * 0.5,
        size: 0.17,
        color: kind === 'question' ? [1, 0.76, 0.28] : [1, 0.52, 0.12],
        age: 0,
        life: kind === 'question' ? 1.05 : 0.85,
      });
    }
  }
  beholderSnore(b, origin, index, world) {
    const fan = ((this.beholderFan[index] ?? this.random()) + 0.618034) % 1,
      source = world.triggerSources()[world.triggerIndex(b.sleep)];
    this.beholderFan[index] = fan;
    this.particles.push({
      kind: 'snore',
      beholder: index,
      group: source?.color,
      position: [b.x, origin[1] + 0.5, b.z],
      velocity: [0, this.reducedMotion ? 0.12 : 0.3, 0],
      // Zs drift off to one side, a little further each time, like a cartoon sleeper's.
      offset: 0.12 + fan * 0.08,
      spread: this.reducedMotion ? 0 : 0.22 + fan * 0.1,
      size: 0.1 + fan * 0.07,
      color: [0.82, 0.86, 1],
      age: 0,
      life: 1.9,
    });
  }
  stepBeholderAlerts(dt, world) {
    const beholders = world.beholders || [],
      beams = world.beholderBeams || [],
      interval = this.reducedMotion ? 0.55 : 0.18;
    this.particles = this.particles.filter(
      (p) => p.beholder === undefined || p.beholder < beholders.length,
    );
    beholders.forEach((b, i) => {
      const beam = beams.find((beam) => beam.beholder === i),
        detected = !!beam?.detected,
        wasActive = !!this.beholderActive[i],
        origin = beam?.from ?? world.beholderOrigin(b);
      if (beam?.asleep) {
        // Asleep: punctuation stops and a slow 'z' rises now and then, in the sleep group colour.
        if (!this.beholderAsleep[i]) {
          this.particles = this.particles.filter((p) => p.beholder !== i);
          this.beholderTimers[i] = 0;
        }
        this.beholderAsleep[i] = true;
        this.beholderActive[i] = false;
        let remaining = (this.beholderTimers[i] ?? 0) - dt;
        while (remaining <= 0) {
          this.beholderSnore(b, origin, i, world);
          remaining += this.reducedMotion ? 1.6 : 0.8;
        }
        this.beholderTimers[i] = remaining;
        return;
      }
      if (this.beholderAsleep[i]) {
        this.particles = this.particles.filter((p) => p.beholder !== i);
        this.beholderAsleep[i] = false;
      }
      if (detected !== wasActive) {
        // Switching attention removes the previous punctuation immediately.
        this.particles = this.particles.filter((p) => p.beholder !== i);
        this.beholderMarks(
          b,
          origin,
          i,
          detected ? 'alert' : 'question',
          this.reducedMotion ? 1 : 3,
        );
        this.beholderTimers[i] = interval;
      } else if (detected) {
        let remaining = (this.beholderTimers[i] ?? interval) - dt;
        while (remaining <= 0) {
          this.beholderMarks(b, origin, i, 'alert', 1);
          remaining += interval;
        }
        this.beholderTimers[i] = remaining;
      }
      this.beholderActive[i] = detected;
    });
    this.beholderActive.length =
      this.beholderTimers.length =
      this.beholderFan.length =
      this.beholderAsleep.length =
        beholders.length;
    this.particles = this.particles.slice(-MAX_PARTICLES);
  }
  stepLaserImpacts(dt, world, players) {
    const active = new Set(),
      interval = this.reducedMotion ? 0.2 : 0.06;
    for (const beam of world.droneBeams || []) {
      if (!beam.impact) continue;
      const player = (world.bodies || players)[beam.hit];
      // Lethal contacts already emit at the moment of death, before the body disappears.
      if (player?.state === 'dead') continue;
      active.add(beam.drone);
      let remaining = this.laserTimers.get(beam.drone) ?? 0;
      remaining -= dt;
      while (remaining < 0) {
        this.laserImpact(beam, player);
        remaining += interval;
      }
      this.laserTimers.set(beam.drone, remaining);
    }
    for (const drone of this.laserTimers.keys())
      if (!active.has(drone)) this.laserTimers.delete(drone);
  }
  // Splits the 3×3×3 cell grid into pieces: in random order, each free cell starts a piece,
  // often grown into a free 2×1×1 or 2×2×1 block.
  splitCells() {
    const free = new Array(RES ** 3).fill(true),
      at = (x, y, z) => x + RES * (y + RES * z),
      order = free.map((_, i) => i),
      pieces = [];
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    for (const start of order) {
      if (!free[start]) continue;
      const x = start % RES,
        y = Math.floor(start / RES) % RES,
        z = Math.floor(start / RES ** 2);
      let size = [1, 1, 1];
      if (this.random() < 0.55) {
        const offset = Math.floor(this.random() * CHUNK_SHAPES.length);
        for (let n = 0; n < CHUNK_SHAPES.length; n++) {
          const [sx, sy, sz] = CHUNK_SHAPES[(offset + n) % CHUNK_SHAPES.length];
          if (x + sx > RES || y + sy > RES || z + sz > RES) continue;
          let fits = true;
          for (let k = 0; k < sz; k++)
            for (let j = 0; j < sy; j++)
              for (let i = 0; i < sx; i++) fits &&= free[at(x + i, y + j, z + k)];
          if (fits) {
            size = [sx, sy, sz];
            break;
          }
        }
      }
      const ids = [];
      for (let k = 0; k < size[2]; k++)
        for (let j = 0; j < size[1]; j++)
          for (let i = 0; i < size[0]; i++) {
            free[at(x + i, y + j, z + k)] = false;
            ids.push(at(x + i, y + j, z + k));
          }
      pieces.push({ cell: [x, y, z], size, ids });
    }
    return pieces;
  }
  shatter(body, slot, owner) {
    const random = () => this.random(),
      nodes = body.positions,
      lattice = nodes.length === NODE_COUNT,
      shape = body.shapeName || 'cube',
      cube = shape === 'cube',
      r = body.r || IDENTITY,
      core =
        body.core || [0, 1, 2].map((k) => nodes.reduce((sum, q) => sum + q[k], 0) / nodes.length),
      // Other figures break along their own rest frame: world = node mean + r (rest - rest mean).
      rest = body.shapeDef?.rest,
      mean = [0, 1, 2].map((k) => nodes.reduce((sum, q) => sum + q[k], 0) / nodes.length),
      restMean = rest && [0, 1, 2].map((k) => rest.reduce((sum, q) => sum + q[k], 0) / rest.length),
      // A falling body keeps its fall; sideways drift is capped so chunks stay near.
      carry = (body.coreVelocity || [0, 0, 0]).map((v, k) =>
        k === 1 ? Math.min(v, 2) : Math.max(-1.5, Math.min(1.5, v)) * 0.6,
      ),
      cell = WIDTH / RES;
    for (const piece of this.splitCells()) {
      // The figure's own piece of these cells; the cube keeps its rounded boxes as jelly and
      // wears this piece only in another material (see effects.js).
      const part = shapeChunk(shape, piece.cell, piece.size);
      if (!part && !cube) continue;
      // Offset of the piece's centre in the jelly's own frame.
      const local = cube
        ? piece.cell.map((v, k) => (v + piece.size[k] / 2) * cell - WIDTH / 2)
        : part.centre.map((v, k) => v - restMean[k]);
      let center;
      if (cube && lattice) {
        // Follow the deformed lattice: the mean of the piece's cell nodes.
        const ids = new Set(piece.ids.flatMap((i) => LATTICE_CELLS[i]));
        center = [0, 0, 0];
        for (const id of ids) for (let k = 0; k < 3; k++) center[k] += nodes[id][k] / ids.size;
      } else {
        const origin = cube ? core : mean;
        center = [0, 1, 2].map(
          (k) =>
            origin[k] + r[k * 3] * local[0] + r[k * 3 + 1] * local[1] + r[k * 3 + 2] * local[2],
        );
      }
      let out = center.map((v, k) => v - core[k]);
      const distance = Math.hypot(...out);
      if (distance < 0.05) {
        const a = random() * Math.PI * 2;
        out = [Math.cos(a), 0, Math.sin(a)];
      } else out = out.map((v) => v / distance);
      const cells = piece.ids.length,
        speed = (0.55 + random() * 0.85) / Math.sqrt(cells),
        spin = (5 + random() * 8) / Math.sqrt(cells),
        axis = [random() - 0.5, random() - 0.5, random() - 0.5],
        axisLength = Math.hypot(...axis) || 1;
      this.chunks.push({
        kind: 'chunk',
        position: center,
        velocity: out.map((v, k) => carry[k] + v * speed + (k === 1 ? 1.8 + random() * 1.5 : 0)),
        rotation: r.slice(),
        omega: axis.map((v) => (v / axisLength) * spin),
        half: cube
          ? piece.size.map((v) => v * cell * (0.42 + random() * 0.05))
          : part.half.map((v) => v * 0.97),
        color: palettes[slot],
        slot,
        owner,
        shape,
        // The figure's piece about its own centre, which sits `offset` from the chunk's, and
        // where that centre lies in the body's rest frame (for the skin's texture).
        piece: part && {
          mesh: part.mesh,
          offset: cube ? part.centre.map((v, k) => v - local[k]) : [0, 0, 0],
          rest: part.centre,
        },
        squash: 0,
        squashAge: 0,
        age: 0,
        life: 4.5 + random() * 1.5,
      });
    }
    this.chunks = this.chunks.slice(-CHUNK_LIMIT);
  }
  // Living jellies, crates and barrels as boxes for chunks to bump into, with their speed,
  // measured from their last frame (a jump such as a respawn counts as standing still).
  chunkPushers(dt, players, world) {
    const pushers = [],
      seen = new Set();
    this.pusherCores ??= new Map();
    for (const p of world.bodies || players) {
      if (!p || p.state === 'dead') continue;
      const b = this.soft?.get(p);
      if (!b?.core || !b.r) continue;
      seen.add(p);
      const last = this.pusherCores.get(p),
        step = last ? b.core.map((v, k) => v - last[k]) : [0, 0, 0],
        jump = Math.hypot(...step);
      this.pusherCores.set(p, b.core.slice());
      pushers.push({
        core: b.core,
        r: b.r,
        half: (b.half ?? 0.315) + (b.rounding ?? 0.045),
        velocity: dt > 0 && jump < 0.5 ? step.map((v) => v / dt) : [0, 0, 0],
      });
    }
    for (const p of this.pusherCores.keys()) if (!seen.has(p)) this.pusherCores.delete(p);
    return pushers;
  }
  // One way only: a body shoves a chunk out of its box and carries it along; the chunk never
  // touches the body, so gameplay and undo stay unaffected.
  pushChunk(c, body) {
    const r = body.r,
      d = c.position.map((v, k) => v - body.core[k]),
      local = [0, 1, 2].map((a) => r[a] * d[0] + r[3 + a] * d[1] + r[6 + a] * d[2]),
      reach = (c.half[0] + c.half[1] + c.half[2]) / 3,
      limit = body.half + reach * 0.9;
    let axis = -1,
      depth = Infinity;
    for (let a = 0; a < 3; a++) {
      const gap = limit - Math.abs(local[a]);
      if (gap <= 0) return;
      if (gap < depth) {
        depth = gap;
        axis = a;
      }
    }
    const sign = Math.sign(local[axis]) || 1,
      normal = [r[axis] * sign, r[3 + axis] * sign, r[6 + axis] * sign];
    for (let k = 0; k < 3; k++) c.position[k] += normal[k] * depth;
    const relative = c.velocity.map((v, k) => v - body.velocity[k]),
      along = relative[0] * normal[0] + relative[1] * normal[1] + relative[2] * normal[2];
    if (along >= 0) return;
    // Bounce off the body's face, slide with it, and tumble from the knock.
    for (let k = 0; k < 3; k++) {
      const tangent = relative[k] - along * normal[k];
      c.velocity[k] = body.velocity[k] - along * 0.35 * normal[k] + tangent * 0.5;
    }
    const knock = -along;
    if (knock > 0.8) {
      if (Math.abs(normal[1]) < 0.7) c.velocity[1] += knock * 0.3;
      c.squash = Math.min(0.35, knock * 0.06);
      c.squashAge = 0;
      const spin = [
        normal[1] * relative[2] - normal[2] * relative[1],
        normal[2] * relative[0] - normal[0] * relative[2],
        normal[0] * relative[1] - normal[1] * relative[0],
      ];
      for (let k = 0; k < 3; k++) c.omega[k] += (spin[k] / Math.max(...c.half)) * 0.4;
    }
  }
  stepChunks(dt, world, players = []) {
    this.chunks = this.chunks.filter((c) => c.age < c.life);
    if (!this.chunks.length) {
      this.pusherCores?.clear();
      return;
    }
    const pushers = this.chunkPushers(dt, players, world);
    const walls = (world.collisionBoxes?.() || []).filter(
      (b) => b.kind === 'wall' || b.maxY > 0.15,
    );
    for (const c of this.chunks) {
      c.age += dt;
      c.squashAge += dt;
      const previousBottom = c.position[1] - chunkExtent(c, 1);
      c.velocity[1] -= CHUNK_GRAVITY * dt;
      for (let k = 0; k < 3; k++) c.position[k] += c.velocity[k] * dt;
      const spin = Math.hypot(...c.omega);
      if (spin > 1e-4)
        c.rotation = rotate(
          c.rotation,
          c.omega.map((v) => v / spin),
          spin * dt,
        );
      const extent = [0, 1, 2].map((k) => chunkExtent(c, k));
      for (const b of walls) {
        const lo = [
            b.x - (b.halfX ?? b.half) - extent[0],
            b.minY - extent[1],
            b.z - (b.halfZ ?? b.half) - extent[2],
          ],
          hi = [
            b.x + (b.halfX ?? b.half) + extent[0],
            b.maxY + extent[1],
            b.z + (b.halfZ ?? b.half) + extent[2],
          ];
        if (c.position.some((v, k) => v < lo[k] || v > hi[k])) continue;
        let axis = 0,
          side = lo[0],
          distance = Infinity;
        for (let k = 0; k < 3; k++)
          for (const edge of [lo[k], hi[k]])
            if (Math.abs(c.position[k] - edge) < distance) {
              distance = Math.abs(c.position[k] - edge);
              axis = k;
              side = edge;
            }
        c.position[axis] = side;
        if (axis === 1 && side === hi[1]) c.velocity[1] = Math.max(0, c.velocity[1]);
        else c.velocity[axis] *= -0.3;
        for (let k = 0; k < 3; k++) c.omega[k] *= 0.8;
      }
      for (const body of pushers) this.pushChunk(c, body);
      const floor = world.heightAt(c.position[0], c.position[2], previousBottom + 0.05);
      if (
        floor === null ||
        previousBottom < floor - 0.02 ||
        c.position[1] - extent[1] > floor + 0.002
      )
        continue;
      // On the floor: bounce a little, squash, roll from any slide, rub and settle on a face.
      c.position[1] = floor + extent[1];
      const impact = -c.velocity[1];
      if (impact > 0.9) {
        c.squash = Math.min(0.4, impact * 0.075);
        c.squashAge = 0;
        const reach = Math.max(...c.half);
        c.omega = [c.velocity[2] / reach, c.omega[1] * 0.5, -c.velocity[0] / reach].map(
          (v, k) => (v + c.omega[k]) * 0.5,
        );
      }
      c.velocity[1] = impact > 0.9 ? impact * 0.26 : 0;
      const rub = Math.exp(-dt * 7);
      c.velocity[0] *= rub;
      c.velocity[2] *= rub;
      for (let k = 0; k < 3; k++) c.omega[k] *= Math.exp(-dt * 6);
      // Turn the local axis nearest to vertical upright.
      let best = 0;
      for (let a = 1; a < 3; a++)
        if (Math.abs(c.rotation[3 + a]) > Math.abs(c.rotation[3 + best])) best = a;
      const sign = Math.sign(c.rotation[3 + best]) || 1,
        up = [c.rotation[best] * sign, c.rotation[3 + best] * sign, c.rotation[6 + best] * sign],
        // up × (0, 1, 0)
        tilt = [-up[2], 0, up[0]],
        sine = Math.hypot(...tilt);
      if (sine > 1e-4)
        c.rotation = rotate(
          c.rotation,
          tilt.map((v) => v / sine),
          Math.asin(Math.min(1, sine)) * Math.min(1, dt * 10),
        );
    }
  }
  dropJellyRemains(body, angle) {
    const core =
        body.core ??
        [0, 1, 2].map(
          (k) => body.positions.reduce((sum, p) => sum + p[k], 0) / body.positions.length,
        ),
      // The skull's living pose faces the camera about the vertical axis (see props.js).
      yaw = angle + Math.PI / 4,
      c = Math.cos(yaw),
      s = Math.sin(yaw),
      [, boneY, boneZ] = JELLY_BONE_CENTER;
    const rotation = [c, 0, s, 0, 1, 0, -s, 0, c],
      carry = body.coreVelocity ?? [0, 0, 0],
      carryScale = Math.min(0.85, 2.6 / (Math.hypot(carry[0], carry[2]) || 1)),
      sideKick = this.reducedMotion
        ? 0
        : (this.random() < 0.5 ? -1 : 1) * (0.95 + this.random() * 0.55),
      forwardKick = this.reducedMotion ? 0 : 0.65 + this.random() * 0.5,
      vx = sideKick * c + forwardKick * s,
      vz = -sideKick * s + forwardKick * c;
    this.jellyRemains.push({
      kind: 'jellyRemains',
      skull: true,
      position: [...core],
      rotation,
      bounds: jellySkullBounds(rotation),
      velocity: this.reducedMotion
        ? [0, 0, 0]
        : [
            carry[0] * carryScale + vx,
            Math.max(-4, Math.min(2, carry[1])) * 0.75 + 2.3 + this.random() * 0.55,
            carry[2] * carryScale + vz,
          ],
      omega: this.reducedMotion ? [0, 0, 0] : [vz * 4.6, (this.random() - 0.5) * 3.4, -vx * 4.6],
      age: 0,
      life: JELLY_REMAINS_LIFE,
    });
    for (const side of [-1, 1]) {
      const scatter = this.reducedMotion ? 0 : side * (0.7 + this.random() * 0.25),
        boneX = this.reducedMotion ? side * 0.1 : 0,
        boneDepth = this.reducedMotion ? boneZ + 0.07 : boneZ,
        forward = this.reducedMotion ? 0 : 0.16 + this.random() * 0.15;
      this.jellyRemains.push({
        kind: 'jellyRemains',
        skull: false,
        position: [
          core[0] + boneX * c + boneDepth * s,
          core[1] + boneY,
          core[2] - boneX * s + boneDepth * c,
        ],
        velocity: [
          scatter * c + forward * s,
          this.reducedMotion ? 0 : 0.85 + this.random() * 0.5,
          -scatter * s + forward * c,
        ],
        yaw,
        yawSpeed: this.reducedMotion ? 0 : (this.random() - 0.5) * 2.4,
        roll: side * JELLY_BONE_TILT,
        rollSpeed: this.reducedMotion ? 0 : side * (2 + this.random() * 3),
        age: 0,
        life: JELLY_REMAINS_LIFE,
      });
    }
    this.jellyRemains = this.jellyRemains.slice(-JELLY_REMAINS_LIMIT);
  }
  stepJellyRemains(dt, world) {
    if (dt <= 0 || !this.jellyRemains.length) return;
    const airDrag = Math.exp(-dt * 2),
      groundDrag = Math.exp(-dt * 15),
      boxes = world.collisionBoxes?.() ?? [],
      steps = Math.ceil(dt * 60);
    for (const part of this.jellyRemains) {
      part.age += dt;
      if (part.skull) {
        for (let i = 0; i < steps; i++)
          stepSkull(part, dt / steps, world, boxes, this.reducedMotion);
        continue;
      }
      const previousY = part.position[1],
        previousBottom = previousY - boneFloorOffset(part);
      part.yaw += part.yawSpeed * dt;
      part.yawSpeed *= airDrag;
      part.roll += part.rollSpeed * dt;
      part.velocity[1] -= 9 * dt;
      for (let k = 0; k < 3; k++) part.position[k] += part.velocity[k] * dt;
      const floor = world.heightAt(part.position[0], part.position[2], previousY),
        bottom = boneFloorOffset(part);
      if (
        floor === null ||
        previousY < floor - 0.01 ||
        part.position[1] > floor + bottom ||
        part.velocity[1] > 0
      )
        continue;
      const impact = -part.velocity[1],
        bounce = !this.reducedMotion && previousBottom > floor + 0.002 && impact > 0.75,
        drag = bounce ? 0.5 : groundDrag;
      part.velocity[1] = bounce ? impact * 0.22 : 0;
      part.velocity[0] *= drag;
      part.velocity[2] *= drag;
      part.yawSpeed *= drag;
      part.rollSpeed *= drag;
      if (!bounce && !this.reducedMotion)
        part.roll -= Math.sin(part.roll * 2) * Math.min(0.45, dt * 9);
      part.position[1] = floor + boneFloorOffset(part);
    }
    this.jellyRemains = this.jellyRemains.filter((part) => part.age < part.life);
  }
  skeletonBurst(event) {
    this.bones = this.bones.filter((p) => p.archer !== event.archer);
    const parts = [
      [0, 1.04, 0, 0.14],
      [0, 0.43, 0, 0.09],
      [-0.14, 0.04, 0.09, 0.07],
      [0.14, 0.04, 0.09, 0.07],
    ];
    for (const side of [-1, 1])
      for (const y of [0.22, 0.55, 0.65, 0.75, 0.83])
        parts.push([side * (y < 0.4 ? 0.11 : 0.13), y, 0, 0.055]);
    for (let i = 0; i < parts.length; i++) {
      const [x, y, z, size] = parts[i],
        dir = event.direction || { x: 0, z: 1 },
        home = [
          event.position[0] + dir.z * x + dir.x * z,
          event.position[1] + y,
          event.position[2] - dir.x * x + dir.z * z,
        ],
        a = this.random() * Math.PI * 2;
      this.bones.push({
        kind: 'bone',
        archer: event.archer,
        home,
        position: [...home],
        velocity: this.reducedMotion
          ? [0, 0, 0]
          : [
              Math.cos(a) * (0.25 + this.random() * 0.45),
              0.6 + this.random() * 1.3,
              Math.sin(a) * (0.25 + this.random() * 0.45),
            ],
        size,
        phase: this.random() * 6.28,
        color: [0.72, 0.67, 0.47],
        age: 0,
        life: 5,
        skull: i === 0,
      });
    }
    this.bones = this.bones.slice(-56);
  }
  // Magic on the mechanisms: energy blocks and spectral bridges shed their colour's runes,
  // bound lifts their group's while moving; a jelly passing a matching energy block sparkles,
  // and stepping onto a lift puffs dust off its deck. Visual only.
  stepMechanismMagic(dt, world, players = []) {
    if (this.reducedMotion) return;
    const sources = [];
    for (const b of world.blocks || [])
      if (
        b.color !== undefined &&
        !b.lava &&
        !world.blockColumns?.get(`${b.x},${b.z}`)?.includes(b.y + 1)
      )
        sources.push({ x: b.x, y: b.y, z: b.z, glyph: b.color });
    for (const b of world.bridges || [])
      if (b.color !== undefined && (b.progress ?? 1) > 0.9)
        sources.push({ x: b.x, y: b.y || 0, z: b.z, glyph: b.color });
    const groupSlot = { green: 0, blue: 1, red: 2, violet: 3, amber: 4 },
      triggers = [...(world.plates || []), ...(world.beholders || [])];
    for (const l of world.lifts || []) {
      const slot = l.plate
        ? groupSlot[triggers.find((p) => p.id === l.plate || p.color === l.plate)?.color]
        : undefined;
      if (slot !== undefined && Math.abs(l.target - l.height) > 0.01)
        sources.push({ x: l.x, y: l.height, z: l.z, glyph: slot, moving: true });
    }
    // About one rune a second per few sources, capped so goal runes always have room. Timed
    // by the world's feature clock, which only simulation ticks advance: in network play every
    // machine sheds the same runes on the same ticks (randomness comes from the tick seed).
    const rate = Math.min(3, 0.35 * sources.length),
      now = world.featureTime || 0,
      due = sources.length ? Math.floor(now * rate) - Math.floor(Math.max(0, now - dt) * rate) : 0;
    for (let n = 0; n < due; n++) {
      if (this.runes.length >= RUNE_LIMIT - 8) break;
      const s = sources[Math.floor(this.random() * sources.length)],
        a = this.random() * Math.PI * 2;
      this.runes.push({
        glyph: s.glyph,
        position: [
          s.x + (this.random() - 0.5) * 0.7,
          s.y + 0.08,
          s.z + (this.random() - 0.5) * 0.7,
        ],
        velocity: [
          Math.cos(a) * 0.04,
          (s.moving ? 0.5 : 0.32) + this.random() * 0.12,
          Math.sin(a) * 0.04,
        ],
        color: runeColors[s.glyph],
        size: 0.07 + this.random() * 0.025,
        phase: a,
        age: 0,
        life: 1.5 + this.random() * 0.5,
      });
    }
    this.standing ??= [];
    this.sparkleTimers ??= [];
    players.forEach((p, i) => {
      if (p.state && p.state !== 'alive') {
        this.standing[i] = null;
        return;
      }
      const slot = p.slot ?? i,
        x = Math.round(p.x),
        z = Math.round(p.z),
        y = p.y || 0;
      // Inside an energy block of its own colour: a trail of sparkles while it passes.
      const inside = (world.blocks || []).find(
        (b) =>
          b.color === slot &&
          Math.abs(p.x - b.x) < 0.55 &&
          Math.abs(p.z - b.z) < 0.55 &&
          y > b.y - 1.05 &&
          y < b.y - 0.1,
      );
      this.sparkleTimers[i] = (this.sparkleTimers[i] ?? 0) - dt;
      if (inside && this.sparkleTimers[i] <= 0) {
        this.sparkleTimers[i] = 0.07;
        const a = this.random() * Math.PI * 2;
        this.particles.push({
          kind: 'magic',
          position: [
            p.x + Math.cos(a) * 0.45,
            y + 0.15 + this.random() * 0.6,
            p.z + Math.sin(a) * 0.45,
          ],
          velocity: [Math.cos(a) * 0.25, 0.35 + this.random() * 0.3, Math.sin(a) * 0.25],
          size: 0.016 + this.random() * 0.014,
          phase: a,
          color: runeColors[slot],
          age: 0,
          life: 0.5 + this.random() * 0.3,
        });
      }
      const lift = (world.lifts || []).find(
          (l) => l.x === x && l.z === z && Math.abs(y - l.height) < 0.18,
        ),
        on = lift ? `${lift.x},${lift.z}` : null;
      if (on && on !== this.standing[i])
        // Stepping on a lift: warm dust puffs off the deck.
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2 + this.random() * 0.4;
          this.particles.push({
            kind: 'dust',
            position: [x + Math.cos(a) * 0.42, lift.height + 0.07, z + Math.sin(a) * 0.42],
            velocity: [Math.cos(a) * 0.5, 0.15, Math.sin(a) * 0.5],
            size: 0.05,
            phase: a,
            color: [0.55, 0.45, 0.32],
            age: 0,
            life: 0.7,
          });
        }
      this.standing[i] = on;
    });
    this.particles = this.particles.slice(-MAX_PARTICLES);
  }
  emitRune(goal, index, world) {
    if (this.runes.length >= RUNE_LIMIT) return;
    const a = this.random() * Math.PI * 2,
      edge = Math.floor(this.random() * 4),
      offset = (this.random() - 0.5) * 0.6;
    const x = edge < 2 ? (edge === 0 ? -0.4 : 0.4) : offset,
      z = edge >= 2 ? (edge === 2 ? -0.4 : 0.4) : offset;
    this.runes.push({
      glyph: index,
      position: [goal.x + x, (goal.y ?? world.heightAt(goal.x, goal.z) ?? 0) + 0.07, goal.z + z],
      velocity: [Math.cos(a) * 0.045, 0.72 + this.random() * 0.2, Math.sin(a) * 0.045],
      color: runeColors[index],
      size: 0.105 + this.random() * 0.035,
      phase: this.random() * Math.PI * 2,
      age: 0,
      life: 1.8 + this.random() * 0.4,
    });
  }
  burst(event, players, soft, angle = 0) {
    const random = () => this.random();
    if (soft) this.soft = soft;
    if (event.type === 'victory') {
      if (this.reducedMotion) return;
      players.forEach((player, index) => {
        const slot = player.slot ?? index,
          color = runeColors[slot],
          center = [player.x, (player.y || 0) + 0.06, player.z];
        this.rings.push({ center, color, age: 0, life: 0.9 });
        for (let i = 0; i < 14; i++) {
          const a = (i / 14) * Math.PI * 2,
            r = 0.28 + random() * 0.15;
          this.particles.push({
            kind: 'magic',
            position: [
              center[0] + Math.cos(a) * r,
              center[1] + 0.15 + random() * 0.5,
              center[2] + Math.sin(a) * r,
            ],
            velocity: [Math.cos(a) * 0.45, 0.45 + random() * 0.65, Math.sin(a) * 0.45],
            size: 0.018 + random() * 0.02,
            phase: a,
            color,
            age: 0,
            life: 0.7 + random() * 0.5,
          });
        }
        for (let i = 0; i < 3 && this.runes.length < RUNE_LIMIT; i++) {
          const a = (i / 3) * Math.PI * 2;
          this.runes.push({
            glyph: slot,
            position: [
              center[0] + Math.cos(a) * 0.5,
              center[1] + 0.18,
              center[2] + Math.sin(a) * 0.5,
            ],
            velocity: [Math.cos(a) * 0.08, 0.55, Math.sin(a) * 0.08],
            color,
            size: 0.12,
            phase: a,
            age: 0,
            life: 1.4,
          });
        }
      });
    } else if (event.type === 'death') {
      const player = players[event.player];
      if (!player || player.kind === 'crate') return;
      if (event.beam) {
        this.lasers.push({ ...event.beam, age: 0, life: 0.18 });
        this.lasers = this.lasers.slice(-8);
      }
      const body = soft.get(player),
        slot = player.slot ?? event.player,
        color = palettes[slot],
        count = this.reducedMotion ? 6 : 10;
      if (event.beam) this.laserImpact(event.beam, player, this.reducedMotion ? 2 : 10);
      if (!this.reducedMotion) this.shatter(body, slot, event.player);
      const life = this.reducedMotion ? Math.min(0.3, player.respawnTimer || 0.3) : 0.55;
      for (let i = 0; i < count; i++) {
        const q = body.positions[Math.floor(random() * body.positions.length)],
          a = random() * Math.PI * 2,
          speed = 0.6 + random() * 1.8;
        // With reduced motion a few tiny cubes stand in for the chunks; otherwise these are
        // splash droplets around them.
        const cube = this.reducedMotion && i % 3 !== 2;
        this.particles.push({
          kind: 'jelly',
          cube,
          position: [...q],
          velocity: [Math.cos(a) * speed, 1 + random() * 2.2, Math.sin(a) * speed],
          size: cube ? 0.07 + random() * 0.08 : 0.03 + random() * 0.03,
          phase: random() * 6.28,
          spin: (random() < 0.5 ? -1 : 1) * (5 + random() * 9),
          color,
          slot,
          owner: event.player,
          age: 0,
          life: life * (0.7 + random() * 0.3),
        });
      }
      this.dropJellyRemains(body, angle);
    } else if (event.type === 'archerDeath') {
      this.skeletonBurst(event);
    } else if (event.type === 'shieldBreak') {
      for (let i = 0; i < (this.reducedMotion ? 4 : 14); i++) {
        const a = random() * Math.PI * 2;
        this.particles.push({
          kind: 'wood',
          position: [...event.position],
          velocity: [Math.cos(a) * (1 + random()), 1 + random() * 2, Math.sin(a) * (1 + random())],
          size: 0.035 + random() * 0.025,
          phase: a,
          color: [0.38, 0.22, 0.085],
          age: 0,
          life: 0.7 + random() * 0.3,
        });
      }
    } else if (event.type === 'arrowBlock' || event.type === 'arrowImpact') {
      const color = event.type === 'arrowBlock' ? [1, 0.72, 0.26] : [0.48, 0.4, 0.29];
      for (let i = 0; i < (this.reducedMotion ? 2 : 7); i++) {
        const a = random() * Math.PI * 2;
        this.particles.push({
          kind: 'magic',
          position: [...event.position],
          velocity: [Math.cos(a) * 0.8, 0.3 + random() * 0.7, Math.sin(a) * 0.8],
          size: 0.012 + random() * 0.012,
          phase: a,
          color,
          age: 0,
          life: 0.18 + random() * 0.12,
        });
      }
    } else if (event.type === 'portal' || event.type === 'respawn' || event.type === 'summon') {
      const player = players[event.player],
        traveller = event.crate ? [1, 0.97, 0.9] : palettes[player?.slot ?? event.player];
      // A portal hop: the traveller collapses into sparks at the entrance, a glowing wisp
      // flies to the exit, and the traveller materialises there as the wisp arrives.
      const travel = event.type === 'portal' ? PORTAL_TRAVEL_TIME : 0;
      // During the level assembly the renderer grows the jelly itself; only add the sparkle.
      if (!event.crate && event.type !== 'summon') this.warp(event.player, travel);
      if (!this.reducedMotion && event.type === 'portal') {
        const [sx, sy, sz] = event.source,
          [dx, dy, dz] = event.destination;
        for (let i = 0; i < 14; i++) {
          const a = random() * Math.PI * 2,
            r = 0.3 + random() * 0.25,
            life = 0.16 + random() * 0.1;
          this.particles.push({
            kind: 'magic',
            position: [
              sx + Math.cos(a) * r,
              sy + 0.42 + (random() - 0.5) * 0.5,
              sz + Math.sin(a) * r,
            ],
            velocity: [(-Math.cos(a) * r) / life, 0, (-Math.sin(a) * r) / life],
            size: 0.03 + random() * 0.03,
            phase: a,
            color: traveller,
            age: 0,
            life,
          });
        }
        // Three glowing strands spiral around an arc from entrance to exit; later sparks lag
        // behind the leaders, so the wisp reads as a swirling comet with a tail.
        for (let i = 0; i < 26; i++) {
          const lag = (i % 9) * 0.018;
          this.particles.push({
            kind: 'wisp',
            from: [sx, sy + 0.42, sz],
            to: [dx, dy + 0.42, dz],
            travel,
            lag,
            position: [sx, sy + 0.42, sz],
            velocity: [0, 0, 0],
            size: (0.09 - lag * 0.3) * (0.8 + random() * 0.4),
            phase: Math.floor(i / 9) * 2.09 + random() * 0.3,
            color: i % 3 ? Levels.portalColor(event.color).glow : traveller,
            age: 0,
            life: travel + lag,
          });
        }
      }
      if (event.type === 'respawn' || event.type === 'summon') {
        // Summoned back: a ring and rising sparks at the spawn as the jelly grows in.
        const center = [player.x, (player.y || 0) + 0.04, player.z];
        this.rings.push({
          center,
          color: traveller,
          age: 0,
          life: this.reducedMotion ? 0.25 : 0.6,
        });
        for (let i = 0; i < (this.reducedMotion ? 0 : 16); i++) {
          const a = random() * Math.PI * 2,
            r = 0.2 + random() * 0.25;
          this.particles.push({
            kind: 'magic',
            position: [
              center[0] + Math.cos(a) * r,
              center[1] + random() * 0.3,
              center[2] + Math.sin(a) * r,
            ],
            velocity: [-Math.cos(a) * 0.4, 0.8 + random() * 1.4, -Math.sin(a) * 0.4],
            size: 0.02 + random() * 0.03,
            phase: a,
            color: traveller,
            age: 0,
            life: 0.45 + random() * 0.25,
          });
        }
      }
    }
    if (event.type === 'scuff') {
      // A crate or barrel moving over the floor kicks a little dust out from under the sides
      // of its base, trailing behind it.
      const [x, y, z] = event.center,
        [dx, dz] = event.direction,
        strength = Math.max(0.2, Math.min(1, event.strength));
      for (const side of this.reducedMotion ? [] : [-1, 1]) {
        if (random() > 0.35 + strength * 0.5) continue;
        const along = (random() - 0.6) * event.half,
          out = event.half * (0.9 + random() * 0.15),
          // Perpendicular to the motion, on this side.
          sx = -dz * side,
          sz = dx * side;
        this.particles.push({
          kind: 'dust',
          position: [x + sx * out + dx * along, y + 0.03, z + sz * out + dz * along],
          velocity: [
            sx * (0.3 + random() * 0.4) - dx * 0.25,
            0.12 + random() * 0.25,
            sz * (0.3 + random() * 0.4) - dz * 0.25,
          ],
          size: (0.08 + random() * 0.07) * (0.7 + strength * 0.5),
          phase: random() * Math.PI * 2,
          color: [0.3, 0.27, 0.23].map((v) => v * (0.85 + random() * 0.3)),
          age: 0,
          life: 0.6 + random() * 0.5,
        });
      }
    }
    if (event.type === 'sweat') {
      // A jelly straining against a load: a cartoon drop of sweat beads at the top of a side
      // face the camera can see, then runs down it, speeding up, and fades at the bottom.
      // It rides on the jelly (see stepSweat), turning with its faces.
      const player = players[event.player],
        body = soft?.get(player);
      if (this.reducedMotion || !body) return;
      // Any of the six faces may be a side now (the jelly may have rolled): those standing
      // upright that the camera can see. Each drop keeps, in rest space, its face's normal and
      // the face's own up (world up laid onto the face) and across, so it always runs down.
      const r = body.r,
        [cx, cz] = event.toCamera,
        toWorld = (v) =>
          [0, 1, 2].map((i) => r[i * 3] * v[0] + r[i * 3 + 1] * v[1] + r[i * 3 + 2] * v[2]),
        // World up in rest space.
        worldUp = [r[3], r[4], r[5]],
        faces = [
          [1, 0, 0],
          [-1, 0, 0],
          [0, 1, 0],
          [0, -1, 0],
          [0, 0, 1],
          [0, 0, -1],
        ].filter((n) => {
          const w = toWorld(n);
          return Math.abs(w[1]) < 0.5 && w[0] * cx + w[2] * cz > 0.15;
        });
      if (!faces.length) return;
      const face = faces[Math.floor(random() * faces.length)],
        along = worldUp.reduce((sum, v, i) => sum + v * face[i], 0),
        upRaw = worldUp.map((v, i) => v - face[i] * along),
        upLength = Math.hypot(...upRaw) || 1,
        up = upRaw.map((v) => v / upLength),
        across = [
          face[1] * up[2] - face[2] * up[1],
          face[2] * up[0] - face[0] * up[2],
          face[0] * up[1] - face[1] * up[0],
        ];
      this.soft = soft;
      this.particles.push({
        kind: 'sweat',
        player: event.player,
        face,
        up,
        acrossAxis: across,
        across: (random() - 0.5) * 0.44,
        down: 0.2 + random() * 0.06,
        speed: 0.02 + random() * 0.03,
        position: [...body.core],
        size: 0.07 + random() * 0.02,
        phase: 0,
        color: [0.35, 0.68, 1],
        age: 0,
        life: 1.6,
      });
    }
    if (event.type === 'dust') {
      // A body thuds down after a drop: puffs of stone dust roll out from under its edges,
      // rise a little, slow down and settle. `strength` (0..1) grows with the height fallen.
      const [x, y, z] = event.center,
        half = event.half,
        strength = Math.max(0.3, Math.min(1, event.strength));
      for (let i = 0; i < (this.reducedMotion ? 0 : Math.round(16 + strength * 20)); i++) {
        const a = random() * Math.PI * 2,
          // A point on the square footprint's outline, pushed outwards from its centre.
          edge = Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))),
          ox = (Math.cos(a) / edge) * half,
          oz = (Math.sin(a) / edge) * half,
          speed = (0.7 + random() * 0.9) * (0.6 + strength * 0.6);
        this.particles.push({
          kind: 'dust',
          position: [x + ox, y + 0.04 + random() * 0.06, z + oz],
          velocity: [Math.cos(a) * speed, 0.25 + random() * 0.45 * strength, Math.sin(a) * speed],
          size: (0.1 + random() * 0.1) * (0.7 + strength * 0.5),
          phase: a,
          color: [0.3, 0.27, 0.23].map((v) => v * (0.85 + random() * 0.3)),
          age: 0,
          life: 0.7 + random() * 0.6,
        });
      }
    }
    if (event.type === 'torchOut' || event.type === 'torchLit') {
      // A snuffed torch: a puff of smoke and a few dying embers. Relit: a little spray of sparks.
      const out = event.type === 'torchOut',
        [x, y, z] = event.position;
      for (let i = 0; i < (this.reducedMotion ? 0 : out ? 10 : 0); i++) {
        const a = random() * Math.PI * 2;
        this.particles.push({
          kind: 'smoke',
          position: [x + Math.cos(a) * 0.05, y + random() * 0.1, z + Math.sin(a) * 0.05],
          velocity: [Math.cos(a) * 0.25, 0.5 + random() * 0.5, Math.sin(a) * 0.25],
          size: 0.05 + random() * 0.05,
          phase: a,
          color: [0.3, 0.28, 0.26],
          age: 0,
          life: 0.9 + random() * 0.6,
        });
      }
      for (let i = 0; i < (this.reducedMotion ? 0 : out ? 6 : 9); i++) {
        const a = random() * Math.PI * 2,
          speed = out ? 0.6 + random() * 0.8 : 0.8 + random() * 1.2;
        this.particles.push({
          kind: 'spark',
          position: [x, y, z],
          velocity: [
            Math.cos(a) * speed * 0.5,
            (out ? 0.6 : 1.4) + random(),
            Math.sin(a) * speed * 0.5,
          ],
          size: 0.012 + random() * 0.01,
          phase: a,
          color: [1, 0.45, 0.08],
          age: 0,
          life: 0.3 + random() * 0.3,
        });
      }
    }
    if (event.type === 'crateTeleport') {
      // A mage's teleport: a white flash swallowing the crate and sparks bursting off its
      // sides in every direction.
      const white = [1, 0.97, 0.9],
        [x, y, z] = event.center;
      for (const [size, life] of [
        [0.66, 0.16],
        [0.5, 0.26],
      ])
        this.particles.push({
          kind: 'magic',
          position: [x, y, z],
          velocity: [0, 0, 0],
          size,
          phase: 0,
          color: white,
          age: 0,
          life,
        });
      for (let i = 0; i < (this.reducedMotion ? 0 : 24); i++) {
        const a = random() * Math.PI * 2,
          up = random() * 2 - 1,
          side = Math.sqrt(1 - up * up),
          direction = [Math.cos(a) * side, up, Math.sin(a) * side],
          speed = 1.4 + random() * 2;
        this.particles.push({
          kind: 'magic',
          position: direction.map((d, k) => event.center[k] + d * 0.5),
          velocity: direction.map((d) => d * speed),
          size: 0.025 + random() * 0.035,
          phase: a,
          color: white,
          age: 0,
          life: 0.3 + random() * 0.3,
        });
      }
    }
    if (event.type === 'portal') {
      const color = Levels.portalColor(event.color).glow;
      for (const center of [event.source, event.destination]) {
        this.rings.push({
          center: [...center],
          color,
          age: 0,
          life: this.reducedMotion ? 0.25 : 0.65,
        });
        for (let i = 0; i < (this.reducedMotion ? 0 : 14); i++) {
          const a = random() * Math.PI * 2,
            r = 0.12 + random() * 0.3;
          this.particles.push({
            kind: 'magic',
            position: [
              center[0] + Math.cos(a) * r,
              center[1] + 0.06 + random() * 0.5,
              center[2] + Math.sin(a) * r,
            ],
            velocity: [Math.cos(a) * 0.35, 0.5 + random() * 1.6, Math.sin(a) * 0.35],
            size: 0.018 + random() * 0.026,
            phase: a,
            color,
            age: 0,
            life: 0.4 + random() * 0.22,
          });
        }
      }
    }
    this.particles = this.particles.slice(-MAX_PARTICLES);
    this.rings = this.rings.slice(-8);
  }
  // A sweat drop sits on a jelly face (local normal `face`, `across` it and `down` from its
  // centre) and runs down it under a gentle pull; its world pose follows the jelly's lattice.
  stepSweat(p, dt, players) {
    const player = players[p.player],
      body = player && player.state !== 'dead' ? this.soft?.get(player) : null;
    if (!body) {
      p.age = p.life;
      return;
    }
    p.speed += 0.55 * dt;
    p.down -= p.speed * dt;
    // Off the bottom edge: fade out quickly.
    if (p.down < -0.3) p.age = Math.max(p.age, p.life * 0.82);
    const r = body.r,
      local = [0, 1, 2].map(
        (k) => p.face[k] * 0.39 + p.acrossAxis[k] * p.across + p.up[k] * p.down,
      ),
      world = (v) =>
        [0, 1, 2].map((i) => r[i * 3] * v[0] + r[i * 3 + 1] * v[1] + r[i * 3 + 2] * v[2]);
    const offset = world(local);
    p.position = body.core.map((v, i) => v + offset[i]);
    // Across the face, up the face and out of it, for the drop's teardrop shape.
    p.basis = [world(p.acrossAxis), world(p.up), world(p.face)];
  }
  step(dt, world, goals = [], players = []) {
    // Cap long background-tab gaps for stable presentation.
    dt = Math.min(Math.max(0, dt), 0.1);
    for (const warp of this.warps) if (warp) warp.age += dt;
    for (const ray of this.lasers) ray.age += dt;
    this.lasers = this.lasers.filter((ray) => ray.age < ray.life);
    for (const p of this.particles) {
      p.age += dt;
      const previousY = p.position[1];
      if (p.kind === 'wisp') {
        const s = Math.max(0, Math.min(1, (p.age - p.lag) / p.travel)),
          dx = p.to[0] - p.from[0],
          dz = p.to[2] - p.from[2],
          length = Math.hypot(dx, dz) || 1,
          side = [-dz / length, 0, dx / length],
          radius = 0.24 * Math.sin(Math.PI * s),
          a = p.phase + s * 14,
          lift = 0.7 * Math.sin(Math.PI * s);
        for (let k = 0; k < 3; k++)
          p.position[k] =
            p.from[k] +
            (p.to[k] - p.from[k]) * s +
            side[k] * Math.cos(a) * radius +
            (k === 1 ? lift + Math.sin(a) * radius : 0);
        continue;
      }
      if (p.kind === 'sweat') {
        this.stepSweat(p, dt, players);
        continue;
      }
      if (p.kind === 'jelly' || p.kind === 'wood') p.velocity[1] -= 7 * dt;
      else if (p.kind === 'spark') p.velocity[1] -= 5 * dt;
      else if (p.kind === 'smoke')
        for (let k = 0; k < 3; k++) p.velocity[k] *= 1 - Math.min(1, dt * 1.6);
      // Dust rolls out fast, then hangs in the air and slowly settles.
      else if (p.kind === 'dust') {
        for (let k = 0; k < 3; k++) p.velocity[k] *= 1 - Math.min(1, dt * 3.2);
        p.velocity[1] -= 0.25 * dt;
      }
      for (let k = 0; k < 3; k++) p.position[k] += p.velocity[k] * dt;
      if (p.kind === 'jelly' || p.kind === 'wood') {
        const floor = world.heightAt(p.position[0], p.position[2], previousY);
        if (
          floor !== null &&
          previousY >= floor - 0.01 &&
          p.position[1] < floor + p.size * 0.45 &&
          p.velocity[1] < 0
        ) {
          p.position[1] = floor + p.size * 0.45;
          p.velocity[1] *= -0.22;
          p.velocity[0] *= 0.65;
          p.velocity[2] *= 0.65;
        }
      }
    }
    this.particles = this.particles.filter((p) => p.age < p.life);
    this.stepChunks(dt, world, players);
    this.stepJellyRemains(dt, world);
    this.stepLaserImpacts(dt, world, players);
    this.stepBeholderAlerts(dt, world);
    this.stepMechanismMagic(dt, world, players);
    for (const ring of this.rings) ring.age += dt;
    this.rings = this.rings.filter((r) => r.age < r.life);
    // These fragments follow the gameplay resurrection clock, including after undo.
    (world.archers || []).forEach((a, i) => {
      if (a.state === 'dead' && !this.bones.some((p) => p.archer === i))
        this.skeletonBurst({
          archer: i,
          position: [a.x, a.y ?? world.heightAt(a.x, a.z) ?? 0, a.z],
          direction: { x: a.dx || 0, z: a.dz ?? 1 },
        });
    });
    this.bones = this.bones.filter((p) => world.archers?.[p.archer]?.state === 'dead');
    const boneWalls = this.bones.length
      ? (world.collisionBoxes?.() || []).filter((b) => b.kind === 'wall' || b.maxY > 0.15)
      : [];
    for (const p of this.bones) {
      const timer = world.archers[p.archer].respawnTimer;
      p.age = 5 - timer;
      if (timer < 0.7 && !this.reducedMotion) {
        p.gatherFrom ??= [...p.position];
        const t = 1 - timer / 0.7,
          s = t * t * (3 - 2 * t);
        p.position = p.gatherFrom.map((v, k) => v + (p.home[k] - v) * s);
        continue;
      }
      const previous = p.position[1];
      p.velocity[1] -= 7 * dt;
      for (let k = 0; k < 3; k++) p.position[k] += p.velocity[k] * dt;
      for (const b of boneWalls) {
        const lo = [
            b.x - (b.halfX ?? b.half) - p.size * 0.5,
            b.minY - p.size * 0.5,
            b.z - (b.halfZ ?? b.half) - p.size * 0.5,
          ],
          hi = [
            b.x + (b.halfX ?? b.half) + p.size * 0.5,
            b.maxY + p.size * 0.5,
            b.z + (b.halfZ ?? b.half) + p.size * 0.5,
          ];
        if (p.position.some((v, k) => v < lo[k] || v > hi[k])) continue;
        let axis = 0,
          side = lo[0],
          distance = Infinity;
        for (let k = 0; k < 3; k++)
          for (const edge of [lo[k], hi[k]])
            if (Math.abs(p.position[k] - edge) < distance) {
              distance = Math.abs(p.position[k] - edge);
              axis = k;
              side = edge;
            }
        p.position[axis] = side;
        p.velocity[axis] *= -0.2;
      }
      const floor = world.heightAt(p.position[0], p.position[2], previous);
      if (floor !== null && previous >= floor && p.position[1] < floor + p.size * 0.5) {
        p.position[1] = floor + p.size * 0.5;
        p.velocity[1] *= -0.12;
        p.velocity[0] *= 0.65;
        p.velocity[2] *= 0.65;
      }
    }
    for (const rune of this.runes) {
      rune.age += dt;
      for (let k = 0; k < 3; k++) rune.position[k] += rune.velocity[k] * dt;
    }
    this.runes = this.runes.filter((r) => r.age < r.life);
    if (!this.reducedMotion)
      goals.slice(0, 5).forEach((goal, i) => {
        const slot = goal?.slot ?? i,
          charge = world.goalCharge(
            goal,
            players.find((p, j) => (p.slot ?? j) === slot),
          );
        if (charge <= 0.1) {
          this.runeActive[i] = false;
          this.runeTimers[i] = 0;
          return;
        }
        if (!this.runeActive[i]) {
          this.runeActive[i] = true;
          this.runeTimers[i] = 0;
          this.emitRune(goal, slot, world);
        }
        this.runeTimers[i] += dt * charge;
        while (this.runeTimers[i] >= 0.25) {
          this.runeTimers[i] -= 0.25;
          this.emitRune(goal, slot, world);
        }
      });
  }
}
export { System, CHUNK_MELT };
