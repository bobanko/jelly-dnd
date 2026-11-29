// Levels go by file name, everywhere: the address, the menu's buttons, progress, the next
// level after a win, and the map the editor opens. Numbers (01., E27.) are only shown.
// Needs the dev server (pnpm start) and Chrome with WebGPU.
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
    const page = await browser.newPage({ viewport: { width: 1100, height: 760 } }),
      errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(() => localStorage.setItem('jelly-dnd.language', 'en'));
    const ready = () =>
      page.waitForFunction(
        () =>
          typeof sceneRenderer !== 'undefined' &&
          sceneRenderer.ready &&
          !loadingActive &&
          !level.assembly,
      );
    const complete = () =>
      page.evaluate(() => {
        for (const key of ['drones', 'archers', 'arrows', 'spikes']) world[key]?.splice(0);
        players.forEach((p) => {
          const goal = goals.find((g) => g.slot === p.slot);
          Object.assign(p, goal, { rx: goal.x, rz: goal.z, vx: 0, vz: 0 });
        });
        soft.reset();
        finishHold = WIN_HOLD_SECONDS - 0.01;
        simulate(0.05);
        return won;
      });

    // The menu's buttons carry keys.
    await page.goto('http://localhost:3000/');
    await page.waitForSelector('#menu-levels [data-level]', { state: 'attached', timeout: 60000 });
    const keys = await page.evaluate(() =>
      [...document.querySelectorAll('#menu-levels [data-level]')].map((b) => b.dataset.level),
    );
    assert.equal(keys[0], '01-first-steps');
    assert.ok(keys.includes('collateral-damage') && keys.includes('barrels-test'));
    assert.ok(!keys.some((key) => /^(\d+|extra-\d+)$/.test(key)), 'no numbers as identities');

    // A campaign level by its key; winning goes on to the next one by key, and unlocks it.
    await page.goto('http://localhost:3000/?level=01-first-steps&play=1');
    await ready();
    assert.equal(await page.locator('#level-intro-title').textContent(), '01. First Steps');
    assert.equal(await complete(), true);
    assert.equal(await page.evaluate(() => JellyProgress.furthest), '02-helping-hands');
    await page.locator('#win').waitFor({ state: 'visible' });
    await page.locator('#win-next').click();
    await page.waitForURL('**/?level=02-helping-hands&play=1');
    await ready();
    assert.equal(await page.evaluate(() => levelKey()), '02-helping-hands');

    // An extra level not in the catalog, by its key; its best time is kept by that key.
    await page.goto('http://localhost:3000/?level=barrels-test&play=1');
    await ready();
    assert.match(await page.locator('#level-intro-title').textContent(), /^E\d+\. /);
    assert.equal(await complete(), true);
    assert.notEqual(await page.evaluate(() => JellyProgress.bestTime('barrels-test')), null);
    // The editor opens on the map being played, handed over by file name.
    await page.keyboard.press('Escape');
    await page.locator('#open-editor').click();
    await page.waitForURL('**/editor.html');
    await page.waitForFunction(() => typeof model !== 'undefined');
    assert.equal(await page.evaluate(() => model.map.name), 'бочки-тест');

    // A number is no level: an address with one does not open whatever sits at that place.
    // (A page of its own: the editor asks before it is left.)
    const numbered = await browser.newPage();
    numbered.on('pageerror', (e) => errors.push(e.message));
    await numbered.goto('http://localhost:3000/?level=3&play=1');
    // The game itself never starts here, so wait on the page, not inside it.
    await numbered.waitForSelector('#loading-status >> text=Unknown level: 3');
    assert.match(await numbered.locator('#loading-status').textContent(), /Unknown level: 3/);
    assert.deepEqual(errors, []);
    console.log('PASS level keys: menu, address, next level, progress, editor hand-over');
  } finally {
    await browser.close();
  }
})();
