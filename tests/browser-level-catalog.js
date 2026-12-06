import * as importedCatalog from '../levels/catalog.js';
import { chromium } from './browser-harness.js';
import fs from 'node:fs';
import assert from 'node:assert/strict';
(async () => {
  const browser = await chromium.launch({
    headless: true,
    executablePath:
      process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args: ['--enable-unsafe-webgpu', '--use-angle=d3d11'],
  });
  try {
    const page = await browser.newPage(),
      errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const catalog = structuredClone({ ...importedCatalog });
    catalog.standard.reverse();
    const first = catalog.standard[0],
      map = JSON.parse(fs.readFileSync('levels/' + first)),
      // Levels go by key, the file name without ".json"; numbers are only shown.
      firstKey = first.replace(/\.json$/i, ''),
      secondKey = catalog.standard[1].replace(/\.json$/i, '');
    map.name = 'Only in map';
    map.names = { ru: 'RU map title' };
    await page.route('**/levels/catalog.js', (route) =>
      route.fulfill({
        contentType: 'application/javascript',
        body: 'export const {version,standard,extra}=' + JSON.stringify(catalog) + ';',
      }),
    );
    await page.route('**/levels/' + first, (route) => route.fulfill({ json: map }));
    const ready = () =>
      page.waitForFunction(
        () =>
          typeof sceneRenderer !== 'undefined' &&
          sceneRenderer.ready &&
          !loadingActive &&
          !level.assembly,
      );
    await page.goto('http://localhost:3000/');
    await ready();
    // The title screen runs a menu scene; the campaign maps themselves are loaded.
    assert.equal(await page.evaluate(() => JellyLevels.standardLevel(1).name), 'Only in map');
    await page.locator('#show-levels').click();
    assert.equal(
      await page.locator(`[data-level-name="${firstKey}"]`).textContent(),
      'Only in map',
    );
    assert.equal(await page.locator(`[data-level="${firstKey}"]`).isEnabled(), true);
    assert.equal(await page.locator(`[data-level="${secondKey}"]`).isDisabled(), true);
    await page.keyboard.press('q');
    await page.locator('[data-language=ru]').click();
    await page.locator('#show-levels').click();
    assert.equal(
      await page.locator(`[data-level-name="${firstKey}"]`).textContent(),
      'RU map title',
    );
    await page.locator(`[data-level="${firstKey}"]`).click();
    await page.waitForURL('**/?level=' + firstKey + '&play=1');
    await ready();
    assert.equal(await page.locator('#level-intro-title').textContent(), '01. RU map title');
    await page.evaluate(() => {
      // Progression only: the reversed catalog starts with a hazardous level.
      for (const key of ['drones', 'archers', 'arrows', 'spikes']) world[key]?.splice(0);
      players.forEach((p) =>
        Object.assign(
          p,
          goals.find((g) => g.slot === p.slot),
          { vx: 0, vz: 0 },
        ),
      );
      soft.reset();
      finishHold = WIN_HOLD_SECONDS - 0.01;
      simulate(0.05);
    });
    await page.locator('#win').waitFor({ state: 'visible' }); // filled on the next frame
    assert.equal(await page.locator('#win-level-name').textContent(), '01. RU map title');
    await page.locator('#win-next').click();
    await page.waitForURL('**/?level=' + secondKey + '&play=1');
    await ready();
    assert.equal(
      await page.evaluate(() => definition.name),
      JSON.parse(fs.readFileSync('levels/' + catalog.standard[1])).name,
    );
    await page.goto('http://localhost:3000/editor.html');
    await page.waitForFunction(() => typeof model !== 'undefined' && previewRenderer?.ready);
    // Campaign maps fill the levels popup's first list; other files in levels/ follow.
    assert.equal(await page.locator('#campaign-levels button').count(), catalog.standard.length);
    assert.equal(await page.evaluate(() => sourceFilename), first);
    const next = catalog.standard[1],
      openLevel = async (file) => {
        await page.locator('#open-levels').click();
        await page.locator(`#levels-dialog [data-file="${file}"]`).click();
        assert.equal(await page.locator('#levels-dialog').evaluate((dialog) => dialog.open), false);
      };
    await openLevel(next);
    assert.equal(await page.evaluate(() => sourceFilename), next);
    assert.equal(
      await page.evaluate(() => model.map.name),
      JSON.parse(fs.readFileSync('levels/' + next)).name,
    );
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#export').click(),
    ]);
    assert.equal(download.suggestedFilename(), next);
    await page.reload();
    await page.waitForFunction(() => typeof model !== 'undefined');
    assert.equal(
      await page.locator('#levels-dialog [aria-current="true"]').getAttribute('data-file'),
      next,
    );
    assert.equal(await page.evaluate(() => sourceFilename), next);
    await openLevel(first);
    assert.equal(await page.evaluate(() => model.map.name), 'Only in map');
    await page.locator('#undo').click();
    assert.equal(
      await page.evaluate(() => model.map.name),
      JSON.parse(fs.readFileSync('levels/' + next)).name,
    );
    await page.locator('#new').click();
    const firstNewName = await page.locator('#level-name').inputValue();
    assert.match(firstNewName, /^[a-z]+-[a-z]+-\d+$/);
    assert.equal(await page.evaluate(() => sourceFilename), null);
    const [newExport] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#export').click(),
    ]);
    assert.equal(newExport.suggestedFilename(), firstNewName + '.json');
    await page.locator('#new').click();
    const secondNewName = await page.locator('#level-name').inputValue();
    assert.match(secondNewName, /^[a-z]+-[a-z]+-\d+$/);
    assert.notEqual(secondNewName, firstNewName);
    assert.deepEqual(errors, []);
    console.log(
      'PASS first-map startup, reordered catalog, map titles/translations, locks/next level, editor map picker, filename export, saved draft and undo',
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
