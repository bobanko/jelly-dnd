import { groupBeamColor } from '../world/beholders.js';
import Levels from '../world/levels.js';
import { box, lowSphere, sphere, rod } from './mesh.js';
import {
  barrelGeometry,
  crateGeometry,
  ironCrateGeometry,
  largeCrateGeometry,
} from './geometry/wood.js';
import { bodyLift, slideOrientation } from '../world/soft-body.js';
import {
  assemblyCrateArrival,
  assemblyDropOffset,
  assemblyFloatOffset,
  assemblyRock,
  assemblyRise,
  jellyScale,
  landingLayout,
} from './assembly.js';
import { shieldGeometry, arrowGeometry, swordGeometry } from './geometry/equipment.js';
import {
  beamColors,
  BUBBLES,
  BUBBLE_SPACING,
  droneGeometry,
  beholderGeometry,
  archerGeometry,
  bowGeometry,
} from './geometry/mobs.js';
import {
  spikeTint,
  spikeSocket,
  spike,
  portalRing,
  pressureSocket,
  pressureButton,
  BUTTON_REST,
  BUTTON_TRAVEL,
  pressureSurface,
  conveyorTile,
} from './geometry/mechanisms.js';
import { goalRune } from './geometry/runes.js';
import {
  runeTile,
  sigilBase,
  sigil,
  sigilNode,
  sigilFace,
  runeThread,
  sigilStem,
  SIGIL_FACE_MAX,
  SIGIL_RING_CENTER,
  SIGIL_LEAN,
} from './geometry/rune-tiles.js';
import { runeLabel } from '../world/runes.js';
import {
  jellySkullGeometry,
  jellyBoneGeometry,
  JELLY_BONE_CENTER,
  JELLY_BONE_TILT,
  JELLY_IVORY as bone,
} from './geometry/skull.js';

// One prop transform: [x, y, z, scale, row0, swing, row1, rock, row2, string pull], where
// rowN is a row of the rotation matrix. Read by propVS as instance attributes 4–8.
export const PROP_FLOATS = 20;
// A crate or barrel materialising: total time, and how much of it is the white fade-in.
export const APPEAR_TIME = 0.9;
const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1];
// Interchangeable looks of a model, for trying them side by side from the developer panel:
// model → style → geometry builder. The first style is the default.
export const MODEL_STYLES = {
  largeCrate: { iron: ironCrateGeometry, classic: largeCrateGeometry },
};
export const modelStyle = (styles, model) =>
  styles?.[model] in MODEL_STYLES[model] ? styles[model] : Object.keys(MODEL_STYLES[model])[0];

export const propsMethods = {
  buildProps(level, players) {
    // Beam palette index of the trigger group a reference (button id or group colour) names.
    const triggers = level.world.triggerSources(),
      groupColor = (ref) =>
        groupBeamColor[
          triggers.find((p) => p.id === ref || p.color === ref || p.ids?.includes(ref))?.color
        ];
    const pieces = [],
      crystals = [];
    const append = (kind, index, mesh, extra = {}) =>
      pieces.push({ kind, index, data: new Float32Array(mesh), ...extra });
    for (let i = 0; i < players.length; i++) {
      const mesh = [];
      jellySkullGeometry(mesh);
      for (const sign of [-1, 1])
        jellyBoneGeometry(mesh, JELLY_BONE_CENTER, sign * JELLY_BONE_TILT);
      append('jelly', i, mesh);
      const tint = [
        [0.62, 0.95, 0.5],
        [0.55, 0.75, 1],
        [1, 0.6, 0.48],
        [0.85, 0.6, 1],
        [1, 0.88, 0.5],
      ][players[i].slot ?? i];
      for (let j = 0; j < BUBBLES; j++) {
        const mesh = [],
          phase = j * 2.4 + i,
          size = 0.011 + ((j * 7 + i * 3) % 5) * 0.0045,
          position = [
            Math.sin(phase) * (0.17 + (j % 3) * 0.035),
            -0.26 + j * BUBBLE_SPACING,
            Math.cos(phase) * (0.16 + ((j + 1) % 3) * 0.035),
          ];
        sphere(mesh, position, [size, size, size], tint, 26, null, lowSphere);
        append('bubble', i, mesh, { bubble: j });
      }
    }
    for (let i = 0; i < (level.crates || []).length; i++)
      append(
        'crate',
        i,
        level.crates[i].barrel
          ? barrelGeometry()
          : level.crates[i].large
            ? MODEL_STYLES.largeCrate[modelStyle(this.modelStyles, 'largeCrate')]()
            : crateGeometry(),
      );
    for (let i = 0; i < (level.world.drones || []).length; i++) {
      const geometry = droneGeometry(beamColors[level.world.drones[i].color]);
      append('drone', i, geometry.mesh);
      crystals.push(geometry.crystal);
    }
    const beholders = new Map();
    for (let i = 0; i < (level.world.beholders || []).length; i++) {
      const b = level.world.beholders[i],
        color = groupBeamColor[b.color] ?? 2,
        sleep = (b.sleep && groupColor(b.sleep)) ?? color,
        key = color + ':' + sleep;
      if (!beholders.has(key))
        beholders.set(key, beholderGeometry(beamColors[color], beamColors[sleep]));
      append('beholder', i, beholders.get(key));
    }
    const shield = shieldGeometry(),
      heldShield = shield.slice();
    rod(heldShield, [0, -0.02, -0.25], [-0.045, -0.07, -0.11], 0.043, bone);
    rod(heldShield, [-0.045, -0.07, -0.11], [0, -0.04, -0.012], 0.035, bone);
    sphere(heldShield, [0, -0.04, -0.012], [0.044, 0.037, 0.035], bone);
    for (let i = 0; i < players.length; i++) append('shield', i, heldShield);
    for (let i = 0; i < players.length; i++)
      for (let damage = 1; damage <= 2; damage++) {
        const mesh = [],
          points =
            damage === 1
              ? [
                  [-0.13, 0.24, 0.057],
                  [-0.05, 0.12, 0.057],
                  [-0.1, 0.035, 0.057],
                ]
              : [
                  [0.1, -0.27, 0.057],
                  [0.04, -0.18, 0.057],
                  [0.13, -0.08, 0.057],
                ];
        for (let k = 1; k < points.length; k++)
          for (const depth of [0.057, -0.004])
            rod(
              mesh,
              [points[k - 1][0], points[k - 1][1], depth],
              [points[k][0], points[k][1], depth],
              0.009,
              [0.025, 0.015, 0.008],
              13,
            );
        append('shieldCrack', i, mesh, { damage });
      }
    const sword = swordGeometry(),
      heldSword = sword.slice();
    rod(heldSword, [0, -0.08, -0.25], [-0.03, -0.22, -0.11], 0.043, bone);
    rod(heldSword, [-0.03, -0.22, -0.11], [0, -0.22, -0.02], 0.035, bone);
    sphere(heldSword, [0, -0.22, -0.025], [0.043, 0.036, 0.035], bone);
    for (let i = 0; i < players.length; i++) append('sword', i, heldSword);
    for (let i = 0; i < level.world.pickups.length; i++)
      append('pickup', i, level.world.pickups[i].kind === 'sword' ? sword : shield);
    const arrow = arrowGeometry();
    for (let i = 0; i < 12; i++) append('arrow', i, arrow);
    for (let i = 0; i < level.world.archers.length; i++) {
      append('archer', i, archerGeometry());
      append('archerBow', i, bowGeometry());
      const string = [];
      rod(string, [-0.09, 0.19, 0.21], [-0.09, 0.57, 0.21], 0.008, [0.72, 0.62, 0.42], 1);
      rod(string, [-0.09, 0.57, 0.21], [-0.09, 0.95, 0.21], 0.008, [0.72, 0.62, 0.42], 1);
      append('archerString', i, string);
      append('nockedArrow', i, arrow);
    }
    for (let i = 0; i < level.plates.length; i++) {
      const mesh = [];
      pressureButton(mesh, [0, 0, 0], level.plates[i].color, i);
      append('pressureButton', i, mesh);
    }
    // Number runes and their sigils: one piece per tile, lit each frame by its group's state.
    // The sigil floats over its cell: its ring, the die faces on its runes (one piece per
    // rune and face, the matching one shown) and a thread from each rune.
    (level.world.runeGroups || []).forEach((group, i) => {
      const lone = group.runes.length === 1 && !group.sigil && group.value !== null;
      group.runes.forEach((rune, k) => {
        const mesh = [];
        runeTile(
          mesh,
          [0, 0, 0],
          group.color,
          lone ? runeLabel(group.op, group.value, true) : null,
        );
        append('rune', i, mesh, { rune: k });
      });
      if (!group.sigil) return;
      const s = group.sigil,
        floor = (p) => p.y ?? level.world.heightAt(p.x, p.z) ?? 0,
        base = [];
      sigilBase(base, [0, 0, 0], group.color);
      append('sigilBase', i, base);
      const ring = [],
        node = [];
      sigil(ring, group.color, runeLabel(group.op, group.value ?? 0, true));
      append('sigil', i, ring);
      sigilNode(node, group.color);
      append('sigilNode', i, node);
      group.runes.forEach((rune, k) => {
        for (let face = 0; face <= SIGIL_FACE_MAX; face++) {
          const mesh = [];
          sigilFace(mesh, k, group.runes.length, face);
          append('sigilFace', i, mesh, { rune: k, face });
        }
        // Along the floor when the stone runs flat and clear from the rune to the sigil.
        const thread = [],
          height = floor(s),
          steps = Math.ceil(Math.hypot(rune.x - s.x, rune.z - s.z) * 4),
          flat =
            floor(rune) === height &&
            Array.from({ length: steps + 1 }, (_, n) => n / steps).every(
              (t) =>
                level.world.heightAt(rune.x + (s.x - rune.x) * t, rune.z + (s.z - rune.z) * t) ===
                height,
            );
        runeThread(thread, group.color, [rune.x - s.x, floor(rune) - height, rune.z - s.z], flat);
        append('runeThread', i, thread, { rune: k, floor: flat });
      });
      // The stem carries the energy from the sigil's mark on the floor up to the node.
      const stem = [];
      sigilStem(stem, group.color);
      append('runeThread', i, stem, { rune: -1 });
    });
    for (let i = 0; i < level.world.lifts.length; i++) {
      // A metal-bound slab of the same masonry as the blocks: a bronze band round its top,
      // a bronze plate with up/down chevrons and corner studs. A lift bound to a trigger
      // group lights its studs and chevrons in that group's colour.
      const mesh = [],
        plate = level.world.lifts[i].plate,
        group = plate ? groupColor(plate) : undefined,
        bronze = [0.42, 0.27, 0.12],
        glow = group === undefined ? null : beamColors[group];
      box(mesh, [0, -0.175, 0], [0.95, 0.33, 0.95], [0.25, 0.215, 0.175], 0.04, 0, 2, {
        crisp: true,
      });
      for (const [sx, sz] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ])
        box(
          mesh,
          [sx * 0.465, -0.035, sz * 0.465],
          sx ? [0.05, 0.07, 0.98] : [0.98, 0.07, 0.05],
          bronze,
          0.012,
          12,
          2,
        );
      box(mesh, [0, 0.004, 0], [0.46, 0.022, 0.46], [0.3, 0.2, 0.1], 0.01, 12, 2);
      const arrow = glow || [0.13, 0.1, 0.07],
        arrowMaterial = glow ? 33 : 12;
      for (const dir of [-1, 1]) {
        const tip = [0, 0.02, dir * 0.15],
          wings = [-1, 1].map((side) => [side * 0.12, 0.02, dir * 0.04]);
        for (const wing of wings) rod(mesh, wing, tip, 0.018, arrow, arrowMaterial);
      }
      for (const dx of [-0.4, 0.4])
        for (const dz of [-0.4, 0.4])
          if (glow) sphere(mesh, [dx, 0.006, dz], [0.05, 0.03, 0.05], glow, 33);
          else sphere(mesh, [dx, 0.006, dz], [0.04, 0.026, 0.04], [0.68, 0.52, 0.28], 12);
      append('lift', i, mesh);
    }
    for (let i = 0; i < level.world.spikes.length; i++) {
      const mesh = [],
        trap = level.world.spikes[i],
        color = spikeTint(trap);
      for (const dx of [-0.21, 0.21]) for (const dz of [-0.21, 0.21]) spike(mesh, dx, 0, dz, color);
      append('spikes', i, mesh);
    }
    // Transparent shells occupy the tail of the same upload buffer. Opaque props
    // stop before that range; shells join the depth-sorted glass/jelly layers.
    crystals.forEach((mesh, i) => append('droneCrystal', i, mesh));
    // Local meshes go to the GPU once. Each frame only per-piece transforms are uploaded,
    // and propVS places the vertices (see PROP_FLOATS).
    const data = new Float32Array(pieces.reduce((sum, p) => sum + p.data.length, 0));
    let cursor = 0;
    for (const piece of pieces) {
      data.set(piece.data, cursor);
      piece.first = cursor / 12;
      piece.count = piece.data.length / 12;
      cursor += piece.data.length;
    }
    this.propPieces = pieces;
    this.propInstances = new Float32Array(Math.max(1, pieces.length) * PROP_FLOATS);
    if (data.byteLength > this.propBuffer.size) {
      this.propBuffer.destroy();
      this.propBuffer = this.device.createBuffer({
        size: data.byteLength,
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });
    }
    if (this.propInstances.byteLength > (this.propInstanceBuffer?.size ?? 0)) {
      this.propInstanceBuffer?.destroy();
      this.propInstanceBuffer = this.device.createBuffer({
        size: this.propInstances.byteLength,
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });
    }
    this.device.queue.writeBuffer(this.propBuffer, 0, data);
  },
  // Eases each rune group's lights towards its state, so the sigil and its runes warm, blaze
  // and fade instead of switching: per group how warm each rune and the sigil are (someone on
  // them), how lit the group is, a flash and a swell of the ring as it lights, the clock its
  // threads pulse by, and how long each rune has shown its current value.
  animateRunes(level, states, dt) {
    if (this.runeAnimation?.world !== level.world)
      this.runeAnimation = { world: level.world, groups: [] };
    const step = Math.min(Math.max(dt, 0), 0.1),
      ease = (value, target, rate) => value + (target - value) * (1 - Math.exp(-step * rate));
    return states.map((state, i) => {
      const first = !this.runeAnimation.groups[i],
        a = (this.runeAnimation.groups[i] ??= {
          runes: state.faces.map((f) => (f > 0 ? 1 : 0)),
          sigil: state.state === 'idle' ? 0 : 1,
          lit: state.state === 'active' ? 1 : 0,
          flash: 0,
          pop: 0,
          flow: 0,
          active: state.state === 'active',
          faces: [...state.faces],
          faceAge: state.faces.map(() => 1),
        }),
        active = state.state === 'active';
      if (active && !a.active && !first) a.flash = 1;
      a.active = active;
      a.runes = state.faces.map((f, k) => ease(a.runes[k] ?? 0, f > 0 ? 1 : 0, 9));
      a.sigil = ease(a.sigil, state.state === 'idle' ? 0 : 1, 9);
      // Lights up quickly, dies away slowly.
      a.lit = ease(a.lit, active ? 1 : 0, active ? 7 : 2.5);
      a.flash *= Math.exp(-step * 3.2);
      // The ring swells and settles back with the flash.
      a.pop = 4 * a.flash * (1 - a.flash);
      a.flow += step * (1.4 + 2.6 * a.lit);
      state.faces.forEach((f, k) => {
        if (a.faces[k] !== f) {
          a.faces[k] = f;
          a.faceAge[k] = 0;
        } else a.faceAge[k] = (a.faceAge[k] ?? 1) + step;
      });
      return a;
    });
  },
  props(level, players, angle, time, dt = 1 / 60) {
    const key = [
      Object.keys(MODEL_STYLES)
        .map((model) => modelStyle(this.modelStyles, model))
        .join('.'),
      players.length,
      (level.crates || []).map((p) => (p.barrel ? 'B' : p.large ? 'L' : 'c')).join(''),
      level.world.lifts.length,
      level.world.spikes.length,
      level.plates.length,
      level.world.archers.length,
      (level.world.beholders || []).map((b) => b.color + '/' + (b.sleep || '')).join('.'),
      level.world.lifts.map((l) => l.plate || '').join('.'),
      level.world.pickups.length,
      (level.world.drones || []).map((d) => d.color).join('.'),
      (level.world.runeGroups || [])
        .map((g) =>
          [
            g.color,
            g.op,
            g.value,
            ...[...g.runes, ...(g.sigil ? [g.sigil] : [])].map((p) => `${p.x}/${p.y}/${p.z}`),
          ].join(':'),
        )
        .join('.'),
    ].join(',');
    if (this.propGeometryKey !== key) {
      this.buildProps(level, players);
      this.propGeometryKey = key;
    }
    this.platePress ??= [];
    const plateBodies = [...players, ...(level.crates || [])],
      plateSight = new Map(),
      pressFade = level.reducedMotion ? 1 : 1 - Math.exp(-Math.min(dt, 0.1) * 14);
    level.plates.forEach((plate, i) => {
      const target = level.world.active(i, plateBodies, plateSight) ? 1 : 0;
      // Buttons arrive with their cubes already as they will stand: no movement afterwards.
      if (level.assembly) {
        this.platePress[i] = target;
        return;
      }
      this.platePress[i] =
        (this.platePress[i] || 0) + (target - (this.platePress[i] || 0)) * pressFade;
    });
    const runeStates = (level.world.runeGroups || []).map((g) => level.world.runeState(g, players)),
      runeLights = this.animateRunes(level, runeStates, dt);
    const motionTime = level.world.featureTime || 0,
      beholderMotion = level.beholderMotion ?? !level.reducedMotion;
    if (this.beholderAnimation?.world !== level.world || motionTime < this.beholderAnimation.time)
      this.beholderAnimation = { world: level.world, time: motionTime, states: [] };
    this.beholderAnimation.time = motionTime;
    (level.world.beholders || []).forEach((b, i) => {
      const state = (this.beholderAnimation.states[i] ??= {
          awake: 0,
          sleep: 0,
          detected: false,
          wakeAge: 1,
        }),
        asleep = !!level.world.beholderBeams?.[i]?.asleep,
        detected = !!level.world.beholderBeams?.[i]?.detected,
        elapsed = Math.min(Math.max(0, dt), 0.1),
        target = detected ? 1 : 0;
      state.wakeAge = detected && !state.detected ? 0 : state.wakeAge + elapsed;
      state.detected = detected;
      state.awake += (target - state.awake) * (1 - Math.exp(-elapsed * (detected ? 12 : 3)));
      // Lids close over about half a second and open a little faster.
      state.sleep += ((asleep ? 1 : 0) - state.sleep) * (1 - Math.exp(-elapsed * (asleep ? 5 : 8)));
      // A calm beholder blinks every few seconds, each at its own rhythm; an alerted one stares.
      const period = 3.4 + (i % 3) * 1.25,
        since = (motionTime + i * 1.9) % period;
      state.blink =
        beholderMotion && state.awake < 0.3 && since < 0.18
          ? Math.sin((Math.PI * since) / 0.18)
          : 0;
    });
    const instances = this.propInstances,
      c = Math.cos(angle),
      s = Math.sin(angle),
      rx = (c - s) * 0.7071,
      rz = -(s + c) * 0.7071,
      fx = (c + s) * 0.7071,
      fz = (c - s) * 0.7071,
      layout = landingLayout(level, players.length),
      landingCount = layout.count;
    let opaqueCount = 0;
    this.crystalPieces = [];
    this.propDraws = [];
    for (let instance = 0; instance < this.propPieces.length; instance++) {
      let piece = this.propPieces[instance],
        i = piece.index,
        landingIndex =
          piece.kind === 'jelly' || piece.kind === 'bubble'
            ? layout.jellies + i
            : piece.kind === 'crate'
              ? layout.crates + i
              : piece.kind === 'pickup'
                ? layout.pickups + i
                : piece.kind.startsWith('archer') || piece.kind === 'nockedArrow'
                  ? layout.archers + i
                  : piece.kind === 'beholder'
                    ? layout.beholders + i
                    : piece.kind === 'drone' || piece.kind === 'droneCrystal'
                      ? layout.drones + i
                      : piece.kind === 'lift'
                        ? layout.lifts + i
                        : piece.kind === 'spikes'
                          ? layout.spikes + i
                          : null,
        // Jellies and their gear grow in place (summoning, portal and respawn warps).
        warp =
          piece.kind === 'jelly' ||
          piece.kind === 'bubble' ||
          piece.kind === 'shield' ||
          piece.kind === 'shieldCrack' ||
          piece.kind === 'sword'
            ? jellyScale(level, i, layout.jellies + i, landingCount)
            : 1,
        dropOffset =
          landingIndex === null
            ? null
            : piece.kind === 'jelly' || piece.kind === 'bubble'
              ? 0
              : // Spikes and buttons rise in place (see below): hidden only before their slot.
                piece.kind === 'spikes'
                ? level.assembly &&
                  assemblyRise(level.assembly, landingIndex, landingCount) === null
                  ? null
                  : 0
                : piece.kind === 'drone' ||
                    piece.kind === 'droneCrystal' ||
                    piece.kind === 'beholder'
                  ? assemblyFloatOffset(level.assembly, landingIndex, landingCount)
                  : assemblyDropOffset(level.assembly, landingIndex, landingCount),
        rock =
          piece.kind.startsWith('archer') || piece.kind === 'nockedArrow'
            ? assemblyRock(level.assembly, landingIndex, landingCount)
            : 0;
      // Crates are teleported in above their cells and drop into place.
      if (piece.kind === 'crate' && level.assembly) {
        dropOffset = assemblyCrateArrival(level.assembly, landingIndex, landingCount);
        if (dropOffset === null) continue;
      }
      if (level.assembly && (landingIndex === null || dropOffset === null)) continue;
      if (warp < 0.01) continue;
      let x = 0,
        y = 0,
        z = 0,
        rotate = false,
        appearing = 0,
        matrix = null,
        stringPull = 0,
        swing = 0,
        runeLight = null;
      if (piece.kind === 'jelly' || piece.kind === 'bubble') {
        const p = players[i];
        if (p.state === 'dead') continue;
        if (i === 0 && this.playerSkin?.material && this.playerSkin.material !== 'jelly') continue;
        const core = level.soft.get(p).core;
        x = core[0];
        y = core[1];
        z = core[2];
        rotate = piece.kind === 'jelly';
        if (i === 0 && this.playerSkin?.shape === 'd4') {
          warp *= 0.82;
        }
        if (piece.kind === 'bubble')
          y +=
            (((piece.bubble * BUBBLE_SPACING + time * 0.03) % 0.51) -
              piece.bubble * BUBBLE_SPACING) *
            warp;
      } else if (piece.kind === 'drone' || piece.kind === 'droneCrystal') {
        // A lethal hit can remove the target during this tick. Keep its beam and mesh
        // together until the next trace selects a new target or returns to the anchor.
        [x, y, z] =
          level.world.droneBeams.find((beam) => beam.drone === i)?.from ??
          level.world.droneOrigin(level.world.drones[i]);
        const spin = level.reducedMotion ? 0 : time * 0.35;
        matrix = [Math.cos(spin), 0, Math.sin(spin), 0, 1, 0, -Math.sin(spin), 0, Math.cos(spin)];
      } else if (piece.kind === 'beholder') {
        const b = level.world.beholders[i],
          dx = b.dx ?? 0,
          dz = b.dz ?? 1,
          state = this.beholderAnimation.states[i],
          phase = b.x * 0.71 + b.z * 1.13,
          tilt = beholderMotion
            ? Math.sin(motionTime * 0.85 + phase) * 0.035 * (1 - state.awake) +
              Math.sin(motionTime * 13 + phase) * 0.075 * state.awake +
              Math.sin(state.wakeAge * 28) * Math.exp(-state.wakeAge * 6) * 0.11
            : 0,
          c = Math.cos(tilt),
          s = Math.sin(tilt);
        [x, y, z] = level.world.beholderOrigin(b);
        // Roll about local forward: the centre of the eye stays on its cardinal ray.
        matrix = [dz * c, -dz * s, dx, s, c, 0, -dx * c, dx * s, dz];
      } else if (piece.kind === 'crate') {
        const p = level.crates[i];
        if (p.state === 'dead') continue;
        // Portal travel keeps the already-translated body hidden until its wisp reaches the
        // exit; at zero it starts the same white materialisation used by crate respawns.
        if (p.appearTime !== undefined && p.appearTime < 0) continue;
        x = p.x;
        y = (p.y || 0) + bodyLift(p);
        z = p.z;
        matrix = p.large ? slideOrientation(p) : level.soft.get(p).r;
        if (p.appearTime !== undefined && p.appearTime < APPEAR_TIME)
          appearing = 1 - p.appearTime / APPEAR_TIME;
      } else if (
        piece.kind === 'shield' ||
        piece.kind === 'shieldCrack' ||
        piece.kind === 'sword'
      ) {
        const p = players[i],
          sword = piece.kind === 'sword';
        if (!(sword ? p.sword : p.shield) || p.state === 'dead') continue;
        if (piece.kind === 'shieldCrack' && (p.shieldHP ?? 3) > 3 - piece.damage) continue;
        const core = level.soft.get(p).core,
          fx = p.facingX || 0,
          fz = p.facingZ ?? 1;
        x = core[0] + fx * 0.55;
        y = core[1];
        z = core[2] + fz * 0.55;
        matrix = [fz, 0, fx, 0, 1, 0, -fx, 0, fz];
        if (sword && p.attackTime > 0 && !level.reducedMotion)
          swing = Math.sin((1 - p.attackTime / 0.32) * Math.PI) * 1.15;
      } else if (piece.kind === 'pickup') {
        const p = level.world.pickups[i];
        if (p.destroyed || (p.holder !== null && p.holder !== undefined)) continue;
        x = p.x;
        y =
          (p.y ?? level.world.heightAt(p.x, p.z) ?? 0) +
          0.065 +
          (level.reducedMotion ? 0 : Math.sin(time * 2) * 0.012);
        z = p.z;
        matrix = [1, 0, 0, 0, 0, 1, 0, -1, 0];
      } else if (piece.kind === 'arrow') {
        const p = level.world.arrows[i];
        if (!p) continue;
        x = p.x;
        y = p.y;
        z = p.z;
        matrix = [p.dz, 0, p.dx, 0, 1, 0, -p.dx, 0, p.dz];
      } else if (piece.kind.startsWith('archer') || piece.kind === 'nockedArrow') {
        const a = level.world.archers[i],
          length = Math.hypot(a.dx || 0, a.dz ?? 1) || 1,
          fx = (a.dx || 0) / length,
          fz = (a.dz ?? 1) / length;
        if (a.state === 'dead') continue;
        x = a.x;
        y = a.y ?? level.world.heightAt(a.x, a.z) ?? 0;
        z = a.z;
        matrix = [fz, 0, fx, 0, 1, 0, -fx, 0, fz];
        const pull = Math.max(0, 1 - (a.cooldown ?? a.firstShot ?? 1.6) / 0.65) * 0.22;
        if (piece.kind === 'archerString') stringPull = pull;
        if (piece.kind === 'nockedArrow') {
          if ((a.cooldown ?? 1.6) > 0.85) continue;
          x += fx * (0.21 - pull) - fz * 0.09;
          y += 0.57;
          z += fz * (0.21 - pull) + fx * 0.09;
        }
      } else if (piece.kind === 'pressureButton') {
        // While the level assembles, a copy rides in with the cube instead (see the
        // decorations below).
        if (level.assembly) continue;
        const p = level.plates[i];
        x = p.x;
        y =
          (p.y ?? level.world.heightAt(p.x, p.z) ?? 0) +
          BUTTON_REST -
          this.platePress[i] * BUTTON_TRAVEL;
        z = p.z;
      } else if (piece.kind === 'rune' || piece.kind === 'sigilBase') {
        const group = level.world.runeGroups[i],
          tile = piece.kind === 'rune' ? group.runes[piece.rune] : group.sigil,
          light = runeLights[i];
        x = tile.x;
        y = tile.y ?? level.world.heightAt(tile.x, tile.z) ?? 0;
        z = tile.z;
        // The square tile turns by quarter turns so its number reads upright to the camera.
        const [ux, uz] = Math.abs(rx) >= Math.abs(rz) ? [Math.sign(rx), 0] : [0, Math.sign(rz)],
          [vx, vz] = ux ? [0, Math.sign(fz)] : [Math.sign(fx), 0];
        matrix = [ux, 0, vx, 0, 1, 0, uz, 0, vz];
        // The whole group lights up together; until then each occupied rune and the sigil
        // warm to show that it is in play.
        runeLight = {
          warm: piece.kind === 'rune' ? light.runes[piece.rune] : light.sigil,
          lit: light.lit + light.flash * 0.6,
          time: motionTime,
        };
      } else if (
        piece.kind === 'sigil' ||
        piece.kind === 'sigilNode' ||
        piece.kind === 'sigilFace' ||
        piece.kind === 'runeThread'
      ) {
        const group = level.world.runeGroups[i],
          tile = group.sigil,
          state = runeStates[i],
          light = runeLights[i];
        if (piece.kind === 'sigilFace' && state.faces[piece.rune] !== piece.face) continue;
        // A rune's thread shows only once a jelly stands on it (the stem once one stands on
        // any), fading in and out as it warms; while the group holds, all of them burn.
        const presence =
          piece.kind === 'runeThread'
            ? Math.max(piece.rune >= 0 ? light.runes[piece.rune] : light.sigil, light.lit)
            : 1;
        if (presence < 0.02) continue;
        if (presence < 1) appearing = 1 - presence;
        x = tile.x;
        // The sigil and its threads in the air drift gently up and down together.
        y =
          (tile.y ?? level.world.heightAt(tile.x, tile.z) ?? 0) +
          (level.reducedMotion || piece.floor ? 0 : Math.sin(motionTime * 1.6 + i * 2.1) * 0.03);
        z = tile.z;
        if (piece.kind === 'sigil') {
          // The ring turns to the camera, leans back to face it and swells as the group lights.
          const [cx, cy, cz] = SIGIL_RING_CENTER,
            c = Math.cos(SIGIL_LEAN),
            sn = Math.sin(SIGIL_LEAN);
          x += rx * cx + fx * cz;
          y += cy;
          z += rz * cx + fz * cz;
          matrix = [rx, -fx * sn, fx * c, 0, c, sn, rz, -fz * sn, fz * c];
          if (!level.reducedMotion) warp *= 1 + light.pop * 0.2;
        } else rotate = piece.kind !== 'runeThread';
        // A new value on a rune materialises under the sigil.
        if (piece.kind === 'sigilFace')
          appearing = 1 - Math.min(1, light.faceAge[piece.rune] / 0.3);
        else
          runeLight = {
            warm:
              piece.kind === 'runeThread' && piece.rune >= 0
                ? light.runes[piece.rune]
                : light.sigil,
            lit: light.lit + light.flash,
            // Threads run their pulses on the group's own clock, faster while it holds.
            time: piece.kind === 'runeThread' ? light.flow : motionTime,
          };
      } else if (piece.kind === 'lift') {
        const lift = level.world.lifts[i];
        x = lift.x;
        y = lift.height;
        z = lift.z;
      } else {
        const trap = level.world.spikes[i],
          state = level.world.spikeState(trap),
          // During the level assembly the spikes rise out of their sockets in their slot.
          rise = level.assembly
            ? (assemblyRise(level.assembly, landingIndex, landingCount) ?? 0)
            : 1,
          extension = state.extension * rise;
        if (extension <= 0) continue;
        const f = level.world.spikeFrame(trap);
        [x, y, z] = f.origin.map((p, k) => p + f.n[k] * (0.015 - 0.24 * (1 - extension)));
        matrix = [0, 1, 2].flatMap((k) => [f.u[k], f.n[k], f.v[k]]);
      }
      if (dropOffset) y += dropOffset;
      // Jellies turn their face to the camera about the vertical axis.
      if (rotate) matrix = [rx, 0, fx, 0, 1, 0, rz, 0, fz];
      matrix ||= IDENTITY;
      const o = instance * PROP_FLOATS;
      instances[o] = x;
      instances[o + 1] = y;
      instances[o + 2] = z;
      instances[o + 3] = warp;
      for (let row = 0; row < 3; row++)
        for (let k = 0; k < 3; k++) instances[o + 4 + row * 4 + k] = matrix[row * 3 + k];
      instances[o + 7] = swing;
      instances[o + 11] = rock;
      instances[o + 15] = stringPull;
      // Attribute 8: x is how much of a materialisation is left (0 once fully there).
      instances[o + 16] = appearing;
      // Beholders: positive is how awake (alerted) the eye is, negative how far its lids are shut.
      instances[o + 17] =
        piece.kind === 'beholder'
          ? this.beholderAnimation.states[i].awake -
            Math.max(this.beholderAnimation.states[i].sleep, this.beholderAnimation.states[i].blink)
          : 0;
      instances[o + 18] = piece.kind === 'beholder' ? motionTime + x * 0.71 + z * 1.13 : 0;
      instances[o + 19] = piece.kind === 'beholder' ? (beholderMotion ? 2 : 1) : 0;
      // Rune pieces: y how warm (someone on it), z their clock, w below -1 by how lit.
      if (runeLight !== null) {
        instances[o + 17] = runeLight.warm;
        instances[o + 18] = runeLight.time;
        instances[o + 19] = -1 - runeLight.lit;
      }
      const draw = { first: piece.first, count: piece.count, instance };
      if (piece.kind === 'droneCrystal')
        this.crystalPieces.push({ kind: 'crystal', center: [x, y, z], ...draw });
      else {
        this.propDraws.push(draw);
        opaqueCount += piece.count;
      }
    }
    if (this.propPieces.length)
      this.device.queue.writeBuffer(this.propInstanceBuffer, 0, instances);
    const decorationKey = [
      level.goals.length,
      JSON.stringify(level.plates.map((p) => [p.x, p.y, p.z, p.color])),
      level.world.spikes.length,
      level.world.portals.length,
      level.world.conveyors.length,
      JSON.stringify(level.world.torches || []),
      this.sceneVersion,
    ].join(',');
    if (this.decorationKey !== decorationKey) {
      const mesh = [],
        support = [],
        // During the level assembly each decoration rides on the cube beneath it, like the
        // torches: same centre and arrival order (see buildScene's assemblyCells).
        ride = (from, x, y, z) => {
          const cell = this.assemblyCells?.get(`${x},${y},${z}`) ?? [x, y - 0.5, z, 1];
          for (let k = from; k < mesh.length; k += 12) support.push(...cell);
        };
      level.goals.forEach((g, i) => {
        if (!g) return;
        const y = g.y ?? level.world.heightAt(g.x, g.z) ?? 0,
          color = [
            [0.45, 1, 0.08],
            [0.035, 0.17, 1],
            [1, 0.055, 0.025],
            [0.68, 0.12, 1],
            [1, 0.65, 0.025],
          ][g.slot ?? i],
          base = mesh.length,
          // Material 10 pieces: local.x is the goal, local.z the part (0 stone, 1 rune, 2 inlay).
          tag = (from, part) => {
            for (let n = from; n < mesh.length; n += 12) {
              mesh[n + 10] = i;
              mesh[n + 11] = part;
            }
          };
        // A rune plate after the concept art: a sunken slab inside a raised masonry frame,
        // bronze corner brackets, and glowing inlays that light up as the jelly charges it.
        box(mesh, [g.x, y + 0.02, g.z], [0.8, 0.04, 0.8], [0.15, 0.145, 0.14], 0.02, 10);
        tag(base, 0);
        for (let k = 0; k < 4; k++) {
          const along = k < 2,
            side = k % 2 ? 1 : -1;
          // Stone atlas (material 0), the same masonry as the blocks.
          box(
            mesh,
            [g.x + (along ? 0 : side * 0.43), y + 0.028, g.z + (along ? side * 0.43 : 0)],
            along ? [0.96, 0.056, 0.1] : [0.1, 0.056, 0.96],
            [0.24, 0.205, 0.165],
            0.018,
            0,
          );
        }
        const inlays = mesh.length;
        for (let k = 0; k < 4; k++) {
          const along = k < 2,
            side = k % 2 ? 1 : -1;
          box(
            mesh,
            [g.x + (along ? 0 : side * 0.43), y + 0.058, g.z + (along ? side * 0.43 : 0)],
            along ? [0.3, 0.008, 0.032] : [0.032, 0.008, 0.3],
            color,
            0.004,
            10,
          );
        }
        // Each corner inlay sits just inside its bracket, pointing at the rune.
        for (const sx of [-1, 1])
          for (const sz of [-1, 1])
            box(
              mesh,
              [g.x + sx * 0.335, y + 0.044, g.z + sz * 0.335],
              [0.05, 0.008, 0.05],
              color,
              0.004,
              10,
            );
        tag(inlays, 2);
        for (const sx of [-1, 1])
          for (const sz of [-1, 1]) {
            box(
              mesh,
              [g.x + sx * 0.415, y + 0.036, g.z + sz * 0.415],
              [0.17, 0.072, 0.17],
              [0.4, 0.25, 0.12],
              0.02,
              12,
              2,
            );
            box(
              mesh,
              [g.x + sx * 0.415, y + 0.074, g.z + sz * 0.415],
              [0.045, 0.012, 0.045],
              [0.62, 0.46, 0.26],
              0.008,
              12,
              2,
            );
          }
        const trim = mesh.length;
        goalRune(mesh, [g.x, y + 0.045, g.z], g.slot ?? i, color);
        tag(trim, 1);
        ride(base, g.x, y, g.z);
      });
      for (const plate of level.plates) {
        const from = mesh.length,
          y = plate.y ?? level.world.heightAt(plate.x, plate.z) ?? 0;
        pressureSocket(mesh, [plate.x, y, plate.z]);
        ride(from, plate.x, y, plate.z);
      }
      for (const trap of level.world.spikes) {
        const from = mesh.length,
          f = level.world.spikeFrame(trap);
        for (const dx of [-0.21, 0.21])
          for (const dz of [-0.21, 0.21]) spikeSocket(mesh, dx, dz, spikeTint(trap));
        for (let k = from; k < mesh.length; k += 12)
          for (const off of [0, 3]) {
            const a = mesh[k + off],
              b = mesh[k + off + 1],
              c = mesh[k + off + 2];
            for (let axis = 0; axis < 3; axis++)
              mesh[k + off + axis] =
                (off ? 0 : f.origin[axis]) + f.u[axis] * a + f.n[axis] * b + f.v[axis] * c;
          }
        ride(from, trap.x, trap.y ?? level.world.heightAt(trap.x, trap.z) ?? 0, trap.z);
      }
      for (const belt of level.world.conveyors) {
        const from = mesh.length,
          y = belt.y ?? level.world.heightAt(belt.x, belt.z) ?? 0,
          dx = belt.dx || 0,
          dz = belt.dz ?? 1,
          code = dx > 0 ? 1 : dx < 0 ? 3 : dz < 0 ? 2 : 0;
        // Neighbouring belts on the same floor: one ahead continues this belt, one behind
        // or to a side that points here feeds it, so no roller or rail closes that edge.
        const beltAt = (ox, oz) =>
            level.world.conveyors.find(
              (o) =>
                o.x === belt.x + ox &&
                o.z === belt.z + oz &&
                (o.y ?? level.world.heightAt(o.x, o.z) ?? 0) === y,
            ),
          feeds = (o) => o && o.x + (o.dx || 0) === belt.x && o.z + (o.dz ?? 1) === belt.z;
        conveyorTile(mesh, {
          code,
          speed: belt.speed ?? 0.85,
          openBack: !feeds(beltAt(-dx, -dz)),
          openFront: !beltAt(dx, dz),
          // Local side s lies at world offset (dz * s, -dx * s).
          railLeft: !feeds(beltAt(-dz, dx)),
          railRight: !feeds(beltAt(dz, -dx)),
        });
        for (let k = from; k < mesh.length; k += 12)
          for (const offset of [0, 3]) {
            const x = mesh[k + offset],
              py = mesh[k + offset + 1],
              z = mesh[k + offset + 2];
            mesh[k + offset] = (offset ? 0 : belt.x) + dz * x + dx * z;
            mesh[k + offset + 1] = (offset ? 0 : y) + py;
            mesh[k + offset + 2] = (offset ? 0 : belt.z) - dx * x + dz * z;
          }
        ride(from, belt.x, y, belt.z);
      }
      level.world.portals.forEach((portal, i) => {
        const y = portal.y ?? level.world.heightAt(portal.x, portal.z) ?? 0,
          color = Levels.portalColor(portal.color).glow,
          start = mesh.length;
        box(mesh, [portal.x, y + 0.012, portal.z], [0.75, 0.024, 0.75], [0.08, 0.075, 0.095], 0.05);
        const rim = mesh.length;
        portalRing(mesh, portal.x, y + 0.053, portal.z, color);
        for (let n = rim; n < mesh.length; n += 12) {
          mesh[n + 9] = 8;
          mesh[n + 10] = i;
          mesh[n + 11] = 0;
        }
        const from = mesh.length;
        sphere(mesh, [portal.x, y + 0.04, portal.z], [0.267, 0.012, 0.267], color, 5);
        for (let n = from; n < mesh.length; n += 12) {
          mesh[n + 10] = i;
          mesh[n + 11] = 0;
        }
        ride(start, portal.x, y, portal.z);
      });
      // Buttons as they start the level (pressed only under a body), drawn only during the
      // level assembly so they come in with their cubes; they stay last so the renderer can
      // leave them out afterwards.
      this.decorationSettled = mesh.length / 12;
      level.plates.forEach((plate, i) => {
        const from = mesh.length,
          y = plate.y ?? level.world.heightAt(plate.x, plate.z) ?? 0,
          press = this.platePress[i] ?? 0;
        pressureButton(
          mesh,
          [plate.x, y + BUTTON_REST - press * BUTTON_TRAVEL, plate.z],
          plate.color,
          i,
        );
        ride(from, plate.x, y, plate.z);
      });
      this.decorationAssembly?.destroy();
      this.decorationAssembly = this.buffer(
        new Float32Array(support.length ? support : [0, 0, 0, 0]),
        GPUBufferUsage.VERTEX,
      );
      const decorations = new Float32Array(mesh);
      if (decorations.byteLength > this.decorationBuffer.size) {
        this.decorationBuffer.destroy();
        this.decorationBuffer = this.device.createBuffer({
          size: Math.ceil(decorations.byteLength / 65536) * 65536,
          usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
        });
      }
      this.decorationCount = mesh.length / 12;
      this.device.queue.writeBuffer(this.decorationBuffer, 0, decorations);
      this.decorationKey = decorationKey;
    }
    return opaqueCount;
  },
};
