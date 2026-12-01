// Key sets for jellies sharing one keyboard, by where they stand on screen when the level starts:
// the leftmost takes WASD, the rightmost the arrows, those between them TFGH (a little left of
// the middle) and IJKL (a little right). Key set numbers: 0 WASD, 1 arrows, 2 IJKL, 3 TFGH,
// 4 the numpad.
const BY_COUNT = {
  2: [0, 1],
  4: [0, 3, 2, 1],
  5: [0, 3, 4, 2, 1],
};
// About how far the start camera stands from the jellies it frames, in cells: enough for the
// nearer of two jellies in one screen column to look further from the middle, as on screen.
const VIEW_DISTANCE = 15;

// Horizontal screen position of each point ({ x, y, z }), growing to the right, as a camera
// turned by `angle` and tilted by `pitch` degrees (as the renderer's cameraFrame takes them)
// sees them when it looks at their middle.
export function screenSides(points, angle, pitch = 55) {
  const azimuth = angle + Math.PI / 4,
    tilt = (pitch * Math.PI) / 180,
    view = [Math.sin(azimuth) * Math.cos(tilt), Math.sin(tilt), Math.cos(azimuth) * Math.cos(tilt)],
    right = [Math.cos(azimuth), 0, -Math.sin(azimuth)],
    middle = [0, 1, 2].map(
      (k) => points.reduce((sum, p) => sum + ([p.x, p.y || 0, p.z][k] || 0), 0) / points.length,
    );
  return points.map((p) => {
    const d = [p.x - middle[0], (p.y || 0) - middle[1], p.z - middle[2]],
      along = (v) => d[0] * v[0] + d[1] * v[1] + d[2] * v[2];
    return along(right) / Math.max(1, VIEW_DISTANCE - along(view));
  });
}

// Owner of each key set (indices into `points`, -1 for a free set) for jellies at `points`
// seen by a camera turned by `angle` and tilted by `pitch`. One jelly takes every set; two
// share them as WASD+TFGH on the left and arrows+IJKL+numpad on the right.
export function seatsBySide(points, angle, pitch) {
  const side = screenSides(points, angle, pitch),
    order = points.map((_, i) => i).sort((a, b) => side[a] - side[b] || a - b),
    owners = [-1, -1, -1, -1, -1];
  if (order.length === 1) return owners.map(() => order[0]);
  if (order.length === 2) return [0, 1, 1, 0, 1].map((k) => order[k]);
  let sets = BY_COUNT[order.length] ?? [0, 1, 2, 3, 4];
  if (order.length === 3) {
    // The middle jelly takes the inner set on its own side of the outer two.
    const middle = (side[order[0]] + side[order[2]]) / 2;
    sets = [0, side[order[1]] <= middle ? 3 : 2, 1];
  }
  order.forEach((player, k) => {
    if (sets[k] !== undefined) owners[sets[k]] = player;
  });
  return owners;
}
