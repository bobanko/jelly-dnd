import { bridgePose } from '../world/level-features.js';
import { PORTAL_LIMIT, DUST_MOTES } from './layout.js';
import { dot, cross, normalize } from './math.js';
import { box, lowSphere, sphere, rod } from './mesh.js';
import { beamColors } from './geometry/mobs.js';
import { phaseTints, portalRing } from './geometry/mechanisms.js';
import { jellySkullMesh, jellyBoneGeometry } from './geometry/skull.js';
import { CHUNK_MELT, JELLY_REMAINS_FADE } from '../game/game-effects.js';

const boneMesh = [];
// The player skin materials in the shader's order (see customSkinFS).
const SKIN_MATERIALS = ['jelly', 'plastic', 'metal', 'wood', 'stone', 'cmyk'];
// Debris of a skin other than gel: opaque, drawn with chunkSolidFS (material 50 + slot).
const SOLID_CHUNK = 50,
  // Gel debris of the prism skin (material 45 + slot) next to plain jelly (40 + slot).
  PRISM_CHUNK = 45;
jellyBoneGeometry(boneMesh, [0, 0, 0], 0, lowSphere);

function boneRotation(part) {
  const cy = Math.cos(part.yaw),
    sy = Math.sin(part.yaw),
    cr = Math.cos(part.roll),
    sr = Math.sin(part.roll);
  return [cy * cr, -cy * sr, sy, sr, cr, 0, -sy * cr, sy * sr, cy];
}

function drawJellyRemains(mesh, part) {
  const geometry = part.skull ? jellySkullMesh() : boneMesh,
    [x, y, z] = part.position,
    r = part.rotation ?? boneRotation(part),
    t = Math.min(1, Math.max(0, 1 - (part.life - part.age) / JELLY_REMAINS_FADE)),
    opacity = 1 - t * t * (3 - 2 * t);
  for (let k = 0; k < geometry.length; k += 12) {
    const px = geometry[k],
      py = geometry[k + 1],
      pz = geometry[k + 2],
      nx = geometry[k + 3],
      ny = geometry[k + 4],
      nz = geometry[k + 5];
    mesh.push(
      x + r[0] * px + r[1] * py + r[2] * pz,
      y + r[3] * px + r[4] * py + r[5] * pz,
      z + r[6] * px + r[7] * py + r[8] * pz,
      r[0] * nx + r[1] * ny + r[2] * nz,
      r[3] * nx + r[4] * ny + r[5] * nz,
      r[6] * nx + r[7] * ny + r[8] * nz,
      geometry[k + 6],
      geometry[k + 7],
      geometry[k + 8],
      geometry[k + 9],
      opacity,
      0,
    );
  }
}

export const effectsMethods = {
  effects(system, view) {
    this.remainsCount = this.gelCount = this.solidChunkCount = 0;
    if (
      !system ||
      (!system.particles.length &&
        !system.rings.length &&
        !system.bones?.length &&
        !system.jellyRemains?.length &&
        !system.chunks?.length)
    )
      return 0;
    // Jelly pieces go to `gel`, drawn after the rest with the jellies' own skin (chunkGel).
    const across = normalize(Math.abs(view[1]) > 0.99 ? [1, 0, 0] : cross([0, 1, 0], view)),
      up = normalize(cross(view, across)),
      mesh = [],
      gel = [],
      solid = [],
      // Only the first player wears a skin (see renderer.js).
      skinOf = (item) => (item.owner === 0 && this.playerSkin ? this.playerSkin.material : 'jelly'),
      items = [
        ...(system?.particles || []),
        ...(system?.rings || []),
        ...(system?.bones || []),
        ...(system?.chunks || []),
      ].sort((a, b) => dot(a.position || a.center, view) - dot(b.position || b.center, view));
    for (const part of system.jellyRemains || []) drawJellyRemains(mesh, part);
    this.remainsCount = mesh.length / 12;
    for (const item of items) {
      // Wisp sparks wait unseen at the entrance until their turn to leave.
      if (item.kind === 'wisp' && item.age < item.lag) continue;
      // Beholder punctuation and sleep Zs are drawn as DOM glyphs (see game/beholder-glyphs.js).
      if (item.kind === 'alert' || item.kind === 'question' || item.kind === 'snore') continue;
      const t = item.age / item.life,
        fade =
          item.kind === 'bone'
            ? 1
            : item.kind === 'chunk'
              ? 1 - Math.max(0, (item.age - item.life) / CHUNK_MELT + 1)
              : 1 - t * t * (3 - 2 * t),
        from = mesh.length,
        skin = item.slot === undefined ? 'jelly' : skinOf(item),
        rigid = skin !== 'jelly' && skin !== 'cmyk';
      if (item.kind === 'chunk' && item.piece && (skin !== 'jelly' || item.shape !== 'cube')) {
        // A piece of the figure itself. Gel still wobbles and melts as below; a rigid skin
        // holds its form and shrinks away at the end.
        const melt = 1 - fade,
          wobble = rigid
            ? 0
            : item.squash * Math.exp(-item.squashAge * 7) * Math.cos(item.squashAge * 24),
          up = rigid ? fade : (1 - wobble) * (1 - 0.7 * melt),
          wide = rigid ? fade : (1 + wobble * 0.5) * (1 + 0.35 * melt),
          r = item.rotation,
          bottom =
            Math.abs(r[3]) * item.half[0] +
            Math.abs(r[4]) * item.half[1] +
            Math.abs(r[5]) * item.half[2],
          scale = [wide, up, wide],
          { mesh: shape, offset, rest } = item.piece,
          target = rigid ? solid : mesh;
        for (let k = 0; k < shape.length; k += 6) {
          const p = [0, 1, 2].map((a) => shape[k + a] + offset[a]),
            n = [shape[k + 3], shape[k + 4], shape[k + 5]],
            place = [0, 0, 0],
            normal = [0, 0, 0];
          for (let axis = 0; axis < 3; axis++) {
            const turned = r[axis * 3] * p[0] + r[axis * 3 + 1] * p[1] + r[axis * 3 + 2] * p[2];
            place[axis] =
              item.position[axis] + (axis === 1 ? (turned + bottom) * up - bottom : turned * wide);
            normal[axis] =
              (r[axis * 3] * n[0] + r[axis * 3 + 1] * n[1] + r[axis * 3 + 2] * n[2]) /
              Math.max(scale[axis], 0.05);
          }
          const length = Math.hypot(...normal) || 1;
          target.push(...place, ...normal.map((v) => v / length));
          if (rigid)
            // Where the point sat in the body's rest frame, so grain and pips run on.
            target.push(
              rest[0] + shape[k],
              rest[1] + shape[k + 1],
              rest[2] + shape[k + 2],
              SOLID_CHUNK + item.slot,
              item.shape === 'cube' ? 1 : 0,
              SKIN_MATERIALS.indexOf(skin),
            );
          else target.push(...item.color, 0, 0, 0);
        }
        if (rigid) continue;
      } else if ((item.kind === 'jelly' || item.kind === 'chunk') && rigid) {
        // Splash droplets of a rigid skin are crumbs of it, tumbling about two axes.
        const size = (item.size ?? Math.min(...item.half)) * (0.4 + 0.6 * fade),
          a = (item.phase ?? 0) + item.age * (item.spin ?? 0),
          b = (item.phase ?? 0) * 1.7 + item.age * (item.spin ?? 0) * 0.6,
          rotation = [
            [Math.cos(b), Math.sin(a) * Math.sin(b), Math.cos(a) * Math.sin(b)],
            [0, Math.cos(a), -Math.sin(a)],
            [-Math.sin(b), Math.sin(a) * Math.cos(b), Math.cos(a) * Math.cos(b)],
          ],
          crumb = [];
        box(crumb, [0, 0, 0], [size, size * 0.8, size], item.color, size * 0.15, 0, 1);
        for (let k = 0; k < crumb.length; k += 12) {
          const p = crumb.slice(k, k + 3),
            n = crumb.slice(k + 3, k + 6);
          for (const [v, offset] of [
            [p, 1],
            [n, 0],
          ])
            for (let axis = 0; axis < 3; axis++)
              solid.push(
                item.position[axis] * offset +
                  rotation[axis][0] * v[0] +
                  rotation[axis][1] * v[1] +
                  rotation[axis][2] * v[2],
              );
          solid.push(
            ...p.map((v, axis) => v + (item.phase ?? 0) * (axis + 1) * 0.13),
            SOLID_CHUNK + item.slot,
            0,
            SKIN_MATERIALS.indexOf(skin),
          );
        }
        continue;
      } else if (item.kind === 'chunk') {
        // A broken-off piece of jelly: it wobbles flat after a landing and slumps into a
        // puddle as it melts, both about its lowest point.
        const melt = 1 - fade,
          wobble = item.squash * Math.exp(-item.squashAge * 7) * Math.cos(item.squashAge * 24),
          up = (1 - wobble) * (1 - 0.7 * melt),
          wide = (1 + wobble * 0.5) * (1 + 0.35 * melt),
          r = item.rotation,
          bottom =
            Math.abs(r[3]) * item.half[0] +
            Math.abs(r[4]) * item.half[1] +
            Math.abs(r[5]) * item.half[2],
          scale = [wide, up, wide];
        box(
          mesh,
          [0, 0, 0],
          item.half.map((v) => v * 2),
          item.color,
          Math.min(...item.half) * 0.55,
          6,
          3,
        );
        for (let k = from; k < mesh.length; k += 12) {
          const p = mesh.slice(k, k + 3),
            // Faces bulge slightly, like the gel, so a glint is a spot, not a whole face.
            n = mesh.slice(k + 3, k + 6).map((v, axis) => v + (p[axis] / item.half[axis]) * 0.3);
          for (let axis = 0; axis < 3; axis++) {
            const turned = r[axis * 3] * p[0] + r[axis * 3 + 1] * p[1] + r[axis * 3 + 2] * p[2];
            mesh[k + axis] =
              item.position[axis] + (axis === 1 ? (turned + bottom) * up - bottom : turned * wide);
            mesh[k + 3 + axis] =
              (r[axis * 3] * n[0] + r[axis * 3 + 1] * n[1] + r[axis * 3 + 2] * n[2]) / scale[axis];
          }
          const length = Math.hypot(mesh[k + 3], mesh[k + 4], mesh[k + 5]) || 1;
          for (let axis = 3; axis < 6; axis++) mesh[k + axis] /= length;
        }
      } else if (item.kind === 'spark') {
        rod(
          mesh,
          item.position.map((v, k) => v - item.velocity[k] * 0.035),
          item.position,
          item.size * (0.5 + fade * 0.5),
          item.color,
          7,
        );
      } else if (item.kind === 'sweat') {
        // A cartoon teardrop: a round, glossy bulb flattened against the face, and a smaller
        // bead above it for the point.
        const size = item.size * (0.85 + 0.15 * fade),
          [across, up, out] = item.basis || [
            [1, 0, 0],
            [0, 1, 0],
            [0, 0, 1],
          ];
        sphere(mesh, item.position, [size, size * 1.15, size * 0.55], item.color, 6, [
          across,
          up,
          out,
        ]);
        sphere(
          mesh,
          item.position.map((v, k) => v + up[k] * size * 1.05),
          [size * 0.45, size * 0.6, size * 0.3],
          item.color,
          6,
          [across, up, out],
        );
      } else if (item.cube) {
        // A mini jelly cube: rounded, translucent and tumbling about two axes.
        const size = item.size * (0.7 + 0.3 * fade),
          a = item.phase + item.age * item.spin,
          b = item.phase * 1.7 + item.age * item.spin * 0.6,
          ca = Math.cos(a),
          sa = Math.sin(a),
          cb = Math.cos(b),
          sb = Math.sin(b),
          rotation = [
            [cb, sa * sb, ca * sb],
            [0, ca, -sa],
            [-sb, sa * cb, ca * cb],
          ];
        box(mesh, [0, 0, 0], [size, size, size], item.color, size * 0.3, 6, 2);
        for (let k = from; k < mesh.length; k += 12)
          for (const offset of [0, 3]) {
            const p = mesh.slice(k + offset, k + offset + 3);
            for (let axis = 0; axis < 3; axis++)
              mesh[k + offset + axis] =
                (offset ? 0 : item.position[axis]) +
                rotation[axis][0] * p[0] +
                rotation[axis][1] * p[1] +
                rotation[axis][2] * p[2];
          }
      } else if (item.position) {
        const a = item.phase + Math.min(item.age, 0.8) * 8,
          c = Math.cos(a),
          s = Math.sin(a),
          dust = item.kind === 'dust',
          // Dust puffs swell as they thin out; other particles shrink as they fade.
          size = item.size * (dust ? 0.5 + t * 1.4 : 0.65 + 0.35 * fade),
          jelly = item.kind === 'jelly',
          bone = item.kind === 'bone',
          wood = item.kind === 'wood',
          wobble = 1 + Math.sin(a * 1.8) * 0.22;
        sphere(
          mesh,
          item.position,
          bone
            ? item.skull
              ? [size, size * 1.1, size]
              : [size * 0.4, size * 1.6, size * 0.4]
            : wood
              ? [size * 0.4, size * 1.8, size * 0.3]
              : [size * wobble, size / (wobble * (jelly ? 1.3 : 1)), size],
          item.color,
          bone || wood || dust ? 15 : jelly ? 6 : 7,
          [
            [c, s, 0],
            [-s, c, 0],
            [0, 0, 1],
          ],
        );
        if (bone && item.skull)
          for (const side of [-1, 1])
            sphere(
              mesh,
              [
                item.position[0] + side * size * 0.4,
                item.position[1] + size * 0.12,
                item.position[2] + size * 0.9,
              ],
              [size * 0.27, size * 0.31, size * 0.1],
              [0.02, 0.018, 0.014],
              15,
            );
      } else {
        const [x, y, z] = item.center;
        portalRing(mesh, x, y + 0.075 + t * 0.09, z, item.color);
        // An expanding horizontal shock ring and a brief, translucent volume flash.
        for (let k = from; k < mesh.length; k += 12) {
          mesh[k] = x + (mesh[k] - x) * (1 + t * 2.5);
          mesh[k + 2] = z + (mesh[k + 2] - z) * (1 + t * 2.5);
        }
        const flash = Math.max(0, 1 - t * 3);
        if (flash > 0)
          sphere(mesh, [x, y + 0.36, z], [0.35 * flash, 0.48 * flash, 0.35 * flash], item.color, 7);
      }
      if ((item.kind === 'chunk' || item.kind === 'jelly') && item.slot !== undefined) {
        const piece = mesh.splice(from),
          depth = item.half
            ? ((item.half[0] + item.half[1] + item.half[2]) * 2) / 3
            : item.size * 3;
        for (let k = 0; k < piece.length; k += 12) {
          piece[k + 9] = (skin === 'cmyk' ? PRISM_CHUNK : 40) + item.slot;
          piece[k + 10] = fade;
          piece[k + 11] = depth;
        }
        for (const value of piece) gel.push(value);
        continue;
      }
      // Bones, splinters and dust are lit like the scene (material 15); dust stays see-through.
      for (let k = from; k < mesh.length; k += 12) {
        mesh[k + 9] =
          item.kind === 'bone' || item.kind === 'wood' || item.kind === 'dust'
            ? 15
            : item.kind === 'jelly' || item.kind === 'sweat'
              ? 6
              : 7;
        mesh[k + 10] =
          fade *
          (item.kind === 'bone'
            ? 1
            : item.kind === 'dust'
              ? 0.38
              : item.kind === 'sweat'
                ? 0.92
                : item.cube
                  ? 0.72
                  : item.position
                    ? 0.85
                    : 0.45);
        mesh[k + 11] = 0;
      }
    }
    // Rigid debris goes right after the remains, drawn with them in the opaque pass.
    this.solidChunkCount = solid.length / 12;
    this.gelCount = gel.length / 12;
    const total = mesh.length + solid.length + gel.length;
    if (!total) return 0;
    const data = new Float32Array(total),
      remains = this.remainsCount * 12;
    data.set(mesh.slice(0, remains));
    data.set(solid, remains);
    data.set(mesh.slice(remains), remains + solid.length);
    data.set(gel, mesh.length + solid.length);
    // Concurrent bursts can exceed the usual upload size, especially with detailed skulls.
    if (data.byteLength > this.effectBuffer?.size) {
      const previous = this.effectBuffer;
      this.effectBuffer = this.device.createBuffer({
        size: data.byteLength,
        usage: previous.usage,
      });
      previous.destroy();
    }
    this.device.queue.writeBuffer(this.effectBuffer, 0, data);
    return total / 12;
  },
  updateRunes(system, level) {
    const runes = [...(system?.runes || [])];
    for (const bridge of level.bridges.filter((p) => p.color !== undefined)) {
      const progress = bridge.progress ?? (level.world.soft ? 0 : 1),
        pose = bridgePose(bridge, progress),
        color = phaseTints[bridge.color ?? 1] || phaseTints[1];
      for (let i = 0; i < 3; i++) {
        const phase =
          ((level.world.featureTime || 0) * 0.22 + i / 3 + bridge.x * 0.071 + bridge.z * 0.037) % 1;
        runes.push({
          position: [
            bridge.x + (i - 1) * 0.25,
            pose.center[1] + 0.18 + phase * 0.72,
            pose.center[2],
          ],
          size: 0.11 + phase * 0.035,
          color,
          glyph: bridge.color,
          opacity: (0.24 + progress * 0.56) * Math.sin(phase * Math.PI),
          phase: i,
          spectral: true,
        });
      }
    }
    const count = Math.min(32, runes.length),
      data = this.runeData;
    for (let i = 0; i < count; i++) {
      const p = runes[i],
        k = i * 12,
        t = p.age / p.life,
        enter = Math.min(1, p.age / 0.18),
        end = Math.max(0, Math.min(1, (1 - t) / 0.4)),
        opacity = p.spectral
          ? p.opacity
          : enter * enter * (3 - 2 * enter) * end * end * (3 - 2 * end) * 0.8;
      data[k] = p.position[0];
      data[k + 1] = p.position[1];
      data[k + 2] = p.position[2];
      data[k + 3] = p.size;
      data[k + 4] = p.color[0];
      data[k + 5] = p.color[1];
      data[k + 6] = p.color[2];
      data[k + 7] = opacity;
      data[k + 8] = p.glyph;
      data[k + 9] = Math.sin(p.phase + (p.age || 0) * 0.9) * 0.12;
      data[k + 10] = data[k + 11] = 0;
    }
    if (count) this.device.queue.writeBuffer(this.runeBuffer, 0, data.buffer, 0, count * 48);
    this.runeCount = count;
  },
  updateBeams(level) {
    const sight = new Map(),
      beams = [
        ...(level.world.droneBeams || []),
        ...(level.effects?.lasers || []).filter((b) => {
          const drone = level.world.drones?.[b.drone];
          return !drone || level.world.droneBeamEnabled(drone, undefined, sight);
        }),
        // A sleeping beholder's eyes are shut: no gaze.
        ...(level.world.beholderBeams || []).filter((b) => !b.asleep),
      ]
        .filter((b) => Math.hypot(...b.to.map((v, k) => v - b.from[k])) > 0.001)
        .slice(0, 24);
    this.beamCount = beams.length;
    beams.forEach((b, i) => {
      const k = i * 12;
      this.beamData.set(
        [
          ...b.from,
          // Positive: dashed gaze + reach. Negative: crystal beam fade reach. Zero: legacy laser.
          b.dashed ? 1 + (b.reach ?? 0) : b.reach ? -b.reach : 0,
          ...b.to,
          b.dashed
            ? (this.beholderAnimation?.states[b.beholder]?.awake ?? Number(!!b.detected))
            : b.impact
              ? 1
              : 0,
          ...beamColors[b.color],
          b.life ? Math.max(0, 1 - b.age / b.life) : 1,
        ],
        k,
      );
    });
    if (beams.length)
      this.device.queue.writeBuffer(this.beamBuffer, 0, this.beamData.buffer, 0, beams.length * 48);
  },
  // Motes fill the air around the whole level, past its edges, not only above its floor.
  buildDust(world) {
    const blocks = world.blocks || [],
      cells = blocks.length
        ? blocks
        : [...world.floor].map((key) => {
            const [x, z] = key.split(',').map(Number);
            return { x, y: world.heightAt(x, z) ?? 0, z };
          }),
      solid = new Set(blocks.map((b) => `${b.x},${b.y},${b.z}`));
    this.dustCount = cells.length ? DUST_MOTES : 0;
    if (!cells.length) return;
    const margin = 4,
      bounds = cells.reduce(
        (r, c) => ({
          minX: Math.min(r.minX, c.x),
          maxX: Math.max(r.maxX, c.x),
          minY: Math.min(r.minY, c.y),
          maxY: Math.max(r.maxY, c.y),
          minZ: Math.min(r.minZ, c.z),
          maxZ: Math.max(r.maxZ, c.z),
        }),
        {
          minX: Infinity,
          maxX: -Infinity,
          minY: Infinity,
          maxY: -Infinity,
          minZ: Infinity,
          maxZ: -Infinity,
        },
      );
    let seed = 41;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < this.dustData.length / 4; i++) {
      let x, y, z;
      // Motes inside masonry would only be hidden by the depth test.
      do {
        x = bounds.minX - margin + random() * (bounds.maxX - bounds.minX + margin * 2);
        y = bounds.minY - 1 + random() * (bounds.maxY - bounds.minY + 5);
        z = bounds.minZ - margin + random() * (bounds.maxZ - bounds.minZ + margin * 2);
      } while (solid.has(`${Math.round(x)},${Math.ceil(y)},${Math.round(z)}`));
      this.dustData.set([x, y, z, random() * Math.PI * 2], i * 4);
    }
    this.device.queue.writeBuffer(this.dustBuffer, 0, this.dustData);
  },
  drawEffects(pass, level, effectCount) {
    pass.setBindGroup(0, this.sceneGroup);
    pass.setBindGroup(1, this.skinGroups[0]);
    const visibleDust = Math.min(
      this.dustData.length / 4,
      Math.round(this.dustCount * this.dustDensity),
    );
    if (this.dust && visibleDust) {
      pass.setPipeline(this.dustPipeline);
      pass.setVertexBuffer(0, this.dustBuffer);
      pass.draw(6, visibleDust);
    }
    // Particles and rings show during the level assembly too: jellies are summoned and crates
    // teleported in with them. Runes and beams wait until the level has formed.
    if (effectCount) {
      const gel = this.gelCount || 0,
        first = effectCount - gel;
      pass.setVertexBuffer(0, this.effectBuffer);
      // Remains and rigid debris went with the opaque pass.
      const start = this.remainsCount + (this.solidChunkCount || 0);
      if (first > start) {
        pass.setPipeline(this.effectPipeline);
        pass.draw(first - start, 1, start);
      }
      if (gel) {
        pass.setPipeline(this.chunkTintPipeline);
        pass.draw(gel, 1, first);
        pass.setPipeline(this.chunkGlowPipeline);
        pass.draw(gel, 1, first);
      }
    }
    if (this.keyCount) {
      pass.setPipeline(this.floorKeyHiddenPipeline);
      pass.draw(6, this.keyCount);
      pass.setPipeline(this.floorKeyPipeline);
      pass.draw(6, this.keyCount);
    }
    if (level.assembly) return;
    if (this.runeCount) {
      pass.setPipeline(this.runePipeline);
      pass.setVertexBuffer(0, this.portalHaloBuffer);
      pass.setVertexBuffer(1, this.runeBuffer);
      pass.draw(6, this.runeCount);
    }
    if (this.beamCount) {
      pass.setPipeline(this.beamPipeline);
      pass.setVertexBuffer(0, this.beamBuffer);
      pass.draw(12, this.beamCount);
    }
    const count = Math.min(PORTAL_LIMIT, level.world.portals.length);
    if (count) {
      pass.setPipeline(this.portalHaloPipeline);
      pass.setVertexBuffer(0, this.portalHaloBuffer);
      pass.draw(6, count);
      pass.setPipeline(this.portalRingPipeline);
      pass.setVertexBuffer(0, this.portalRingBuffer);
      pass.draw(this.portalRingCount, count * 3);
    }
    if (level.goals.length) {
      pass.setVertexBuffer(0, this.portalHaloBuffer);
      pass.setPipeline(this.goalGlowPipeline);
      pass.draw(6, Math.min(5, level.goals.length));
      if (this.goalSealVisibility > 0.001) {
        pass.setPipeline(this.goalSealPipeline);
        pass.draw(6, Math.min(5, level.goals.length));
      }
      if (this.goalWinGlow > 0.001) {
        pass.setPipeline(this.goalBeamPipeline);
        pass.draw(6, Math.min(5, level.goals.length));
      }
    }
  },
  updatePortalVisuals(level, players, dt) {
    this.portalVisuals ??= new Map();
    const keys = new Set(),
      elapsed = Math.max(0, Math.min(0.1, dt)),
      blend = 1 - Math.exp(-8 * elapsed),
      chargeBlend = 1 - Math.exp(-12 * elapsed),
      bodies = level.bodies || [...players, ...(level.crates || [])];
    this.portalStates = level.world.portals.slice(0, PORTAL_LIMIT).map((p, i) => {
      const key = `${p.color}:${p.x}:${p.y ?? level.world.heightAt(p.x, p.z) ?? 0}:${p.z}`,
        active = level.world.portalInactive(p, bodies) ? 0 : 1,
        charge = active ? level.world.portalCharge(p, bodies, true) : 0;
      keys.add(key);
      let state = this.portalVisuals.get(key);
      if (!state) {
        state = { active, charge, phase: 0, offset: i * 0.23 };
        this.portalVisuals.set(key, state);
      }
      if (level.reducedMotion) {
        state.active = active;
        state.charge = charge;
      } else {
        // Integrate the eased speed: changing modes never replaces time*speed and
        // therefore cannot jump the vortex phase, including halfway reversals.
        const activeTime = active * elapsed + ((state.active - active) * blend) / 8;
        state.phase = (state.phase + 0.35 * elapsed + 2.65 * activeTime) % (Math.PI * 2);
        state.active += (active - state.active) * blend;
        state.charge += (charge - state.charge) * chargeBlend;
      }
      return state;
    });
    for (const key of this.portalVisuals.keys()) if (!keys.has(key)) this.portalVisuals.delete(key);
  },
};
