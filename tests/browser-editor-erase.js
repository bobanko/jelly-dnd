import { chromium } from './browser-harness.js';
import assert from 'node:assert/strict';
// The eraser removes objects and terrain separately, by brush stroke or by rectangle.
(async () => {
  const browser = await chromium.launch({
    headless: true,
    executablePath:
      process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args: ['--enable-unsafe-webgpu', '--use-angle=d3d11'],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } }),
      errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('http://localhost:3000/editor.html');
    await page.waitForFunction(
      () =>
        typeof model !== 'undefined' &&
        typeof previewRenderer !== 'undefined' &&
        previewRenderer.ready,
    );
    const reset = () =>
      page.evaluate(() => {
        const map = L.blank();
        map.size = 8;
        for (let x = 1; x <= 6; x++) for (let z = 1; z <= 6; z++) map.blocks.push({ x, y: 0, z });
        map.crates = [
          { x: 2, y: 0, z: 2 },
          { x: 4, y: 0, z: 2 },
        ];
        map.plates = [{ x: 3, y: 0, z: 2, id: 'plate-1', color: 'red' }];
        model.load(map);
        changed();
        fit();
        selectTool('erase');
      });
    const screen = (p) =>
      page.evaluate((p) => {
        const r = $('viewport').getBoundingClientRect(),
          q = JellyGPU.projectPoint(screenFrame(), ...p, r.width, r.height);
        return { x: r.left + q.x, y: r.top + q.y };
      }, p);
    const drag = async (from, to) => {
      const a = await screen(from),
        b = await screen(to);
      await page.mouse.move(a.x, a.y);
      await page.mouse.down();
      for (let i = 1; i <= 12; i++)
        await page.mouse.move(a.x + ((b.x - a.x) * i) / 12, a.y + ((b.y - a.y) * i) / 12);
      await page.mouse.up();
    };
    const counts = () =>
      page.evaluate(() => ({
        blocks: model.map.blocks.length,
        crates: model.map.crates.length,
        plates: model.map.plates.length,
      }));

    // Brush stroke that starts on an object erases only objects along the way.
    await reset();
    await drag([2, 0.4, 2], [4, 0.4, 2]);
    assert.deepEqual(await counts(), { blocks: 36, crates: 0, plates: 0 });
    // A stroke started on bare terrain erases blocks and passes through objects.
    await reset();
    await drag([1, 0, 4], [6, 0, 4]);
    let c = await counts();
    assert.equal(c.crates, 2);
    assert.equal(c.plates, 1);
    assert.ok(c.blocks < 36 && c.blocks >= 30, JSON.stringify(c));
    await page.locator('#undo').click();
    assert.equal((await counts()).blocks, 36);

    // Rectangle: objects inside go first, terrain only on the next selection.
    await reset();
    await page.locator('input[name="brush-shape"][value="rectangle"]').check();
    await drag([1, 0, 1], [3, 0, 3]);
    assert.deepEqual(await counts(), { blocks: 36, crates: 1, plates: 0 });
    await drag([1, 0, 1], [3, 0, 3]);
    assert.deepEqual(await counts(), { blocks: 27, crates: 1, plates: 0 });
    await page.locator('#undo').click();
    assert.deepEqual(await counts(), { blocks: 36, crates: 1, plates: 0 });

    // Delete on a cell follows the same order.
    await page.evaluate(() => {
      selected = { x: 4, y: 0, z: 2 };
    });
    await page.locator('#viewport').focus();
    await page.keyboard.press('Delete');
    assert.deepEqual(await counts(), { blocks: 36, crates: 0, plates: 0 });
    await page.keyboard.press('Delete');
    assert.deepEqual(await counts(), { blocks: 35, crates: 0, plates: 0 });
    assert.deepEqual(errors, []);
    console.log('PASS editor eraser layers, rectangle and delete key');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
