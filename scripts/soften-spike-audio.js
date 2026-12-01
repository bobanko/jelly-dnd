// Rebuild with: node scripts/soften-spike-audio.js (requires Chrome and Playwright).
// Preserve the original recordings; bake the filtering into WAVs so the game and gallery agree.
import { readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const browser = await chromium.launch({ headless: true, channel: 'chrome' });
try {
  const page = await browser.newPage();
  for (const [name, original] of [
    ['rise', 'spikes-2026-10-28T23-57-14-327Z.mp3'],
    ['retract', 'spikes-retract-2026-10-28T23-57-21-491Z.mp3'],
  ]) {
    const encoded = await readFile(new URL('../assets/audio/' + original, import.meta.url));
    const { channels, sampleRate, originalRms, filteredRms } = await page.evaluate(
      async (base64) => {
        const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)),
          decoder = new OfflineAudioContext(2, 1, 44100),
          buffer = await decoder.decodeAudioData(bytes.buffer),
          context = new OfflineAudioContext(
            buffer.numberOfChannels,
            buffer.length,
            buffer.sampleRate,
          ),
          source = context.createBufferSource(),
          filter = context.createBiquadFilter(),
          envelope = context.createGain();
        source.buffer = buffer;
        // Remove the piercing metallic scrape while keeping the mechanism audible.
        filter.type = 'lowpass';
        filter.frequency.value = 1800;
        // Web Audio expresses low-pass Q in dB; -3 dB gives a flat Butterworth response.
        filter.Q.value = -3;
        // Short fades soften the attack and avoid a click at either edge.
        envelope.gain.setValueAtTime(0, 0);
        envelope.gain.linearRampToValueAtTime(1, 0.012);
        envelope.gain.setValueAtTime(1, buffer.duration - 0.035);
        envelope.gain.linearRampToValueAtTime(0, buffer.duration);
        source.connect(filter).connect(envelope).connect(context.destination);
        source.start();
        const rendered = await context.startRendering(),
          channels = Array.from({ length: rendered.numberOfChannels }, (_, i) =>
            Array.from(rendered.getChannelData(i)),
          ),
          rms = (samples) => Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length);
        return {
          channels,
          sampleRate: rendered.sampleRate,
          originalRms: rms(buffer.getChannelData(0)),
          filteredRms: rms(channels[0]),
        };
      },
      encoded.toString('base64'),
    );
    const frames = channels[0].length,
      blockSize = channels.length * 2,
      wav = Buffer.alloc(44 + frames * blockSize);
    wav.write('RIFF', 0);
    wav.writeUInt32LE(wav.length - 8, 4);
    wav.write('WAVEfmt ', 8);
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(channels.length, 22);
    wav.writeUInt32LE(sampleRate, 24);
    wav.writeUInt32LE(sampleRate * blockSize, 28);
    wav.writeUInt16LE(blockSize, 32);
    wav.writeUInt16LE(16, 34);
    wav.write('data', 36);
    wav.writeUInt32LE(frames * blockSize, 40);
    for (let i = 0; i < frames; i++)
      channels.forEach((samples, channel) => {
        const sample = Math.max(-1, Math.min(1, samples[i]));
        wav.writeInt16LE(Math.round(sample * 32767), 44 + i * blockSize + channel * 2);
      });
    const file = new URL(`../assets/audio/spikes-${name}-soft.wav`, import.meta.url);
    await writeFile(file, wav);
    console.log(
      `Saved ${file.pathname}: ${(frames / sampleRate).toFixed(3)}s, RMS ${(20 * Math.log10(filteredRms / originalRms)).toFixed(1)} dB relative to original`,
    );
  }
} finally {
  await browser.close();
}
