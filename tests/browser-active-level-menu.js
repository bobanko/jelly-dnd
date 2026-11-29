import { chromium } from './browser-harness.js';
import assert from 'node:assert/strict';

(async () => {
  const browser = await chromium.launch({
    headless: true,
    executablePath:
      process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args: ['--enable-unsafe-webgpu', '--use-angle=d3d11'],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 960, height: 640 } }),
      errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => localStorage.setItem('jelly-dnd.unlocked-level', '2'));
    await page.goto('http://localhost:3000/?level=02-helping-hands&play=1');
    await page.waitForFunction(
      () => typeof sceneRenderer !== 'undefined' && sceneRenderer.ready && !loadingActive,
    );

    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#menu-current-level').textContent(), '02. Helping Hands');
    assert.equal(await page.locator('#menu-current-level').isVisible(), true);

    await page.locator('#show-levels').click();
    assert.equal(
      await page
        .locator('[data-level="02-helping-hands"]')
        .evaluate((node) => node.classList.contains('selected')),
      true,
    );
    assert.equal(
      await page.evaluate(() => document.activeElement?.dataset.level),
      '02-helping-hands',
    );
    assert.deepEqual(errors, []);
    console.log('PASS paused menu level title and current level selection');
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
