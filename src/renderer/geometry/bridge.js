import { box, lowSphere, sphere, BARREL_HOOP_ROWS } from '../mesh.js';
import { OAK_WOOD, OAK_FRAME, bridgeOakPlank } from './wood.js';
import { bridgePose } from '../../world/level-features.js';

// Reuse the barrel's painted forged iron: dark faces, mottled patina and worn edges.
const IRON = [1.12, 1.02, 0.88];
function iron(mesh, center, size, tint = IRON, bevel = 0.004) {
  box(mesh, center, size, tint, bevel, 31, 3, { crisp: true });
}
function rivet(mesh, center, axis, sign = 1) {
  const from = mesh.length,
    size = [0.021, 0.021, 0.021];
  size[axis] = 0.009;
  sphere(mesh, center, size, [2.1, 1.8, 1.35], 31, null, lowSphere);
  // Sample plain iron, away from the painted rivets and chipped borders of the strip.
  for (let k = from; k < mesh.length; k += 12) {
    mesh[k + 10] = 0.35;
    mesh[k + 11] = (BARREL_HOOP_ROWS[0] + BARREL_HOOP_ROWS[1]) / 2;
    const light = 0.8 + Math.max(0, mesh[k + 3 + axis] * sign) * 0.2;
    for (let c = 0; c < 3; c++) mesh[k + 6 + c] *= light;
  }
}

// A faceted horizontal pin, with its painted iron attached to the cylinder's local faces.
function axle(mesh, center, length, radius, tint = IRON) {
  const [v0, v1] = BARREL_HOOP_ROWS,
    vertex = (x, a, normal, cap = false) => [
      center[0] + x,
      center[1] + Math.cos(a) * radius,
      center[2] + Math.sin(a) * radius,
      ...normal,
      ...tint,
      31,
      cap ? 0.35 : 0.1 + (x / length + 0.5) * 0.58,
      cap ? (v0 + v1) / 2 : v0 + (a / (2 * Math.PI)) * (v1 - v0),
    ];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2,
      b = ((i + 1) / 12) * Math.PI * 2,
      n = [0, Math.cos((a + b) / 2), Math.sin((a + b) / 2)],
      p = vertex(-length / 2, a, n),
      q = vertex(-length / 2, b, n),
      r = vertex(length / 2, b, n),
      s = vertex(length / 2, a, n);
    mesh.push(...p, ...q, ...r, ...p, ...r, ...s);
    for (const side of [-1, 1]) {
      const normal = [side, 0, 0],
        x = (side * length) / 2;
      mesh.push(
        center[0] + x,
        center[1],
        center[2],
        ...normal,
        ...tint,
        31,
        0.35,
        (v0 + v1) / 2,
        ...vertex(x, side > 0 ? a : b, normal, true),
        ...vertex(x, side > 0 ? b : a, normal, true),
      );
    }
  }
}

export function fitBridgeDeck(mesh, from, bridge) {
  // Leave clearance at both banks, including the rivets projecting beyond the end caps.
  for (let k = from; k < mesh.length; k += 12) {
    mesh[k + 2] = bridge.z + (mesh[k + 2] - bridge.z) * 0.94;
    mesh[k + 5] /= 0.94;
    const length = Math.hypot(mesh[k + 3], mesh[k + 4], mesh[k + 5]);
    for (let axis = 0; axis < 3; axis++) mesh[k + 3 + axis] /= length;
  }
}

export function bridgeKnuckles(mesh, bridge) {
  const { hinge } = bridgePose({ ...bridge, y: 0 }, 1);
  for (const side of [-1, 1]) axle(mesh, [bridge.x + side * 0.36, hinge[1], hinge[2]], 0.12, 0.035);
}

export function bridgeAnchors(mesh, bridge) {
  const { hinge } = bridgePose({ ...bridge, y: 0 }, 1);
  for (const side of [-1, 1]) {
    const x = bridge.x + side * 0.49;
    // The mounting foot rests on the bank; its cheek hangs beside the moving deck.
    iron(mesh, [x, 0.016, bridge.z - 0.565], [0.11, 0.032, 0.16]);
    iron(mesh, [x, -0.12, hinge[2]], [0.035, 0.28, 0.1]);
    rivet(mesh, [x, 0.034, bridge.z - 0.575], 1);
    axle(mesh, [x + side * 0.025, hinge[1], hinge[2]], 0.035, 0.039, [1.5, 1.3, 1.02]);
  }
  axle(mesh, hinge, 1.04, 0.025);
}

export function woodenBridge(mesh, x, z) {
  const from = mesh.length,
    seed = x * 31 + z * 17;
  for (const side of [-1, 1])
    bridgeOakPlank(
      mesh,
      [x + side * 0.36, -0.135, z],
      [0.16, 0.14, 0.98],
      OAK_FRAME.map((value) => value * 0.46),
      seed + side,
      0.012,
    );
  for (let n = 0; n < 5; n++) {
    const from = mesh.length,
      boardZ = z + (n - 2) * 0.19,
      brightness = 0.52 + ((n * 3 + seed) % 5) * 0.04,
      angle = Math.sin(seed * 1.7 + n * 4.1) * 0.012,
      c = Math.cos(angle),
      s = Math.sin(angle);
    bridgeOakPlank(
      mesh,
      [0, -0.058 + (n % 3) * 0.002, 0],
      [0.9 + Math.sin(seed + n * 2.3) * 0.012, 0.11, 0.168],
      OAK_WOOD.map((value) => value * brightness),
      seed + n + 5,
      0.008,
    );
    // A small in-plane turn leaves real, slightly uneven gaps. Rotate normals with the wood.
    for (let k = from; k < mesh.length; k += 12)
      for (const offset of [0, 3]) {
        const px = mesh[k + offset],
          pz = mesh[k + offset + 2];
        mesh[k + offset] = (offset ? 0 : x) + px * c - pz * s;
        mesh[k + offset + 2] = (offset ? 0 : boardZ) + px * s + pz * c;
      }
  }
  for (const side of [-1, 1]) {
    const capX = x + side * 0.36;
    // Each strap crosses all five boards and fastens them to the stringer underneath.
    iron(mesh, [capX, 0.012, z], [0.075, 0.024, 0.98]);
    for (const board of [-1, 0, 1]) rivet(mesh, [capX, 0.027, z + board * 0.19], 1);
    for (const end of [-1, 1]) {
      const capZ = z + end * 0.404;
      // Join the three plates edge to edge: overlapping flush faces flicker as the camera moves.
      // Both upright plates stop at the lid's underside; the side stops at the end plate's inside.
      iron(mesh, [capX, 0.025, capZ], [0.19, 0.036, 0.19]);
      iron(mesh, [capX, -0.101, z + end * 0.485], [0.19, 0.216, 0.028]);
      iron(mesh, [x + side * 0.441, -0.053, capZ - end * 0.014], [0.028, 0.12, 0.162]);
      rivet(mesh, [capX, 0.045, capZ], 1);
      rivet(mesh, [capX, -0.075, z + end * 0.501], 2, end);
      rivet(mesh, [x + side * 0.457, -0.052, capZ], 0, side);
    }
  }
  fitBridgeDeck(mesh, from, { z });
  bridgeKnuckles(mesh, { x, z });
}
