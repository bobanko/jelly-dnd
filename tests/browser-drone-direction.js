import { chromium, seedEditorMap } from './browser-harness.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';

fs.mkdirSync('artifacts', { recursive: true });
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu'] });
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } }),
    errors = [];
  page.setDefaultTimeout(30000);
  page.on('pageerror', (e) => errors.push(e.message));
  await seedEditorMap(page);
  await page.goto('http://localhost:3000/editor.html');
  await page.waitForFunction(() => previewRenderer?.ready && previewRuntime);
  await page.evaluate(() => {
    const m = L.blank();
    m.size = 8;
    for (let x = 0; x < 8; x++) for (let z = 0; z < 8; z++) m.blocks.push({ x, y: 0, z });
    m.spawns[1] = { x: 4, y: 0, z: 4 };
    m.goals[1] = { x: 7, y: 0, z: 7 };
    m.plates.push({ x: 2, y: 0, z: 2, id: 'switch', color: 'red' });
    m.plates.push({ x: 2, y: 0, z: 3, id: 'other-switch', color: 'blue' });
    m.drones = [{ x: 3, y: 0, z: 3, color: 1, target: 1, hover: 1, follow: ['x', 'z'] }];
    replaceMap(m);
    selected = { x: 3, y: 0, z: 3 };
    renderProperties();
  });
  const radio = (group, value) =>
    page.locator(`#properties input[name="${group}-drones-0"][value="${value}"]`);
  assert.equal(await radio('aim-mode', 'target').isChecked(), true);
  await radio('aim-mode', 'fixed').check();
  assert.equal(await radio('beam-direction', 'south').isChecked(), true);
  assert.equal(await page.locator('#properties input[name="target-drones-0"]').count(), 0);
  assert.equal(await page.locator('#properties input[name="follow-drones-0"]').count(), 0);
  assert.deepEqual(
    await page.evaluate(() => [model.map.drones[0].target, model.map.drones[0].follow]),
    [1, ['x', 'z']],
  );
  const vectors = { north: [0, -1], east: [1, 0], south: [0, 1], west: [-1, 0] };
  for (const [direction, [dx, dz]] of Object.entries(vectors)) {
    await radio('beam-direction', direction).check();
    await page.waitForFunction(
      ({ dx, dz }) => {
        const beam = previewRuntime.world.droneBeams[0];
        return (
          !previewDirty &&
          beam &&
          Math.sign(beam.to[0] - beam.from[0]) === dx &&
          Math.sign(beam.to[2] - beam.from[2]) === dz &&
          beam.to[1] === beam.from[1] &&
          previewRenderer.beamCount === 1
        );
      },
      { dx, dz },
    );
  }
  await radio('beam-mode', 'trigger-off').check();
  await radio('beam-trigger', 'blue').check();
  assert.equal(await radio('beam-direction', 'west').isChecked(), true);
  assert.equal(await radio('beam-mode', 'trigger-off').isChecked(), true);
  assert.equal(await radio('color', '1').isChecked(), true);
  await page.locator('#undo').click();
  assert.equal(await page.evaluate(() => model.map.drones[0].plate), 'red');
  await page.locator('#redo').click();
  assert.equal(await page.evaluate(() => model.map.drones[0].plate), 'blue');
  await page.evaluate(() => {
    selected = { x: 3, y: 0, z: 3 };
    renderProperties();
  });
  assert.equal(await radio('beam-mode', 'trigger-off').isChecked(), true);
  await radio('aim-mode', 'target').check();
  assert.equal(await radio('target', '1').isChecked(), true);
  assert.equal(await radio('follow', 'x').isChecked(), true);
  assert.equal(await radio('follow', 'z').isChecked(), true);
  await radio('aim-mode', 'fixed').check();
  await radio('beam-direction', 'east').check();
  await radio('beam-mode', 'always').check();
  // A legacy follow setting must not move a fixed drone, even with no target field.
  await page.evaluate(() =>
    edit((map) => {
      delete map.drones[0].target;
    }),
  );
  await page.waitForFunction(() => !previewDirty && previewRenderer.beamCount === 1);
  await page.screenshot({ path: 'artifacts/drone-direction-editor.png' });
  const draft = await page.evaluate(() => JSON.stringify(model.map));
  await page.reload();
  await page.waitForFunction(() => previewRenderer?.ready && previewRuntime);
  assert.deepEqual(await page.evaluate(() => model.map), JSON.parse(draft));
  await page.locator('#play').click();
  await page.waitForURL('**/?level=editor');
  await page.waitForFunction(() => sceneRenderer.ready && !loadingActive && !level.assembly);
  await page.waitForFunction(() => world.droneBeams.length === 1 && sceneRenderer.beamCount === 1);
  const start = await page.evaluate(() => ({
    player: { x: players[0].x, z: players[0].z },
    beam: world.droneBeams[0],
  }));
  assert.ok(start.beam.to[0] > start.beam.from[0]);
  assert.equal(start.beam.to[1], start.beam.from[1]);
  assert.equal(start.beam.to[2], start.beam.from[2]);
  await page.keyboard.down('KeyD');
  await page.waitForFunction(
    (p) => Math.hypot(players[0].x - p.x, players[0].z - p.z) > 0.7,
    start.player,
  );
  await page.keyboard.up('KeyD');
  const beam = await page.evaluate(() => world.droneBeams[0]);
  assert.deepEqual(beam.from, start.beam.from);
  assert.deepEqual(beam.to, start.beam.to);
  assert.ok(
    await page.evaluate(() =>
      sceneRenderer.crystalPieces[0].center.every(
        (v, i) => Math.abs(v - world.droneBeams[0].from[i]) < 1e-6,
      ),
    ),
  );
  await page.screenshot({ path: 'artifacts/drone-direction-game.png' });
  assert.deepEqual(await page.evaluate(() => sceneRenderer.errors), []);
  assert.deepEqual(errors, []);
  console.log(
    'PASS: fixed drone directions, independent controls, editor history and persistence, and stationary playtest beam.',
  );
} finally {
  await browser.close();
}
