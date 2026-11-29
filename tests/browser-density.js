import { chromium } from './browser-harness.js';
import assert from 'node:assert/strict';

const browser = await chromium.launch({
  headless: true,
  executablePath:
    process.env.CHROME_PATH ||
    (process.platform === 'darwin'
      ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
      : 'C:/Program Files/Google/Chrome/Application/chrome.exe'),
  args: ['--enable-unsafe-webgpu', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : [])],
});
try {
  const samples = [];
  for (const density of [1, 1.5, 2]) {
    const page = await browser.newPage({
        viewport: { width: 1280, height: 800 },
        deviceScaleFactor: density,
      }),
      errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('http://localhost:3000/?level=01-first-steps&play=1');
    await page.waitForFunction(() => sceneRenderer.ready && !loadingActive);
    const scale = Number(
      await page.evaluate(() =>
        getComputedStyle(document.documentElement).getPropertyValue('--ui-density-scale'),
      ),
    );
    assert.equal(scale, density);
    await page.keyboard.press('Backquote');
    const sample = await page.evaluate(() => {
      const rect = (selector) => {
          const box = document.querySelector(selector).getBoundingClientRect();
          return { x: box.x, y: box.y, width: box.width, height: box.height };
        },
        settings = document.querySelector('.jelly-settings');
      return {
        button: rect('#menu-button'),
        canvas: rect('#scene'),
        footer: rect('footer'),
        settings: rect('.jelly-settings'),
        settingsScrollable:
          settings.scrollHeight > settings.clientHeight &&
          getComputedStyle(settings).overflowY === 'auto',
      };
    });
    assert.deepEqual(sample.canvas, { x: 0, y: 0, width: 1280, height: 800 });
    for (const box of [sample.button, sample.footer, sample.settings]) {
      assert.ok(box.x >= 0 && box.y >= 0);
      assert.ok(
        box.x + box.width <= 1280.5 && box.y + box.height <= 800.5,
        JSON.stringify({ density, box, sample }),
      );
    }
    if (density === 2) assert.equal(sample.settingsScrollable, true);
    assert.deepEqual(await page.evaluate(() => sceneRenderer.errors), []);
    assert.deepEqual(errors, []);
    samples.push(sample);
    await page.goto('http://localhost:3000/');
    await page.waitForFunction(() => sceneRenderer.ready && !loadingActive);
    for (const selector of ['#menu-title', '#menu-root', '.menu-key-hints']) {
      const box = await page.locator(selector).boundingBox();
      assert.ok(box && box.x >= 0 && box.y >= 0, selector);
      assert.ok(box.x + box.width <= 1280.5 && box.y + box.height <= 800.5, selector);
    }
    await page.close();
  }
  assert.equal(samples[1].button.width, samples[0].button.width * 1.5);
  assert.equal(samples[2].button.width, samples[0].button.width * 2);
  assert.equal(samples[2].footer.height, samples[0].footer.height * 2);
  assert.equal(samples[2].canvas.width, samples[0].canvas.width);
  // Editor: chrome grows with density (capped by window width), the viewport stays usable.
  const editor = [];
  for (const [width, height, density, scale] of [
    [1440, 900, 1, 1],
    [1440, 900, 2, 1.25],
    [1728, 1117, 2, 1.5],
    [2560, 1440, 2, 2],
  ]) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: density }),
      errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('http://localhost:3000/editor.html');
    await page.waitForSelector('.tool');
    const sample = await page.evaluate(() => {
      const rect = (selector) => document.querySelector(selector).getBoundingClientRect();
      return {
        scale: Number(
          getComputedStyle(document.documentElement).getPropertyValue('--editor-ui-scale'),
        ),
        tool: rect('.tool').width,
        viewport: { width: rect('#viewport').width, height: rect('#viewport').height },
        overflow: document.documentElement.scrollWidth > innerWidth,
      };
    });
    assert.equal(sample.scale, scale, `editor scale at ${width}px ×${density}`);
    assert.equal(sample.overflow, false);
    assert.ok(sample.viewport.width >= width * 0.55 && sample.viewport.height >= height * 0.6);
    assert.deepEqual(errors, []);
    editor.push(sample);
    await page.close();
  }
  assert.ok(Math.abs(editor[1].tool - editor[0].tool * 1.25) < 1);
  assert.ok(Math.abs(editor[3].tool - editor[0].tool * 2) < 1);

  // The standalone sound catalog scales as a whole and reflows without horizontal scrolling.
  const sounds = [];
  for (const density of [1, 1.5, 2]) {
    const page = await browser.newPage({
        viewport: { width: 1280, height: 800 },
        deviceScaleFactor: density,
      }),
      errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('http://localhost:3000/sounds.html');
    await page.waitForSelector('.sound-card');
    const sample = await page.evaluate(() => {
      const button = document.querySelector('.sound-play').getBoundingClientRect();
      return {
        scale: Number(
          getComputedStyle(document.documentElement).getPropertyValue('--sound-ui-scale'),
        ),
        button: { width: button.width, height: button.height },
        overflow: document.documentElement.scrollWidth > innerWidth,
      };
    });
    assert.equal(sample.scale, density);
    assert.equal(sample.overflow, false);
    assert.deepEqual(errors, []);
    sounds.push(sample);
    await page.close();
  }
  assert.ok(Math.abs(sounds[1].button.width - sounds[0].button.width * 1.5) < 1);
  assert.ok(Math.abs(sounds[2].button.width - sounds[0].button.width * 2) < 1);
  console.log(
    'PASS: 1×, 1.5× and Retina 2× HUD and sound gallery sizing, unchanged canvas and viewport-safe controls; editor chrome scaled by density and window width.',
  );
} finally {
  await browser.close();
}
