// HTTP hides navigator.gpu even on supported devices, including phones opening
// the development server over LAN. Diagnose the page context before the browser.
export async function requestAdapter(environment = globalThis) {
  if (environment.isSecureContext === false)
    throw Error(
      'WebGPU needs a secure connection. Open the game over HTTPS; a page it is embedded in must use HTTPS too. A plain HTTP address of a computer on the local network will not do.',
    );

  const browser = environment.navigator;
  const appleMobile =
    /iPhone|iPad|iPod/.test(browser.userAgent || '') ||
    (browser.platform === 'MacIntel' && browser.maxTouchPoints > 1);
  const hint = appleMobile
    ? 'iPhone and iPad need iOS/iPadOS 26 or newer. Update the system and open the game in Safari over HTTPS. Another browser on the same iOS version may not help.'
    : 'Update the browser to a version with WebGPU (Chrome, Edge or Safari 26+) and check that hardware acceleration is on.';

  if (!browser.gpu) throw Error('This browser has no WebGPU. ' + hint);
  const adapter = await browser.gpu.requestAdapter();
  if (!adapter) throw Error('The browser gave no WebGPU adapter. ' + hint);
  return adapter;
}
