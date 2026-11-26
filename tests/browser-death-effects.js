import { chromium, playMap } from './browser-harness.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';

(async () => {
  fs.mkdirSync('artifacts', { recursive: true });
  const browser = await chromium.launch({
    headless: true,
    executablePath:
      process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args: ['--enable-unsafe-webgpu', '--use-angle=d3d11'],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await playMap(page, '05-sunken-sanctum.json', (map) => ({
      ...map,
      drones: [],
      archers: [],
      spikes: [{ x: 3, z: 9, offset: 0 }],
    }));
    await page.waitForFunction(() => cameraIntro === null);
    const prepare = async () => {
      await page.evaluate(() => {
        stopInput();
        Object.assign(players[0], { x: 2, y: 0, z: 9, rx: 2, rz: 9 });
        world.featureTime = 0;
        soft.reset();
        angle = targetAngle = 0;
        camera.x = 3;
        camera.z = 9;
        zoom = 1.7;
        resize();
      });
    };
    const die = async () => {
      await prepare();
      await page.keyboard.down('KeyD');
      await page.waitForFunction(() => players[0].state === 'dead', null, { timeout: 5000 });
      await page.keyboard.up('KeyD');
      assert.equal(await page.evaluate(() => players[0].deathReason), 'spikes');
    };
    await die();
    const initial = await page.evaluate(() =>
      effects.jellyRemains.map((p) => ({
        kind: p.kind,
        skull: !!p.skull,
        position: [...p.position],
        age: p.age,
        life: p.life,
      })),
    );
    assert.equal(initial.length, 3);
    assert.equal(initial.filter((p) => p.skull).length, 1);
    assert.ok(initial.every((p) => p.kind === 'jellyRemains' && p.age < p.life));
    // Exercise the actual renderer's mesh builder with each piece independently.
    const counts = await page.evaluate(() =>
      effects.jellyRemains.map((piece) =>
        sceneRenderer.effects(
          { particles: [], rings: [], bones: [], chunks: [], jellyRemains: [piece] },
          [0, 0, 1],
        ),
      ),
    );
    assert.ok(
      counts.every((count) => count > 0),
      `missing rendered geometry: ${counts}`,
    );
    await page.screenshot({ path: 'artifacts/jelly-death-start.png' });
    await page.waitForTimeout(1700);
    const settled = await page.evaluate(() =>
      effects.jellyRemains.map((p) => ({ position: [...p.position], age: p.age })),
    );
    assert.equal(settled.length, 3);
    assert.ok(settled.every((p, i) => p.age > initial[i].age));
    assert.ok(
      settled.some(
        (p, i) => Math.hypot(...p.position.map((v, j) => v - initial[i].position[j])) > 0.05,
      ),
    );
    await page.screenshot({ path: 'artifacts/jelly-death-settled.png' });
    await page.waitForFunction(() => players[0].state === 'alive', null, { timeout: 7000 });
    assert.equal(await page.evaluate(() => players[0].deaths), 1);
    await page.waitForFunction(() => effects.jellyRemains.length === 0, null, { timeout: 7000 });
    await die();
    await page.keyboard.press('KeyZ');
    assert.equal(await page.evaluate(() => effects.jellyRemains.length), 0, 'undo clears remains');
    await die();
    await page.keyboard.press('KeyR');
    await page.waitForFunction(() => restartTransition === null);
    assert.equal(
      await page.evaluate(() => effects.jellyRemains.length),
      0,
      'restart clears remains',
    );
    // The preference is read at startup. Reduced motion still leaves the skull and
    // crossed bones readable rather than suppressing the death indicator.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.reload();
    await page.waitForFunction(() => sceneRenderer.ready && !loadingActive && !level.assembly);
    await die();
    assert.equal(await page.evaluate(() => reducedMotion), true);
    assert.equal(await page.evaluate(() => effects.jellyRemains.length), 3);
    const reducedCounts = await page.evaluate(() =>
      effects.jellyRemains.map((piece) =>
        sceneRenderer.effects(
          { particles: [], rings: [], bones: [], chunks: [], jellyRemains: [piece] },
          [0, 0, 1],
        ),
      ),
    );
    assert.ok(reducedCounts.every((count) => count > 0));
    await page.screenshot({ path: 'artifacts/jelly-death-reduced-motion.png' });
    assert.deepEqual(await page.evaluate(() => sceneRenderer.errors), []);
    assert.deepEqual(errors, []);
    console.log(
      'PASS: spike death produces three visible tumbling remains, ages and expires after respawn, and undo/restart clears it without GPU errors.',
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
