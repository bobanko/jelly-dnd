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
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } }),
      errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const ready = () =>
      page.waitForFunction(
        () => typeof sceneRenderer !== 'undefined' && sceneRenderer.ready && !loadingActive,
      );

    await page.goto('http://localhost:3000/');
    await ready();

    const toggle = page.locator('#dev-menu-toggle'),
      panel = page.locator('#dev-menu-panel');
    assert.equal(await toggle.isVisible(), true);
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(await panel.isVisible(), false);

    // Toggle sits in the bottom-right corner of the menu footer.
    const toggleBox = await toggle.boundingBox();
    assert.ok(toggleBox && toggleBox.x + toggleBox.width > 1100 && toggleBox.y > 700);

    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    assert.equal(await panel.isVisible(), true);
    assert.equal(await page.locator('.dev-menu-heading').textContent(), 'Dev menu');
    assert.deepEqual(
      await page.locator('#dev-menu-panel .dev-menu-link span:first-child').allTextContents(),
      ['Jelly edges', 'Sound gallery', 'Jelly skins', 'Open dark levels'],
    );
    const panelBox = await panel.boundingBox();
    assert.ok(
      panelBox &&
        panelBox.x >= 0 &&
        panelBox.y >= 0 &&
        panelBox.x + panelBox.width <= 1280 &&
        panelBox.y + panelBox.height <= toggleBox.y,
    );

    await page.screenshot({ path: 'artifacts/dev-menu-desktop.png' });

    // Arrow keys move between dev links; Escape closes the popup and returns focus to toggle.
    await page.keyboard.press('ArrowDown');
    assert.equal(
      await page.evaluate(() => document.activeElement?.getAttribute('href')),
      'sounds.html',
    );
    await page.keyboard.press('ArrowUp');
    assert.equal(
      await page.evaluate(() => document.activeElement?.getAttribute('href')),
      'jelly-edges.html',
    );
    await page.keyboard.press('Escape');
    assert.equal(await panel.isVisible(), false);
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'dev-menu-toggle');

    // Clicking outside closes the dev menu.
    await toggle.click();
    assert.equal(await panel.isVisible(), true);
    await page.locator('#menu-title').click();
    assert.equal(await panel.isVisible(), false);

    // Russian localization updates heading, aria-label and links.
    await page.locator('[data-language=ru]').click();
    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-label'), 'Дев-меню');
    assert.equal(await page.locator('.dev-menu-heading').textContent(), 'Дев-меню');
    assert.deepEqual(
      await page.locator('#dev-menu-panel .dev-menu-link span:first-child').allTextContents(),
      ['Рёбра желе', 'Галерея звуков', 'Скины желе', 'Открыть тёмные уровни'],
    );

    // Both dev pages open cleanly and link back to the main menu.
    await page.locator('#dev-menu-panel a[href="jelly-edges.html"]').click();
    await page.waitForURL('**/jelly-edges.html');
    assert.equal(await page.locator('#edge-title').textContent(), 'Рёбра желе');
    await page.locator('a.edge-back').click();
    await page.waitForURL('**/');
    await ready();

    await toggle.click();
    await page.locator('#dev-menu-panel a[href="jelly-skins.html"]').click();
    await page.waitForURL('**/jelly-skins.html');
    assert.equal(await page.locator('#skin-title').textContent(), 'Скины желе');
    await page.locator('a.skin-back').click();
    await page.waitForURL('**/');
    await ready();

    await toggle.click();
    await page.locator('#dev-menu-panel a[href="sounds.html"]').click();
    await page.waitForURL('**/sounds.html');
    assert.equal(await page.locator('#sound-title').textContent(), 'Игровые звуки');
    await page.locator('a.sound-back').click();
    await page.waitForURL('**/');
    await ready();

    // Mobile layout keeps toggle and open popup inside the viewport.
    await page.setViewportSize({ width: 390, height: 844 });
    await toggle.click();
    const mobileToggle = await toggle.boundingBox(),
      mobilePanel = await panel.boundingBox();
    assert.ok(
      mobileToggle &&
        mobileToggle.x >= 0 &&
        mobileToggle.x + mobileToggle.width <= 391 &&
        mobileToggle.y + mobileToggle.height <= 845,
    );
    assert.ok(
      mobilePanel &&
        mobilePanel.x >= 0 &&
        mobilePanel.y >= 0 &&
        mobilePanel.x + mobilePanel.width <= 391 &&
        mobilePanel.y + mobilePanel.height <= mobileToggle.y,
    );
    await page.screenshot({ path: 'artifacts/dev-menu-mobile.png' });

    assert.deepEqual(errors, []);
    console.log(
      'PASS dev menu toggle, localization, keyboard/outside close, page links and mobile',
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
