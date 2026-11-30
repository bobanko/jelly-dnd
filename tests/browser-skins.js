import assert from 'node:assert/strict';
import fs from 'node:fs';
import { chromium } from './browser-harness.js';

const url = 'http://localhost:3000/jelly-skins.html';
const materials = ['jelly', 'plastic', 'metal', 'wood', 'stone', 'cmyk'];
const shapes = ['d20', 'd4', 'lego', 'meeple', 'pawn'];
const skins = [...materials, ...shapes];

function captureErrors(page) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

async function openGallery(page) {
  await page.goto(url);
  // The browser harness instruments game/editor waits on the page, so use the native frame wait.
  await page.mainFrame().waitForFunction(() => document.body.dataset.ready);
}

async function waitForCanvases(page, slot, shapeMaterial, pipScale = 1) {
  await page.mainFrame().waitForFunction(
    ({ slot, shapeMaterial, pipScale, materials, count }) => {
      const canvases = [...document.querySelectorAll('.skin-card canvas')];
      return (
        canvases.length === count &&
        canvases.every(({ dataset }) => {
          const expected = materials.includes(dataset.skin) ? dataset.skin : shapeMaterial;
          const expectedPip = materials.includes(dataset.skin) ? String(pipScale) : 'none';
          return (
            dataset.ready === 'true' &&
            dataset.slot === String(slot) &&
            dataset.material === expected &&
            dataset.pipScale === expectedPip
          );
        })
      );
    },
    { slot, shapeMaterial, pipScale, materials, count: skins.length },
  );
  // Wait one compositor frame after queue submission so WebGPU textures are presented.
  await page
    .mainFrame()
    .evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
}

async function canvasImages(page, ids) {
  const images = new Map();
  for (const id of ids) {
    const image = await page.locator(`canvas[data-skin="${id}"]`).screenshot();
    images.set(id, image.toString('base64'));
  }
  return images;
}

async function changedPixels(page, before, after) {
  return page.evaluate(
    async ([before, after]) => {
      const canvas = new OffscreenCanvas(96, 96);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const snapshots = [];
      for (const encoded of [before, after]) {
        const bytes = Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0));
        const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
        ctx.drawImage(bitmap, 0, 0, 96, 96);
        snapshots.push(ctx.getImageData(0, 0, 96, 96).data);
        bitmap.close();
      }
      const [a, b] = snapshots;
      let changed = 0;
      for (let i = 0; i < a.length; i += 4) {
        const distance =
          Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
        if (distance > 20) changed++;
      }
      return changed / (96 * 96);
    },
    [before, after],
  );
}

async function camera(page) {
  return page.evaluate(() => {
    const { azimuth, pitch, zoom } = window.__skinDemo.state;
    return { azimuth, pitch, zoom };
  });
}

async function assertReady(page, errors) {
  assert.deepEqual(errors, []);
  assert.deepEqual(await page.evaluate(() => window.__skinDemo.errors), []);
  assert.equal(await page.locator('body').getAttribute('data-ready'), 'true');
}

const browser = await chromium.launch({
  headless: true,
  executablePath:
    process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: ['--enable-unsafe-webgpu', '--use-angle=d3d11'],
});
try {
  fs.mkdirSync('artifacts', { recursive: true });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1920 },
    reducedMotion: 'reduce',
  });
  const errors = captureErrors(page);
  await openGallery(page);
  await assertReady(page, errors);
  await waitForCanvases(page, 0, 'jelly');
  assert.deepEqual(
    await page.locator('.skin-card').evaluateAll((cards) => cards.map((card) => card.dataset.skin)),
    skins,
  );
  assert.equal(await page.locator('.skin-card figcaption h3').count(), skins.length);
  assert.equal(await page.locator('canvas[role="img"][aria-label]').count(), skins.length);
  assert.equal(await page.locator('#skin-status').isVisible(), false);
  assert.equal(await page.locator('#skin-spin').isChecked(), false);
  assert.equal(await page.locator('#skin-wobble').isChecked(), false);
  await page.screenshot({ path: 'artifacts/jelly-skins-desktop.png', fullPage: true });

  const color = page.locator('#skin-colors input[value="1"]');
  const material = page.locator('#skin-shape-material input[value="wood"]');
  const baseline = await canvasImages(page, skins);
  await color.check();
  await waitForCanvases(page, 1, 'jelly');
  const blue = await canvasImages(page, skins);
  for (const id of skins) {
    const difference = await changedPixels(page, baseline.get(id), blue.get(id));
    assert.ok(difference > 0.003, `Changing the player color should repaint ${id} (${difference})`);
  }

  await material.check();
  await waitForCanvases(page, 1, 'wood');
  assert.equal(await color.isChecked(), true);
  const wood = await canvasImages(page, skins);
  for (const id of materials) {
    assert.equal(wood.get(id), blue.get(id), `The ${id} reference cube should stay fixed`);
  }
  for (const id of shapes) {
    const difference = await changedPixels(page, wood.get(id), blue.get(id));
    assert.ok(
      difference > 0.03,
      `Changing the shape material should repaint ${id} (${difference})`,
    );
  }
  await page.screenshot({ path: 'artifacts/jelly-skins-wood-shapes.png', fullPage: true });

  // Changing pip size affects cubes only; other shapes stay unchanged.
  const largePips = page.locator('#skin-pip-size input[value="1.35"]');
  await largePips.check();
  await waitForCanvases(page, 1, 'wood', 1.35);
  const woodLargePips = await canvasImages(page, skins);
  for (const id of materials) {
    const difference = await changedPixels(page, wood.get(id), woodLargePips.get(id));
    assert.ok(difference > 0.002, `Changing pip size should repaint ${id} (${difference})`);
  }
  for (const id of shapes) {
    assert.equal(woodLargePips.get(id), wood.get(id), `${id} has no dot pips to resize`);
  }
  await page.locator('#skin-pip-size input[value="1"]').check();
  await waitForCanvases(page, 1, 'wood', 1);

  // On opaque wood, changing player color repaints d20/d4 numerals while lego stays untouched.
  await page.locator('#skin-colors input[value="2"]').check();
  await waitForCanvases(page, 2, 'wood', 1);
  const woodRed = await canvasImages(page, shapes);
  for (const id of ['d20', 'd4']) {
    const difference = await changedPixels(page, wood.get(id), woodRed.get(id));
    assert.ok(
      difference > 0.002,
      `Changing player color should repaint numerals on ${id} (${difference})`,
    );
  }
  assert.equal(
    woodRed.get('lego'),
    wood.get('lego'),
    'LEGO bricks should have no player-colored pips',
  );
  await color.check();
  await waitForCanvases(page, 1, 'wood', 1);

  const initial = await camera(page);
  const cube = page.locator('canvas[data-skin="plastic"]');
  await cube.hover();
  const box = await cube.boundingBox();
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 90, box.y + box.height / 2 + 44, { steps: 5 });
  await page.mouse.up();
  await page.mouse.wheel(0, -100);
  await page
    .mainFrame()
    .waitForFunction((initialZoom) => window.__skinDemo.state.zoom > initialZoom, initial.zoom);
  const moved = await camera(page);
  assert.notEqual(moved.azimuth, initial.azimuth);
  assert.notEqual(moved.pitch, initial.pitch);
  await page.keyboard.press('KeyR');
  assert.deepEqual(await camera(page), initial);
  await page.mouse.wheel(0, 100);
  await page
    .mainFrame()
    .waitForFunction((initialZoom) => window.__skinDemo.state.zoom < initialZoom, initial.zoom);
  await page.locator('#skin-reset').click();
  assert.deepEqual(await camera(page), initial);
  assert.equal(await material.isChecked(), true);
  assert.equal(await color.isChecked(), true);

  const spin = page.locator('#skin-spin');
  const wobble = page.locator('#skin-wobble');
  await spin.check();
  await page
    .mainFrame()
    .waitForFunction((azimuth) => window.__skinDemo.state.azimuth !== azimuth, initial.azimuth);
  await spin.uncheck();
  await wobble.check();
  const frame = await page.evaluate(() => window.__skinDemo.frames);
  await page.mainFrame().waitForFunction((frame) => window.__skinDemo.frames >= frame + 3, frame);
  assert.equal(await page.evaluate(() => window.__skinDemo.state.wobble), true);
  await wobble.uncheck();
  await assertReady(page, errors);
  await page.close();

  const mobile = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
  });
  const mobileErrors = captureErrors(mobile);
  await openGallery(mobile);
  await assertReady(mobile, mobileErrors);
  assert.deepEqual(
    await mobile.evaluate(() => ({
      width: innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
    })),
    { width: 390, scrollWidth: 390 },
  );
  assert.equal(await mobile.locator('#skin-spin').isChecked(), false);
  assert.equal(await mobile.locator('#skin-wobble').isChecked(), false);
  await mobile.locator('canvas[data-skin="jelly"][data-ready="true"]').waitFor();
  await mobile.screenshot({ path: 'artifacts/jelly-skins-mobile.png' });
  await mobile.locator('.skin-card[data-skin="lego"]').scrollIntoViewIfNeeded();
  await mobile.locator('canvas[data-skin="lego"][data-ready="true"]').waitFor();
  await mobile.screenshot({ path: 'artifacts/jelly-skins-mobile-shapes.png' });
  await assertReady(mobile, mobileErrors);
  await mobile.close();

  const fallback = await browser.newPage();
  const uncaught = [];
  fallback.on('pageerror', (error) => uncaught.push(error.message));
  await fallback.addInitScript(() => Object.defineProperty(navigator, 'gpu', { value: undefined }));
  await openGallery(fallback);
  assert.equal(await fallback.locator('body').getAttribute('data-ready'), 'false');
  assert.equal(await fallback.locator('#skin-status').isVisible(), true);
  assert.match(await fallback.locator('#skin-status').textContent(), /WebGPU/);
  assert.deepEqual(uncaught, []);
  console.log(
    'PASS — eight WebGPU skins, visual palette and material changes, camera, mobile and WebGPU fallback.',
  );
} finally {
  await browser.close();
}
