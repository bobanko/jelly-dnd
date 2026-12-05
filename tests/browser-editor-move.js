import { chromium } from './browser-harness.js';
import assert from 'node:assert/strict';
// The move tool (V) drags objects between cells; a click only selects, Esc cancels a drag.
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
    await page.evaluate(() => {
      const map = L.blank();
      map.size = 8;
      for (let x = 1; x <= 6; x++) for (let z = 1; z <= 6; z++) map.blocks.push({ x, y: 0, z });
      map.crates = [{ x: 2, y: 0, z: 2 }];
      model.load(map);
      changed();
      fit();
    });
    await page.locator('#viewport').focus();
    await page.keyboard.press('KeyV');
    assert.equal(await page.evaluate(() => tool), 'select');
    const screen = (p) =>
      page.evaluate((p) => {
        const r = $('viewport').getBoundingClientRect(),
          q = JellyGPU.projectPoint(screenFrame(), ...p, r.width, r.height);
        return { x: r.left + q.x, y: r.top + q.y };
      }, p);
    const crate = () => page.evaluate(() => JSON.stringify(model.map.crates[0]));
    const drag = async (from, to, beforeUp) => {
      const a = await screen(from),
        b = await screen(to);
      await page.mouse.move(a.x, a.y);
      await page.mouse.down();
      for (let i = 1; i <= 12; i++)
        await page.mouse.move(a.x + ((b.x - a.x) * i) / 12, a.y + ((b.y - a.y) * i) / 12);
      if (beforeUp) await beforeUp();
      await page.mouse.up();
    };

    // A click selects the cell without moving anything.
    const before = await crate(),
      blocks = await page.evaluate(() => model.map.blocks.length);
    const c = await screen([2, 0.4, 2]);
    await page.mouse.click(c.x, c.y);
    assert.equal(await crate(), before, 'click keeps the crate in place');
    assert.equal(await page.evaluate(() => selected.x + ',' + selected.z), '2,2');

    // Dragging the crate carries it to the cell under the pointer.
    await drag([2, 0.4, 2], [4, 0.2, 4], async () => {
      assert.ok(await page.evaluate(() => $('viewport').classList.contains('object-drag')));
    });
    const moved = JSON.parse(await crate());
    assert.deepEqual([moved.x, moved.z], [4, 4], 'crate dropped on the target cell');
    assert.equal(await page.evaluate(() => model.map.blocks.length), blocks, 'terrain untouched');
    assert.equal(await page.evaluate(() => selected.x + ',' + selected.z), '4,4');

    // Undo restores the previous cell.
    await page.keyboard.press('Control+KeyZ');
    assert.equal(await crate(), before, 'drag undoes as one step');

    // Esc during a drag cancels it.
    await drag([2, 0.4, 2], [5, 0.2, 5], () => page.keyboard.press('Escape'));
    assert.equal(await crate(), before, 'Esc cancels the drag');
    assert.equal(await page.evaluate(() => moveObject), null);

    // The ray picks one thing: dragging a bare tile moves that tile alone.
    const has = (x, z) =>
      page.evaluate(
        ([x, z]) => model.map.blocks.some((b) => b.x === x && b.y === 0 && b.z === z),
        [x, z],
      );
    await drag([6, 0, 6], [7, 0, 6], async () => {
      assert.deepEqual(
        await page.evaluate(() => moveObject && model.map[moveObject.key][moveObject.index]),
        { x: 6, y: 0, z: 6 },
        'the drag holds the tile under the pointer',
      );
    });
    assert.ok((await has(7, 6)) && !(await has(6, 6)), 'the tile moved to the empty cell');
    assert.equal(await page.evaluate(() => model.map.blocks.length), blocks, 'no tile added');
    assert.equal(await crate(), before, 'the crate stayed put');

    // A tile carries what stands on it; with Alt it is torn off alone. The crate on (2, 2)
    // hides the tile's top, so the drag starts on the tile's visible side face.
    const tileSide = await page.evaluate(() => {
      const r = $('viewport').getBoundingClientRect();
      for (let y = r.top; y < r.bottom; y += 3)
        for (let x = r.left; x < r.right; x += 3) {
          const p = point({ clientX: x, clientY: y });
          if (
            p?.key === 'blocks' &&
            model.map.blocks[p.index].x === 2 &&
            model.map.blocks[p.index].z === 2
          )
            return { x, y };
        }
    });
    assert.ok(tileSide, 'the tile under the crate is pickable from its side');
    const dragFrom = async (start, to, alt) => {
      const b = await screen(to);
      if (alt) await page.keyboard.down('Alt');
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      for (let i = 1; i <= 12; i++)
        await page.mouse.move(
          start.x + ((b.x - start.x) * i) / 12,
          start.y + ((b.y - start.y) * i) / 12,
        );
      const ghosts = await page.evaluate(() => movedBoxes(hover, hover.y ?? 0).map((b) => b.key));
      await page.mouse.up();
      if (alt) await page.keyboard.up('Alt');
      return ghosts;
    };
    assert.deepEqual(
      await dragFrom(tileSide, [2, 0, 7]),
      ['blocks', 'crates'],
      'the ghost shows the tile with its crate',
    );
    assert.ok(await has(2, 7), 'the tile moved');
    assert.deepEqual(
      [JSON.parse(await crate()).x, JSON.parse(await crate()).z],
      [2, 7],
      'the crate rode along',
    );
    await page.keyboard.press('Control+KeyZ');
    assert.equal(await crate(), before, 'one undo returns tile and crate');
    assert.deepEqual(await dragFrom(tileSide, [2, 0, 7], true), ['blocks'], 'Alt: tile alone');
    assert.ok(await has(2, 7), 'the tile moved');
    assert.equal(await crate(), before, 'Alt leaves the crate behind');
    await page.keyboard.press('Control+KeyZ');

    // Placement ghosts are full pick boxes, coloured as debug colliders: stone blue for tiles.
    const ghost = (tool) =>
      page.evaluate((tool) => {
        const b = placedBoxes(tool, { x: 3, z: 3 }, 0)[0];
        return (
          b && { key: b.key, height: +(b.max[1] - b.min[1]).toFixed(2), color: ghostColor(b.key) }
        );
      }, tool);
    assert.deepEqual(await ghost('floor'), { key: 'blocks', height: 1, color: '#38bfff' });
    const jelly = await ghost('spawn-0');
    assert.equal(jelly.key, 'spawns');
    assert.ok(jelly.height > 0.5, 'a jelly ghost has its full height');
    assert.notEqual(jelly.color, '#38bfff', 'objects differ from tiles');

    // The hand tool keeps its cursor on the captured viewport while dragging the view.
    await page.keyboard.press('KeyH');
    const v = await screen([3, 0, 3]);
    await page.mouse.move(v.x, v.y);
    await page.mouse.down();
    await page.mouse.move(v.x + 40, v.y + 20);
    assert.equal(
      await page.evaluate(() => getComputedStyle($('viewport')).cursor),
      'grabbing',
      'viewport shows a closed hand while panning',
    );
    await page.mouse.up();
    assert.equal(await page.evaluate(() => getComputedStyle($('viewport')).cursor), 'grab');
    assert.deepEqual(errors, []);
    console.log(
      'PASS editor move tool drag of one object or tile, click select, Esc cancel and hand cursor',
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
