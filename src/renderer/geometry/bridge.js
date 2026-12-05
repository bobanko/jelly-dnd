import { box, lowSphere, sphere, BARREL_HOOP_ROWS } from '../mesh.js';
import { OAK_WOOD, OAK_FRAME, bridgeOakPlank } from './wood.js';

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

export function woodenBridge(mesh, x, z) {
  const seed = x * 31 + z * 17;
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
      // Broad corner plates fold down over both exposed faces and cap the stringer ends.
      iron(mesh, [capX, 0.025, capZ], [0.174, 0.036, 0.19]);
      iron(mesh, [capX, -0.083, z + end * 0.485], [0.174, 0.252, 0.028]);
      iron(mesh, [x + side * 0.441, -0.035, capZ], [0.028, 0.156, 0.19]);
      rivet(mesh, [capX, 0.045, capZ], 1);
      rivet(mesh, [capX, -0.075, z + end * 0.501], 2, end);
      rivet(mesh, [x + side * 0.457, -0.052, capZ], 0, side);
    }
  }
}
