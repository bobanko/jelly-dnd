// Rebuild the two soft lift samples with: node scripts/generate-lift-audio.js
// Deterministic synthesis: filtered friction, a quiet motor body, no impact transients.
import { writeFile } from 'node:fs/promises';

const sampleRate = 44100,
  duration = 1.25,
  frames = Math.round(sampleRate * duration);

function lowpass(cutoff) {
  const w = (2 * Math.PI * cutoff) / sampleRate,
    alpha = Math.sin(w) / Math.SQRT2,
    a0 = 1 + alpha,
    b0 = (1 - Math.cos(w)) / (2 * a0),
    b1 = 2 * b0,
    a1 = (-2 * Math.cos(w)) / a0,
    a2 = (1 - alpha) / a0;
  let x1 = 0,
    x2 = 0,
    y1 = 0,
    y2 = 0;
  return (x) => {
    const y = b0 * x + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    return y;
  };
}

function synthesize(direction) {
  const friction = lowpass(540),
    soften = lowpass(740),
    rumble = lowpass(85),
    samples = new Float64Array(frames);
  let seed = 0x6c696674,
    phase = 0;
  for (let i = 0; i < frames; i++) {
    // Both directions share the same texture; only the gentle pitch contour changes.
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const t = i / sampleRate,
      progress = t / duration,
      noise = soften(friction((seed / 0x100000000) * 2 - 1)),
      texture = noise - rumble(noise),
      pitch = direction > 0 ? 126 + 24 * progress : 150 - 24 * progress,
      attack = 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, t / 0.18)),
      release = 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, (duration - t) / 0.36)),
      motion = 0.96 + 0.04 * Math.sin(2 * Math.PI * 3.2 * t);
    phase += (2 * Math.PI * pitch) / sampleRate;
    samples[i] =
      (texture * 2.4 + 0.025 * Math.sin(phase) + 0.009 * Math.sin(phase * 1.98)) *
      attack *
      release *
      motion;
  }
  // Keep a restrained level and leave plenty of headroom, without hard clipping.
  const rms = Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / frames),
    peak = samples.reduce((max, x) => Math.max(max, Math.abs(x)), 0),
    gain = Math.min(0.1 / rms, 0.42 / peak),
    wav = Buffer.alloc(44 + frames * 2);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(sampleRate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(frames * 2, 40);
  samples.forEach((sample, i) => wav.writeInt16LE(Math.round(sample * gain * 32767), 44 + i * 2));
  return wav;
}

for (const [name, direction] of [
  ['up', 1],
  ['down', -1],
]) {
  const file = new URL(`../assets/audio/lift-${name}-soft.wav`, import.meta.url);
  await writeFile(file, synthesize(direction));
  console.log(`Saved ${file.pathname}`);
}
