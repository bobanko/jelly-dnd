// Conveyor speed presets, in cells per second: ×1 to ×4. Any speed in between still works;
// a belt wears the colour of the preset nearest its speed, painted on its chevrons.
// `color` is for the editor swatches, `paint` the linear colour the renderer uses.
export const BELT_SPEEDS = [
  { speed: 0.6, label: '×1', name: 'Speed ×1', color: '#edc34e', paint: [1, 0.66, 0.08] },
  { speed: 1.2, label: '×2', name: 'Speed ×2', color: '#ef5346', paint: [1, 0.12, 0.05] },
  { speed: 1.8, label: '×3', name: 'Speed ×3', color: '#477bff', paint: [0.1, 0.36, 1] },
  { speed: 2.4, label: '×4', name: 'Speed ×4', color: '#9ddd56', paint: [0.3, 0.88, 0.12] },
];
// Index of the preset nearest a belt speed (the slower one on a tie).
export function beltTier(speed) {
  let best = 0;
  BELT_SPEEDS.forEach((preset, i) => {
    if (Math.abs(preset.speed - speed) < Math.abs(BELT_SPEEDS[best].speed - speed)) best = i;
  });
  return best;
}
