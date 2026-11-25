import { segmentBox, bodyBox } from './combat.js';
import { LEVEL_BEAM_FADE } from './beam-reach.js';

// Beam palette indices (renderer/geometry/mobs.js beamColors) per trigger group.
export const groupBeamColor = { green: 0, blue: 1, red: 2, violet: 3, amber: 4, dark: 5 };

// A slow ping-pong with zero velocity and acceleration at both turning points.
// Pure arithmetic keeps the hovering eye and its trigger ray identical in lockstep.
export function beholderBob(b, time = 0) {
  const phase = (((time / 6.8 + b.x * 0.071 + b.z * 0.113) % 1) + 1) % 1,
    t = phase < 0.5 ? phase * 2 : (1 - phase) * 2;
  return 0.12 * t * t * t * (t * (t * 6 - 15) + 10);
}
export function beholderOrigin(b, base = 0, time = 0) {
  return [b.x, (b.y ?? base) + 0.58 + beholderBob(b, time), b.z];
}

// Past the last level cell in its row, the gaze fades out over this many empty cells.
export const BEHOLDER_SIGHT_FADE = LEVEL_BEAM_FADE;

// Stationary, harmless sight triggers. Rendering and activation share the same raycast.
export function install(World) {
  Object.assign(World.prototype, {
    beholderOrigin(b) {
      return beholderOrigin(b, this.heightAt(b.x, b.z) ?? 0, this.featureTime || 0);
    },
    // Distance from the eye to the far edge of the level along its gaze row, plus the fade.
    beholderReach(b) {
      const dx = b.dx ?? 0,
        dz = b.dz ?? 1,
        cache = (this._beholderReach ??= new Map()),
        key = `${b.x},${b.z},${dx},${dz}`;
      if (cache.has(key)) return cache.get(key);
      let edge = 0.5;
      const consider = (x, z) => {
        if (dx ? z === b.z : x === b.x)
          edge = Math.max(edge, dx * (x - b.x) + dz * (z - b.z) + 0.5);
      };
      for (const p of this.blocks || []) consider(p.x, p.z);
      for (const cell of this.floor || []) consider(...cell.split(',').map(Number));
      const reach = edge + BEHOLDER_SIGHT_FADE;
      cache.set(key, reach);
      return reach;
    },
    beholderSight(b, bodies = this.bodies || [], soft = this.soft) {
      const dx = b.dx ?? 0,
        dz = b.dz ?? 1,
        y = this.beholderOrigin(b)[1],
        from = [b.x + dx * 0.44, y, b.z + dz * 0.44],
        reach = this.beholderReach(b) - 0.44,
        end = [from[0] + dx * reach, y, from[2] + dz * reach];
      let nearest = 1,
        hit = -1;
      for (const box of this.collisionBoxes()) {
        // As with drone beams, the open bars of a grate do not stop sight.
        if (box.kind === 'grate') continue;
        const t = segmentBox(from, end, {
          min: [box.x - (box.halfX ?? box.half), box.minY, box.z - (box.halfZ ?? box.half)],
          max: [box.x + (box.halfX ?? box.half), box.maxY, box.z + (box.halfZ ?? box.half)],
        });
        if (t !== null && t < nearest) nearest = t;
      }
      for (let i = 0; i < bodies.length; i++) {
        const p = bodies[i];
        if (p.state === 'dead') continue;
        const t = segmentBox(from, end, bodyBox(p, soft));
        if (t !== null && t < nearest) {
          nearest = t;
          hit = i;
        }
      }
      const player = bodies[hit];
      return {
        from,
        to: from.map((v, k) => v + (end[k] - v) * nearest),
        hit,
        detected:
          !!player && player.kind !== 'crate' && (!player.state || player.state === 'alive'),
        dashed: true,
        // The unobstructed length; the renderer fades the last BEHOLDER_SIGHT_FADE cells of it.
        reach,
        color: groupBeamColor[b.color] ?? 2,
      };
    },
    // A beholder bound to a sleep group closes its eyes while that group is active: no gaze,
    // no detection. Resolving that group may reach other beholders; `asleep` breaks cycles.
    beholderAsleep(b, bodies = this.bodies || [], asleep = new Set()) {
      if (!b.sleep) return false;
      asleep.add(b);
      const result = this.active(this.triggerIndex(b.sleep), bodies, new Map(), asleep);
      asleep.delete(b);
      return result;
    },
    traceBeholders(bodies = this.bodies || [], soft = this.soft) {
      return this.beholders.map((b, i) => {
        const sight = this.beholderSight(b, bodies, soft);
        return this.beholderAsleep(b, bodies)
          ? { ...sight, beholder: i, asleep: true, detected: false, hit: -1 }
          : { ...sight, beholder: i };
      });
    },
  });
}
