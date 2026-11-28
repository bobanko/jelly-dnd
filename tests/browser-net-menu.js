// The online menu: creating a room in the lobby, the invite link, joining by a typed code, the
// guest's wait for its host, picking colours and hotseat keys, and the pause menu of a game.
// Needs the dev server (pnpm start) and Chrome with WebGPU. Runs between two pages of one
// browser (&relay=local), without the relay.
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
      errors = [];
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
      origin: 'http://localhost:3000',
    });
    let pages = 0;
    const open = async () => {
      const page = await context.newPage();
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
      });
      await page.addInitScript(() => localStorage.setItem('jelly-dnd.language', 'en'));
      // The host has finished level 1, so level 2 is open to it; the guest has played nothing.
      if (!pages++)
        await page.addInitScript(() =>
          localStorage.setItem(
            'jelly-dnd.progress.v2',
            JSON.stringify({
              version: 2,
              completed: ['01-first-steps.json'],
              unlocked: ['01-first-steps.json', '02-helping-hands.json'],
            }),
          ),
        );
      await page.goto('http://localhost:3000/?relay=local');
      await page.waitForFunction(() => sceneRenderer.ready && !loadingActive);
      return page;
    };
    const visible = (page, selector) => page.locator(selector).isVisible();

    // A page in the background draws no frames: poll it by the clock.
    const poll = { polling: 100 };
    // The guest typing a code nobody has opened yet waits for its host, with a way out.
    const early = await open();
    await early.locator('#show-online').click();
    await early.locator('#net-code').fill('zzzzz');
    await early.keyboard.press('Enter');
    await early.waitForFunction(() => sceneRenderer.ready && !loadingActive);
    await early.waitForFunction(() => !document.querySelector('#net-wait').hidden);
    assert.equal(await early.locator('#net-wait-code').innerText(), 'ZZZZZ');
    await early.screenshot({ path: 'artifacts/net-menu-waiting.png' });
    await early.close();

    // The host creates a room and lands in the lobby, driving every colour for now.
    const host = await open();
    await host.locator('#show-online').click();
    assert.equal(await visible(host, '#menu-online'), true);
    assert.equal(await visible(host, '#room-card'), false, 'no room before creating one');
    await host.screenshot({ path: 'artifacts/net-menu-online.png' });
    await host.locator('#net-create').click();
    await host.waitForURL(/\?level=lobby&play=1&room=[A-HJ-NP-Z2-9]{5}&host=1&relay=local$/);
    await host.waitForFunction(() => sceneRenderer.ready && !loadingActive && net?.session.ready);
    const code = await host.evaluate(() => net.room);
    assert.equal(await visible(host, '#lobby'), true);
    assert.equal(await host.locator('#lobby-room').innerText(), code);
    assert.equal(await host.evaluate(() => net.session.owners.join()), '0,0,0,0');
    // The pause menu carries the room's code and its invite link.
    await host.keyboard.press('Escape');
    assert.equal(await host.locator('#room-code').innerText(), code);
    await host.locator('#copy-invite').click();
    await host.waitForFunction(
      () => document.querySelector('#copy-invite').textContent === 'Link copied',
    );
    const link = await host.evaluate(() => navigator.clipboard.readText());
    assert.equal(link, `http://localhost:3000/?room=${code}&play=1&relay=local`);
    await host.keyboard.press('Escape');

    // The guest types the code (any case, with a stray space); a wrong one is refused.
    const guest = await open();
    await guest.locator('#show-online').click();
    await guest.locator('#net-code').fill('ab');
    await guest.keyboard.press('Enter');
    assert.equal(await visible(guest, '#net-join-error'), true);
    await guest.locator('#net-code').fill(' ' + code.toLowerCase());
    await guest.keyboard.press('Enter');
    // It follows the host into the lobby; the colours are dealt round-robin.
    await guest.waitForURL(new RegExp(`\\?level=lobby&play=1&room=${code}&relay=local$`));
    await guest.waitForFunction(
      () => net?.session.ready && net.session.owners.join() === '0,1,0,1',
      null,
      poll,
    );
    // Picking colours: the guest takes violet, the host green; the rest are dealt anew.
    await guest.locator('#lobby-slots [data-slot="3"] [data-lobby="take"]').click();
    await host.bringToFront();
    await host.waitForFunction(() => net.session.claimedBy(3) === 1, null, poll);
    await host.locator('#lobby-slots [data-slot="0"] [data-lobby="take"]').click();
    await guest.waitForFunction(() => net.session.owners.join() === '0,0,1,1', null, poll);
    assert.equal(
      await guest.locator('#lobby-slots [data-slot="0"] .lobby-owner').textContent(),
      'Hostpicked',
    );
    assert.equal(await guest.locator('#lobby-slots [data-slot="0"] button').count(), 0);
    // Two jellies on the host's keyboard: blue takes WASD, green moves to the arrows.
    const keysOf = (page, slot) =>
      page.evaluate((slot) => {
        const player = players.findIndex((p) => p.slot === slot);
        return Object.entries(movementKeys)
          .filter(([, [owner]]) => owner === player)
          .map(([key]) => key)
          .sort()
          .join();
      }, slot);
    assert.match(await keysOf(host, 0), /KeyW/);
    await host.locator('#lobby-slots [data-slot="1"] label:has(input[value="0"])').click();
    assert.match(await keysOf(host, 1), /KeyW/);
    assert.match(await keysOf(host, 0), /ArrowUp/);
    await host.screenshot({ path: 'artifacts/net-lobby-host.png' });
    await guest.screenshot({ path: 'artifacts/net-lobby-guest.png' });

    // The host picks a level from the pause menu; both end up on it, a jelly each.
    await host.keyboard.press('Escape');
    await host.locator('#show-levels').click();
    await host.locator('[data-level="1"]').click();
    await host.waitForURL(new RegExp(`\\?level=1&play=1&room=${code}&host=1&relay=local$`));
    await host.waitForFunction(() => sceneRenderer.ready && !loadingActive && net?.session.ready);
    await guest.waitForFunction(
      () => location.search.includes('level=1&') && net?.session.ready,
      null,
      poll,
    );
    await guest.waitForFunction(() => net.session.owners.join() === '0,1', null, poll);
    assert.equal(await host.evaluate(() => document.querySelector('#lobby').hidden), true);

    // A guest's pause menu: no level choice, no new game, a way to leave, the room's code.
    await guest.bringToFront();
    await guest.keyboard.press('Escape');
    assert.equal(await visible(guest, '#show-levels'), false);
    assert.equal(await visible(guest, '#show-online'), false);
    assert.equal(await guest.locator('#exit-to-menu').innerText(), 'LEAVE GAME');
    assert.equal(await guest.locator('#room-code').innerText(), code);
    await guest.screenshot({ path: 'artifacts/net-menu-guest-pause.png' });
    // The host's pause menu still offers the levels: picking one moves everybody.
    await host.bringToFront();
    await host.keyboard.press('Escape');
    assert.equal(await visible(host, '#show-levels'), true);
    assert.equal(await visible(host, '#room-card'), true);
    const guestPage = await guest.evaluate(() => performance.timeOrigin);
    await host.locator('#show-levels').click();
    await host.locator('[data-level="2"]').click();
    // The guest loads the host's new level, whatever its own progress.
    await guest.waitForURL(new RegExp(`\\?level=2&play=1&room=${code}&relay=local$`));
    await guest.waitForFunction(
      (before) => performance.timeOrigin !== before && net?.session.ready,
      guestPage,
      { polling: 100 },
    );
    assert.deepEqual(errors, []);
    console.log('online menu: ok');
  } finally {
    await browser.close();
  }
})();
