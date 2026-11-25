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
  assert.equal(await radio('target', '1').isChecked(), true);
  assert.equal(await page.locator('#properties input[name="follow-drones-0"]').count(), 3);
  assert.equal(await radio('follow', 'x').isChecked(), true);
  assert.equal(await radio('follow', 'z').isChecked(), true);
  await radio('follow', 'y').check();
  assert.equal(await radio('target', '1').isChecked(), true);
  assert.equal(await radio('aim-mode', 'fixed').isChecked(), true);
  const selectDrone = () =>
    page.evaluate(() => {
      selected = { x: 3, y: 0, z: 3 };
      renderProperties();
    });
  await page.locator('#undo').click();
  await selectDrone();
  assert.equal(await radio('follow', 'y').isChecked(), false);
  await page.locator('#redo').click();
  await selectDrone();
  assert.equal(await radio('follow', 'y').isChecked(), true);
  await radio('follow', 'y').uncheck();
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
    const { beam, encodedReach } = await page.evaluate(() => ({
      beam: previewRuntime.world.droneBeams[0],
      encodedReach: previewRenderer.beamData[3],
    }));
    const axis = dx ? 0 : 2;
    assert.ok(Math.abs(beam.to[axis] - (dx + dz > 0 ? 10.5 : -3.5)) < 1e-5);
    assert.equal(beam.hit, -1);
    assert.equal(beam.impact, false);
    assert.ok(Math.abs(beam.reach - Math.abs(beam.to[axis] - beam.from[axis])) < 1e-5);
    assert.ok(Math.abs(encodedReach + beam.reach) < 1e-5);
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
  // No target leaves a fixed beam at its anchor, but target aiming has no beam.
  await radio('target', '-1').check();
  await page.waitForFunction(() => !previewDirty && previewRenderer.beamCount === 1);
  assert.deepEqual(
    await page.evaluate(() => previewRuntime.world.droneBeams[0].from),
    await page.evaluate(() => L.droneOrigin(model.map.drones[0])),
  );
  await radio('aim-mode', 'target').check();
  assert.equal(await radio('target', '-1').isChecked(), true);
  assert.equal(await radio('follow', 'x').isChecked(), true);
  await page.waitForFunction(() => !previewDirty && previewRenderer.beamCount === 0);
  assert.equal(await page.evaluate(() => previewRuntime.world.droneBeams.length), 0);
  await radio('aim-mode', 'fixed').check();
  await radio('beam-direction', 'east').check();
  await radio('target', '1').check();
  await page.waitForFunction(() => !previewDirty && previewRenderer.beamCount === 1);
  await page.evaluate(() => {
    previewZoom = 0.65;
  });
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
  assert.ok(Math.abs(start.beam.to[0] - 10.5) < 1e-5);
  assert.equal(start.beam.impact, false);
  assert.equal(start.beam.hit, -1);
  assert.ok(
    Math.abs((await page.evaluate(() => sceneRenderer.beamData[3])) + start.beam.reach) < 1e-4,
  );
  await page.keyboard.down('KeyD');
  await page.waitForFunction(
    (p) => Math.hypot(players[0].x - p.x, players[0].z - p.z) > 0.7,
    start.player,
  );
  await page.keyboard.up('KeyD');
  await page.waitForFunction(
    (from) => world.droneBeams[0].from[0] > from[0] + 0.2,
    start.beam.from,
  );
  const beam = await page.evaluate(() => world.droneBeams[0]);
  assert.ok(beam.from[0] > start.beam.from[0]);
  assert.ok(beam.to[0] > beam.from[0]);
  assert.equal(beam.to[1], beam.from[1]);
  assert.equal(beam.to[2], beam.from[2]);
  assert.ok(Math.abs(beam.to[0] - 10.5) < 1e-5);
  assert.equal(beam.impact, false);
  assert.equal(beam.hit, -1);
  assert.ok(Math.abs(beam.reach - (beam.to[0] - beam.from[0])) < 1e-5);
  assert.ok(Math.abs((await page.evaluate(() => sceneRenderer.beamData[3])) + beam.reach) < 0.1);
  assert.ok(
    await page.evaluate(() =>
      sceneRenderer.crystalPieces[0].center.every(
        (v, i) => Math.abs(v - world.droneBeams[0].from[i]) < 1e-6,
      ),
    ),
  );
  await page.evaluate(() => setCameraZoom(0.65));
  await page.screenshot({ path: 'artifacts/drone-direction-game.png' });
  assert.deepEqual(await page.evaluate(() => sceneRenderer.errors), []);
  assert.deepEqual(errors, []);
  console.log(
    'PASS: fixed drone directions, independent controls, editor history and persistence, and following playtest beam with a fixed world direction.',
  );
} finally {
  await browser.close();
}
