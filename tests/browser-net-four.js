// The lobby for four between two pages of one browser (&relay=local): the host creates a game
// for four; whoever presses a set of movement keys on either machine gets a jelly of their own,
// driven by those keys only. Needs the dev server (pnpm start) and Chrome with WebGPU.
import { chromium } from './browser-harness.js';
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
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } }),
      errors = [],
      poll = { polling: 100, timeout: 20000 };
    const open = async (url) => {
      const page = await context.newPage();
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
      });
      await page.addInitScript(() => localStorage.setItem('jelly-dnd.language', 'en'));
      await page.goto('http://localhost:3000/' + url);
      return page;
    };
    const ready = (page) =>
      page.waitForFunction(() => sceneRenderer.ready && !loadingActive && net?.session.ready);
    const press = async (page, key) => {
      await page.bringToFront();
      await page.keyboard.down(key);
      await page.waitForTimeout(80);
      await page.keyboard.up(key);
    };
    // Which player each key moves on this page, -1 for none.
    const driver = (page, key) => page.evaluate((key) => movementKeys[key]?.[0] ?? -1, key);

    const host = await open('?relay=local');
    // The menu works once the game has started (after the loader has read every map).
    await host.waitForFunction(() => typeof sceneRenderer !== 'undefined');
    await host.locator('#show-online').click();
    assert.equal(await host.locator('#net-create-4').innerText(), 'GAME FOR FOUR');
    await host.locator('#net-create-4').click();
    await host.waitForURL(/\?level=lobby-4&play=1&room=[A-HJ-NP-Z2-9]{5}&host=1&relay=local$/);
    await ready(host);
    const code = await host.evaluate(() => net.room);
    assert.equal(await host.evaluate(() => net.session.owners.join()), '-1,-1,-1,-1');
    assert.match(await host.locator('#lobby-next').innerText(), /WASD.*Join/s);
    // The host's D: WASD gets the first jelly, and only WASD moves it.
    await press(host, 'KeyD');
    await host.waitForFunction(() => net.session.owners[0] === 0, null, poll);
    assert.equal(await driver(host, 'KeyW'), 0);
    assert.equal(await driver(host, 'ArrowUp'), -1);

    // Two people at the guest: the arrows and IJKL, a jelly each.
    const guest = await open(`?room=${code}&play=1&relay=local`);
    await guest.waitForURL(new RegExp(`\\?level=lobby-4&play=1&room=${code}&relay=local$`));
    await ready(guest);
    await press(guest, 'ArrowLeft');
    await guest.waitForFunction(() => net.session.owners.filter((o) => o === 1).length === 1);
    await press(guest, 'KeyJ');
    await guest.waitForFunction(() => net.session.owners.join() === '0,1,1,-1', null, poll);
    assert.deepEqual(await guest.evaluate(() => net.session.keysets), [0, 1, 2, -1]);
    assert.equal(await driver(guest, 'ArrowUp'), 1);
    assert.equal(await driver(guest, 'KeyI'), 2);
    assert.equal(await driver(guest, 'KeyW'), -1, 'WASD is still free here');
    // Both screens agree on who drives what, and the panel shows each jelly's keys.
    await host.waitForFunction(() => net.session.owners.join() === '0,1,1,-1', null, poll);
    await guest.waitForFunction(() => document.querySelectorAll('#lobby .lobby-keys').length === 3);
    assert.equal(
      await guest.locator('#lobby-slots li').nth(3).locator('.lobby-owner').innerText(),
      'Free',
    );
    // The guest's arrows really move its jelly on the host's screen too.
    const before = await host.evaluate(() => players[1].x);
    await guest.bringToFront();
    await guest.keyboard.down('ArrowLeft');
    await guest.waitForTimeout(600);
    await guest.keyboard.up('ArrowLeft');
    await host.waitForFunction((x) => Math.abs(players[1].x - x) > 0.05, before, poll);
    await guest.screenshot({ path: 'artifacts/net-lobby-four.png' });
    assert.deepEqual(errors, []);
    console.log('lobby for four: ok');
  } finally {
    await browser.close();
  }
})();
