// Draws the app icons from the skull of the victory screen (assets/icons/skull.svg):
//   app-*.png     the skull with its amber glow on the dungeon background, full bleed, for
//                 the home screen (apple-touch-icon) and the web app manifest (also maskable:
//                 the skull stays inside the safe circle);
//   favicon-32.png the bare skull on transparency, for browsers that take no SVG favicon.
// Run `pnpm run icons` after changing the skull. Needs Chrome, like the browser tests.
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const folder = path.resolve(import.meta.dirname, '..', 'assets', 'icons'),
  skull =
    'data:image/svg+xml;base64,' +
    fs.readFileSync(path.join(folder, 'skull.svg')).toString('base64');

// The glow and shadow of .run-skull in styles/style.css, scaled to the icon.
const app = (size) => `
  <body style="margin:0">
    <div style="width:${size}px;height:${size}px;display:grid;place-items:center;
      background:radial-gradient(circle at 50% 50%, #3a2a16 0%, #1a1d1c 46%, #101719 72%)">
      <img src="${skull}" style="width:${size * 0.6}px;height:${size * 0.6}px;
        filter:drop-shadow(0 0 ${size * 0.06}px #e9a83acc) drop-shadow(0 ${size * 0.02}px 0 #0009)">
    </div>
  </body>`;
const favicon = (size) => `
  <body style="margin:0;background:transparent">
    <img src="${skull}" style="display:block;width:${size}px;height:${size}px">
  </body>`;

const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
});
try {
  const page = await browser.newPage();
  for (const [name, html, size] of [
    ['app-180.png', app, 180],
    ['app-192.png', app, 192],
    ['app-512.png', app, 512],
    ['favicon-32.png', favicon, 32],
  ]) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(html(size));
    await page.locator('img').evaluate((img) => img.decode());
    await page.screenshot({
      path: path.join(folder, name),
      omitBackground: true,
      clip: { x: 0, y: 0, width: size, height: size },
    });
    console.log('assets/icons/' + name);
  }
} finally {
  await browser.close();
}
