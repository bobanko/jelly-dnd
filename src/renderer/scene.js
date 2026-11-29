import { grateFrame } from '../world/grates.js';
import { grate } from './geometry/grate.js';
import { rotateBridgeMesh, mossAt, box } from './mesh.js';
import { OAK_WOOD, OAK_FRAME, bridgeOakPlank } from './geometry/wood.js';
import { phaseTints, BUTTON_HOLE } from './geometry/mechanisms.js';
import { phaseBlock, phaseGroundGlow, goalRune } from './geometry/runes.js';
import { torchDecor, scatterDecor } from './geometry/decor.js';
import {
  LAVA_SIDES,
  lavaBasin,
  lavaInnerCorners,
  lavaPool,
  lavaLights,
  lavaSparks,
} from './geometry/lava.js';
import { occluderCells } from './see-through.js';
import { assemblyDropOffset } from './assembly.js';
import { LAVA_SPARK_LIMIT } from './layout.js';
// The finish plates' rune colours, per hero slot (see props.js goals).
const runeTints = [
  [0.45, 1, 0.08],
  [0.035, 0.17, 1],
  [1, 0.055, 0.025],
  [0.68, 0.12, 1],
  [1, 0.65, 0.025],
];
export const sceneMethods = {
  buildScene(level) {
    this.buildDust(level.world);
    const mesh = [],
      phaseMesh = [],
      assembly = [],
      phaseAssembly = [],
      decorAssembly = [],
      blocks = (level.world.blocks || []).filter(
        (b) =>
          !level.bridges.some((p) => p.x === b.x && p.z === b.z && p.y === b.y) &&
          !level.world.lifts.some((p) => p.x === b.x && p.z === b.z && p.base === b.y),
      ),
      occupied = new Set(
        // Lava sits lower than its neighbours, so their side faces above it stay lit stone.
        blocks
          .filter((b) => b.color === undefined && !b.lava)
          .map((b) => [b.x, b.y, b.z].join(',')),
      ),
      // Solid wall columns are part of play and always drawn; the setting hides the rest.
      pillars = (level.world.pillars || []).filter((p) => this.pillars || p.solid);
    for (const p of pillars) occupied.add([p.x, p.y, p.z].join(','));
    this.occluders = occluderCells(level, blocks, pillars);
    const fogCells = [
      ...blocks,
      ...pillars,
      ...[...level.floor].map((key) => {
        const [x, z] = key.split(',').map(Number);
        return { x, z };
      }),
    ];
    if (fogCells.length) {
      const bounds = fogCells.reduce(
        (result, cell) => ({
          minX: Math.min(result.minX, cell.x),
          maxX: Math.max(result.maxX, cell.x),
          minZ: Math.min(result.minZ, cell.z),
          maxZ: Math.max(result.maxZ, cell.z),
        }),
        { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity },
      );
      this.fogArea = [
        (bounds.minX + bounds.maxX) * 0.5,
        (bounds.minZ + bounds.maxZ) * 0.5,
        (bounds.maxX - bounds.minX + 1) * 0.5 + 3,
        (bounds.maxZ - bounds.minZ + 1) * 0.5 + 3,
      ];
    } else this.fogArea = null;
    // Tops that hold a button get a round opening for its well (see pressureSocket).
    const buttonTops = new Set(
        level.plates.map((p) => [p.x, p.y ?? level.world.heightAt(p.x, p.z) ?? 0, p.z].join(',')),
      ),
      opening = (x, y, z) => (buttonTops.has([x, y, z].join(',')) ? BUTTON_HOLE : 0);
    let blockIndex = 0;
    const lavaPools = [],
      lavaKeys = new Set(blocks.filter((b) => b.lava).map((b) => [b.x, b.y, b.z].join(',')));
    const blockAssemblyIndices = new Map(),
      blockCenters = new Map(),
      recordBlock = (target, source, from, center, cell = center) => {
        blockAssemblyIndices.set(cell.join(','), blockIndex);
        blockCenters.set(cell.join(','), center);
        for (let k = from; k < source.length; k += 12) target.push(...center, blockIndex);
        blockIndex++;
      },
      recordDecor = (source, from, b) => {
        const index = blockAssemblyIndices.get([b.x, b.y, b.z].join(',')) ?? 0;
        for (let k = from; k < source.length; k += 12)
          decorAssembly.push(b.x, b.y - 0.5, b.z, index);
      };
    this.phaseFaces = [];
    // The void fog starts beneath the lowest walkable top of the map.
    this.fogBase = blocks.reduce(
      (low, b) => Math.min(low, b.y),
      level.floor?.size ? 0 : blocks.length ? Infinity : 0,
    );
    // Voxel-style contact occlusion: each face corner darkens with the stone cells around it.
    const AO = [0.46, 0.63, 0.81, 1],
      solid = (cell) => occupied.has(cell.join(','));
    const occlusion = (b) => {
      const corners = new Map();
      return (axis, sign, s, t) => {
        const key = axis * 2 + (sign > 0 ? 1 : 0);
        let c = corners.get(key);
        if (!c) {
          const u = (axis + 1) % 3,
            v = (axis + 2) % 3,
            front = [b.x, b.y, b.z];
          front[axis] += sign;
          const at = (du, dv) => {
            const cell = [...front];
            cell[u] += du;
            cell[v] += dv;
            return solid(cell) ? 1 : 0;
          };
          const corner = (du, dv) => {
            const a = at(du, 0),
              e = at(0, dv);
            return AO[a && e ? 0 : 3 - a - e - at(du, dv)];
          };
          // A face pressed against another stone is only seen through the joint: keep it as deep mortar.
          c = solid(front)
            ? [0.12, 0.12, 0.12, 0.12]
            : [corner(-1, -1), corner(1, -1), corner(-1, 1), corner(1, 1)];
          corners.set(key, c);
        }
        return (c[0] * (1 - s) + c[1] * s) * (1 - t) + (c[2] * (1 - s) + c[3] * s) * t;
      };
    };
    for (const b of blocks) {
      if (
        [
          [1, 0, 0],
          [-1, 0, 0],
          [0, 1, 0],
          [0, -1, 0],
          [0, 0, 1],
          [0, 0, -1],
        ].every((d) => occupied.has([b.x + d[0], b.y + d[1], b.z + d[2]].join(',')))
      )
        continue;
      if (b.color !== undefined) {
        const from = phaseMesh.length;
        phaseBlock(phaseMesh, this.phaseFaces, b, phaseTints[b.color]);
        const support = level.world.heightAt(b.x, b.z, b.y - 0.99);
        if (support !== null && Math.abs(support - (b.y - 1)) < 0.01)
          phaseGroundGlow(phaseMesh, this.phaseFaces, b, phaseTints[b.color]);
        recordBlock(phaseAssembly, phaseMesh, from, [b.x, b.y - 0.5, b.z], [b.x, b.y, b.z]);
        continue;
      }
      const from = mesh.length;
      const n = ((((b.x * 73 + b.y * 31 + b.z * 137) % 19) + 19) % 19) / 19,
        color =
          b.y > 0
            ? [0.2 + n * 0.03, 0.172 + n * 0.026, 0.142 + n * 0.022]
            : [0.265 + n * 0.04, 0.225 + n * 0.035, 0.18 + n * 0.03];
      if (b.lava) {
        // A sunken stone basin; its lava surface goes into the decor buffer.
        const key = (x, y, z) => [x, y, z].join(','),
          tile = (x, z) => level.floor.has([x, z].join(',')),
          sides = LAVA_SIDES.map(([dx, dz]) => {
            const x = b.x + dx,
              z = b.z + dz;
            if (solid([x, b.y, z]) || (b.y === 0 && tile(x, z))) return { kind: 'wall' };
            if (lavaKeys.has(key(x, b.y, z))) return { kind: 'lava' };
            // Floor tiles hang 0.72 below their top (see the floor loop below).
            if (solid([x, b.y + 1, z])) return { kind: 'under', cover: b.y };
            if (b.y === -1 && tile(x, z)) return { kind: 'under', cover: -0.72 };
            return { kind: 'curb' };
          }),
          open = (dx, dz) =>
            !lavaKeys.has(key(b.x + dx, b.y, b.z + dz)) &&
            !solid([b.x + dx, b.y, b.z + dz]) &&
            !solid([b.x + dx, b.y + 1, b.z + dz]) &&
            !(b.y <= 0 && b.y >= -1 && tile(b.x + dx, b.z + dz));
        const corners = lavaInnerCorners(sides, open);
        lavaBasin(mesh, b, sides, corners, color, occlusion(b));
        recordBlock(assembly, mesh, from, [b.x, b.y - 0.5, b.z], [b.x, b.y, b.z]);
        lavaPools.push({ b, sides, corners });
        continue;
      }
      box(mesh, [b.x, b.y - 0.5, b.z], [0.97, 1, 0.97], color, 0.06, 0, 2, {
        crisp: true,
        shade: occlusion(b),
        detail: mossAt,
        hole: opening(b.x, b.y, b.z),
      });
      recordBlock(assembly, mesh, from, [b.x, b.y - 0.5, b.z], [b.x, b.y, b.z]);
    }
    const pillarFrom = blockIndex;
    for (const b of pillars) {
      if (
        [
          [1, 0, 0],
          [-1, 0, 0],
          [0, -1, 0],
          [0, 0, 1],
          [0, 0, -1],
        ].every((d) => occupied.has([b.x + d[0], b.y + d[1], b.z + d[2]].join(',')))
      )
        continue;
      const from = mesh.length,
        n = ((((b.x * 73 + b.y * 31 + b.z * 137) % 19) + 19) % 19) / 19;
      box(
        mesh,
        [b.x, b.y - 0.5, b.z],
        [0.97, 1, 0.97],
        [0.19 + n * 0.03, 0.163 + n * 0.026, 0.136 + n * 0.022],
        0.06,
        0,
        2,
        {
          crisp: true,
          shade: occlusion(b),
          detail: mossAt,
        },
      );
      recordBlock(assembly, mesh, from, [b.x, b.y - 0.5, b.z], [b.x, b.y, b.z]);
    }
    const pillarTo = blockIndex;
    for (const key of level.floor) {
      const [x, z] = key.split(',').map(Number);
      if (level.bridges.some((b) => b.x === x && b.z === z)) continue;
      const from = mesh.length;
      const height = 0;
      const noise = ((x * 73 + z * 137) % 19) / 19,
        color = [0.265 + noise * 0.04, 0.225 + noise * 0.035, 0.18 + noise * 0.03];
      if (level.world.lifts.some((l) => l.x === x && l.z === z)) {
        const base = level.world.lifts.find((l) => l.x === x && l.z === z).base || 0;
        box(mesh, [x, base - 0.52, z], [0.99, 0.25, 0.99], [0.12, 0.14, 0.12], 0.025);
      } else {
        // A tile with a button turns crisp so its flat top can take the well's opening.
        const upper = level.world.heights.get(key) || 0,
          tileHole = (y) => (opening(x, y, z) ? { crisp: true, hole: BUTTON_HOLE } : {});
        box(mesh, [x, height - 0.36, z], [0.97, 0.72, 0.97], color, 0.045, 0, 4, tileHole(0));
        for (let y = 0; y < upper; y++) {
          const span = Math.min(1, upper - y);
          box(
            mesh,
            [x, y + span * 0.5, z],
            [0.97, span, 0.97],
            color,
            0.045,
            0,
            4,
            tileHole(y + span),
          );
        }
      }
      recordBlock(assembly, mesh, from, [x, height - 0.36, z], [x, height, z]);
    }
    for (const o of level.world.collisionBoxes().filter((o) => o.kind === 'wall')) {
      const from = mesh.length;
      box(
        mesh,
        [o.x, (o.minY + o.maxY) * 0.5, o.z],
        [o.half * 2 - 0.03, o.maxY - o.minY, o.half * 2 - 0.03],
        o.half > 0.4 ? [0.12, 0.145, 0.18] : [0.105, 0.12, 0.115],
        0.045,
      );
      recordBlock(assembly, mesh, from, [o.x, (o.minY + o.maxY) * 0.5, o.z]);
    }
    // Masonry comes first and uses the stone pipeline; decor follows in the same buffer.
    const decor = [];
    this.lavaLights = lavaLights(lavaPools.map(({ b }) => b));
    this.lavaSparkData = lavaSparks(lavaPools, LAVA_SPARK_LIMIT);
    for (const { b, sides, corners } of lavaPools) {
      const from = decor.length;
      lavaPool(decor, b, sides, corners);
      recordDecor(decor, from, b);
    }
    for (const p of level.world.grates || []) {
      const from = decor.length;
      grate(decor, p);
      recordBlock(decorAssembly, decor, from, grateFrame(p).center, [p.x, p.y, p.z]);
    }
    scatterDecor(decor, level, occupied, recordDecor);
    for (const [index, torch] of (level.world.torches || []).entries()) {
      const from = decor.length;
      torchDecor(decor, torch, index);
      recordDecor(decor, from, torch);
    }
    // A loop, not push(...decorAssembly): large maps exceed the call-stack argument limit.
    for (const value of decorAssembly) assembly.push(value);
    for (const [key, values] of [
      ['assemblyBuffer', assembly],
      ['phaseAssemblyBuffer', phaseAssembly],
    ]) {
      for (let i = 3; i < values.length; i += 4) {
        const index = values[i];
        values[i] =
          key === 'assemblyBuffer' && index >= pillarFrom && index < pillarTo
            ? 2 + (index - pillarFrom) / Math.max(1, pillarTo - pillarFrom - 1)
            : (index < pillarFrom ? index : index - pillarTo + pillarFrom) /
              Math.max(1, blockIndex - (pillarTo - pillarFrom) - 1);
      }
      this[key]?.destroy();
      this[key] = this.buffer(
        new Float32Array(values.length ? values : [0, 0, 0, 0]),
        GPUBufferUsage.VERTEX,
      );
    }
    this.assemblyBlockCount = blockIndex;
    // Where each masonry cell flies in from, for decorations that ride on it (see props.js).
    const blockCount = Math.max(1, blockIndex - (pillarTo - pillarFrom) - 1);
    this.assemblyCells = new Map();
    for (const [key, index] of blockAssemblyIndices)
      if (index < pillarFrom || index >= pillarTo)
        this.assemblyCells.set(key, [
          ...blockCenters.get(key),
          (index < pillarFrom ? index : index - pillarTo + pillarFrom) / blockCount,
        ]);
    this.sceneVersion = (this.sceneVersion || 0) + 1;
    const data = new Float32Array(mesh.length + decor.length);
    data.set(mesh);
    data.set(decor, mesh.length);
    if (data.byteLength > this.staticBuffer.size) {
      this.staticBuffer.destroy();
      this.staticBuffer = this.device.createBuffer({
        size: Math.ceil(data.byteLength / 65536) * 65536,
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });
    }
    this.stoneCount = mesh.length / 12;
    this.staticCount = data.length / 12;
    this.device.queue.writeBuffer(this.staticBuffer, 0, data);
    const phaseData = new Float32Array(phaseMesh);
    if (phaseData.byteLength > this.phaseBuffer.size) {
      this.phaseBuffer.destroy();
      this.phaseBuffer = this.device.createBuffer({
        size: Math.ceil(phaseData.byteLength / 65536) * 65536,
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });
    }
    if (phaseData.length) this.device.queue.writeBuffer(this.phaseBuffer, 0, phaseData);
  },
  // Bridge geometry is built once in its unfolded pose; frames that only rotate decks reuse it.
  buildBridges(level) {
    const wood = [],
      spectral = [],
      parts = [];
    level.bridges
      .filter((bridge) => bridge.color === undefined)
      .forEach((bridge) => {
        const mesh = wood;
        const from = mesh.length;
        const x = bridge.x,
          z = bridge.z,
          seed = bridge.x * 31 + bridge.z * 17;
        // A heavy plank bridge: thick crosswise oak boards on two deep stringers that hang
        // below the deck, darker than crate wood, with iron straps riveted across both ends.
        for (const side of [-1, 1]) {
          bridgeOakPlank(
            mesh,
            [x + side * 0.36, -0.17, z],
            [0.16, 0.3, 0.98],
            OAK_FRAME.map((value) => value * 0.46),
            seed + side,
            0.02,
          );
          // Iron caps on the stringer ends, where they rest on the banks.
          for (const end of [-1, 1])
            box(
              mesh,
              [x + side * 0.36, -0.17, z + end * 0.47],
              [0.18, 0.32, 0.05],
              [0.15, 0.13, 0.11],
              0.012,
              12,
              1,
            );
        }
        for (let n = 0; n < 5; n++) {
          const boardZ = z + (n - 2) * 0.19,
            brightness = 0.52 + ((n * 3 + seed) % 5) * 0.04;
          bridgeOakPlank(
            mesh,
            [x, -0.055 + (n % 3) * 0.003, boardZ],
            [0.9, 0.11, 0.172],
            OAK_WOOD.map((value) => value * brightness),
            seed + n + 5,
            0.016,
          );
        }
        for (const end of [-1, 1]) {
          const strapZ = z + end * 0.38;
          box(mesh, [x, 0.006, strapZ], [0.92, 0.018, 0.07], [0.17, 0.15, 0.13], 0.006, 12, 1);
          for (const across of [-0.36, -0.12, 0.12, 0.36])
            box(
              mesh,
              [x + across, 0.018, strapZ],
              [0.035, 0.016, 0.035],
              [0.55, 0.42, 0.25],
              0.012,
              12,
              2,
            );
        }
        parts.push({ bridge: level.bridges.indexOf(bridge), from, to: mesh.length });
      });
    // Spectral bridges also carry opaque pieces in the wood buffer: the glowing rune of their
    // colour (as on the finish plates) and bronze caps on the slab's corners.
    level.bridges
      .filter((bridge) => bridge.color !== undefined)
      .forEach((bridge) => {
        const from = wood.length,
          tint = runeTints[bridge.color] || runeTints[1];
        goalRune(wood, [bridge.x, 0.004, bridge.z], bridge.color, tint, 33);
        for (const sx of [-1, 1])
          for (const sz of [-1, 1])
            box(
              wood,
              [bridge.x + sx * 0.44, -0.1, bridge.z + sz * 0.455],
              [0.09, 0.22, 0.08],
              [0.4, 0.25, 0.12],
              0.02,
              12,
              2,
            );
        parts.push({ bridge: level.bridges.indexOf(bridge), from, to: wood.length });
      });
    level.bridges
      .filter((bridge) => bridge.color !== undefined)
      .forEach((bridge) => {
        const tint = phaseTints[bridge.color ?? 1] || phaseTints[1],
          from = spectral.length;
        // A thick crystal slab; its rune and bronze corner caps are opaque (below).
        box(
          spectral,
          [bridge.x, -0.1, bridge.z],
          [0.94, 0.2, 0.96],
          tint.map((v) => v * 1.25),
          0.035,
          16,
          3,
          { crisp: true },
        );
        parts.push({
          bridge: level.bridges.indexOf(bridge),
          from: wood.length + from,
          to: wood.length + spectral.length,
        });
      });
    this.bridgeLocal = new Float32Array(wood.concat(spectral));
    this.bridgeData = this.bridgeLocal.slice();
    this.bridgeParts = parts;
    this.bridgeDraw = { opaqueCount: wood.length / 12, spectralCount: spectral.length / 12 };
    this.bridgeProgress = [];
    if (this.bridgeData.byteLength > this.bridgeBuffer.size) {
      this.bridgeBuffer.destroy();
      this.bridgeBuffer = this.device.createBuffer({
        size: Math.ceil(this.bridgeData.byteLength / 65536) * 65536,
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });
    }
  },
  bridges(level, layout) {
    const key = level.bridges.map((b) => [b.x, b.y || 0, b.z, b.color].join(':')).join('|');
    if (this.bridgeMeshKey !== key) {
      this.buildBridges(level);
      this.bridgeMeshKey = key;
    }
    // Rotate and upload only while some deck is moving. During the level assembly each bridge
    // is lowered into place in its landing slot, like the buttons (hidden before it).
    const progress = level.bridges.map((b) => b.progress ?? (level.world.soft ? 0 : 1)),
      drops = level.bridges.map((_, i) =>
        level.assembly && layout
          ? (assemblyDropOffset(level.assembly, layout.bridges + i, layout.count) ?? -100)
          : 0,
      );
    if (
      progress.every((p, i) => p === this.bridgeProgress[i]) &&
      drops.every((d, i) => d === this.bridgeDrops?.[i])
    )
      return this.bridgeDraw;
    this.bridgeProgress = progress;
    this.bridgeDrops = drops;
    for (const part of this.bridgeParts) {
      const deck = this.bridgeData.subarray(part.from, part.to);
      deck.set(this.bridgeLocal.subarray(part.from, part.to));
      rotateBridgeMesh(deck, 0, level.bridges[part.bridge], progress[part.bridge]);
      if (drops[part.bridge])
        for (let k = 1; k < deck.length; k += 12) deck[k] += drops[part.bridge];
    }
    if (this.bridgeData.length)
      this.device.queue.writeBuffer(this.bridgeBuffer, 0, this.bridgeData);
    return this.bridgeDraw;
  },
};
