import assert from 'node:assert/strict';
import { chromium } from './browser-harness.js';

const url = 'http://localhost:3000/?level=01-first-steps&play=1';

async function waitFrames(page, count = 4) {
  await page.evaluate(
    (n) =>
      new Promise((resolve) => {
        let left = n;
        const tick = () => (--left <= 0 ? resolve() : requestAnimationFrame(tick));
        requestAnimationFrame(tick);
      }),
    count,
  );
}

async function diffFraction(page, before, after) {
  return page.evaluate(
    async ([a64, b64]) => {
      const decode = async (encoded) => {
        const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
        return createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      };
      const [bmpA, bmpB] = await Promise.all([decode(a64), decode(b64)]);
      const w = 320;
      const h = 180;
      const canvas = new OffscreenCanvas(w, h);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(bmpA, 0, 0, w, h);
      const dataA = ctx.getImageData(0, 0, w, h).data;
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(bmpB, 0, 0, w, h);
      const dataB = ctx.getImageData(0, 0, w, h).data;
      bmpA.close();
      bmpB.close();
      let changed = 0;
      for (let i = 0; i < dataA.length; i += 4) {
        const delta =
          Math.abs(dataA[i] - dataB[i]) +
          Math.abs(dataA[i + 1] - dataB[i + 1]) +
          Math.abs(dataA[i + 2] - dataB[i + 2]);
        if (delta > 18) changed++;
      }
      return changed / (w * h);
    },
    [before, after],
  );
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.goto(url);
    await page.waitForFunction(
      () => typeof sceneRenderer !== 'undefined' && sceneRenderer.ready && !loadingActive,
    );
    await waitFrames(page, 60);

    await page.keyboard.press('Backquote');
    await page.locator('.jelly-settings').waitFor({ state: 'visible' });

    const materialValues = await page
      .locator('#player1-skin-material input[type=radio]')
      .evaluateAll((nodes) => nodes.map((n) => n.value));
    const shapeValues = await page
      .locator('#player1-skin-shape input[type=radio]')
      .evaluateAll((nodes) => nodes.map((n) => n.value));
    assert.deepEqual(materialValues, ['jelly', 'plastic', 'metal', 'wood', 'stone', 'cmyk']);
    assert.deepEqual(shapeValues, ['cube', 'd20', 'd4', 'lego', 'meeple', 'pawn']);
    assert.deepEqual(await page.evaluate(() => ({ ...sceneRenderer.playerSkin })), {
      material: 'jelly',
      shape: 'cube',
    });

    const canvasShot = async () => (await page.locator('canvas').screenshot()).toString('base64');
    const baseline = await canvasShot();

    const combos = [
      { material: 'plastic', shape: 'cube' },
      { material: 'metal', shape: 'd20' },
      { material: 'wood', shape: 'd4' },
      { material: 'stone', shape: 'lego' },
      { material: 'cmyk', shape: 'cube' },
      { material: 'cmyk', shape: 'd20' },
      { material: 'jelly', shape: 'd20' },
    ];

    let previous = baseline;
    for (const combo of combos) {
      await page.locator(`[name="player1-skin-material"][value="${combo.material}"]`).check();
      await page.locator(`[name="player1-skin-shape"][value="${combo.shape}"]`).check();
      await waitFrames(page, 5);
      assert.deepEqual(await page.evaluate(() => ({ ...sceneRenderer.playerSkin })), combo);
      const current = await canvasShot();
      const diff = await diffFraction(page, previous, current);
      assert.ok(
        diff > 0.002,
        `Expected visible change for ${combo.material}/${combo.shape}, got ${diff}`,
      );
      await page.screenshot({ path: `artifacts/player-skin-${combo.material}-${combo.shape}.png` });
      previous = current;
    }

    // Exercise custom-shape see-through silhouette, outline, and debug mesh/collider overlays.
    for (const mode of ['silhouette', 'outline', 'off']) {
      await page.locator(`[name="see-through"][value="${mode}"]`).check();
      await waitFrames(page, 3);
    }
    await page.locator('#mesh').check();
    await page.locator('#object-colliders').check();
    for (const shape of ['d20', 'd4', 'lego', 'meeple', 'pawn']) {
      await page.locator(`[name="player1-skin-shape"][value="${shape}"]`).check();
      await waitFrames(page, 4);
    }
    await page.locator('#mesh').uncheck();
    await page.locator('#object-colliders').uncheck();

    // Reset back to default jelly cube.
    await page.locator('[name="player1-skin-material"][value="jelly"]').check();
    await page.locator('[name="player1-skin-shape"][value="cube"]').check();
    await waitFrames(page, 4);
    assert.deepEqual(await page.evaluate(() => ({ ...sceneRenderer.playerSkin })), {
      material: 'jelly',
      shape: 'cube',
    });

    assert.deepEqual(errors, []);
    console.log('PASS player 1 skin switching in developer settings');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
