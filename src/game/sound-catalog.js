// `loop` is true to loop the whole file, or [start, end] in seconds to loop only that part
// (a recording whose ends fade in or out). `trim` skips that many seconds at the start.
const sample = (id, file, volume, category, title, description, loop = false, trim = 0) => ({
  id,
  file,
  volume,
  category,
  title,
  description,
  loop: !!loop,
  ...(Array.isArray(loop) ? { loopRegion: loop } : {}),
  ...(trim ? { trim } : {}),
  type: 'sample',
});

export const soundCatalog = [
  sample(
    'uiMove',
    'ui-move-muted-click.wav',
    0.1,
    'interface',
    'Menu navigation',
    'A short neutral toneless micro-click when the selected button changes.',
  ),
  sample(
    'uiConfirm',
    // The menu's move click played at 0.6 speed: the same family, lower and a little longer.
    'ui-confirm-low-click.wav',
    0.16,
    'interface',
    'Confirm',
    'The same micro-click as menu navigation, only lower: a button press.',
  ),
  sample(
    'skullCrack',
    'skull-crack-2026-10-31T04-08-13-562Z.mp3',
    0.42,
    'interface',
    'Skull crack',
    'Plays as a lost skull breaks on the win screen.',
  ),
  sample(
    'land',
    'jelly-land-2026-10-29T00-18-45-533Z.mp3',
    0.5,
    'jelly',
    'Landing',
    'The main compact thud of a jelly on a surface.',
  ),
  sample(
    'jellySlap',
    'jelly-slap-2026-10-31T04-10-52-826Z.mp3',
    0.24,
    'jelly',
    'Jelly slap',
    'A soft slap of a jelly on the floor as it lands or tumbles.',
    false,
    // The recording opens with a faint first knock 60 ms before the slap itself, which made
    // a late double "ta-dum": it starts in the quiet just before the slap.
    0.122,
  ),
  sample(
    'jellyWobble',
    'jelly-wobble-2026-10-31T04-10-50-817Z.mp3',
    0.3,
    'jelly',
    'Jellies collide',
    'A short wobble as two jellies first touch.',
  ),
  sample(
    'death',
    'jelly-death-2026-10-28T23-58-40-459Z.mp3',
    0.35,
    'jelly',
    'Jelly death',
    'Goes with a hero broken by a trap or an attack.',
  ),
  sample(
    'crateSlide',
    'crate-slide-muted.wav',
    0.36,
    'mechanisms',
    'Crate on stone',
    'An even, muffled, low scrape without creaks while a jelly pushes a crate or a barrel.',
    true,
  ),
  sample(
    'barrelRoll',
    'barrel-roll-heavy.wav',
    0.42,
    'mechanisms',
    'Rolling barrel',
    'The clear low wooden rumble of a heavy rolling barrel; louder the faster it goes.',
    [0.3, 2.4],
  ),
  sample(
    'crateLand',
    'crate-land-heavy.wav',
    0.56,
    'mechanisms',
    'Crate falls',
    'A clear, booming, dull thud with a low wooden resonance as a crate or barrel falls; louder from higher up.',
  ),
  sample(
    'crateBreak',
    'crate-break-muffled.wav',
    0.36,
    'mechanisms',
    'Crate breaks',
    'A soft muffled crunch of wood, with no sharp crack or boom, as a crate or barrel breaks beyond the level.',
  ),
  sample(
    'buttonPress',
    'button-press-stone-dry.wav',
    0.44,
    'mechanisms',
    'Plate pressed',
    'A single dry, dull knock of a stone plate with a slightly drawn-out body, no reverb.',
  ),
  sample(
    'buttonRelease',
    'button-release-stone-dry.wav',
    0.34,
    'mechanisms',
    'Plate released',
    'The same dry stone timbre and pitch as the press, with a softer start and a short decay; quieter than the press.',
  ),
  sample(
    'bridge',
    'bridge-hinge-open-soft-deep.wav',
    0.2,
    'mechanisms',
    'Bridge unfolds',
    'One short, deep, soft hinge creak as the bridge unfolds, with a rounded start and muffled overtones.',
  ),
  sample(
    'bridgeRetract',
    'bridge-hinge-close-soft-deep.wav',
    0.18,
    'mechanisms',
    'Bridge folds',
    'The soft deep unfolding creak in reverse, same timbre, as the bridge folds.',
  ),
  sample(
    'liftUp',
    'lift-up-soft.wav',
    0.16,
    'mechanisms',
    'Lift goes up',
    'A soft low rustle of machinery with a barely rising hum, easing in and out as the lift goes up.',
  ),
  sample(
    'liftDown',
    'lift-down-soft.wav',
    0.15,
    'mechanisms',
    'Lift goes down',
    'The same soft low rustle with a barely falling hum, easing in and out as the lift goes down.',
  ),
  sample(
    'rise',
    'spikes-rise-soft.wav',
    0.14,
    'mechanisms',
    'Spikes rise',
    'A muffled trap movement with a soft start and no sharp metallic ring.',
  ),
  sample(
    'retract',
    'spikes-retract-soft.wav',
    0.14,
    'mechanisms',
    'Spikes retract',
    'A soft muffled retraction of the spikes in the trap’s safe phase.',
  ),
  sample(
    'portal',
    'portal-woom-2026-11-02T00-52-50-493Z.mp3',
    0.5,
    'magic',
    'Teleport',
    'A low muffled magic whoom through a portal.',
  ),
  sample(
    'rune',
    'finish-rune-2026-10-29T00-11-31-512Z.mp3',
    0.68,
    'magic',
    'Finish rune',
    'A looping hum as a finish tile fills.',
    true,
  ),
  sample(
    'crystalEnergy',
    'crystal-energy-2026-10-31T04-16-13-233Z.mp3',
    0.11,
    'magic',
    'Crystal energy',
    'A background energy loop while a crystal casts its beam.',
    true,
  ),
  sample(
    'torchLight',
    'torch-swoosh-2026-10-31T04-16-08-164Z.mp3',
    0.26,
    'magic',
    'Torch lights',
    'A short whoosh of fire as a doused torch lights again.',
  ),
  sample(
    'torchOut',
    'torch-out-2026-10-31T03-00-53-239Z.mp3',
    1,
    'magic',
    'Torch goes out',
    'A quiet hiss as a jelly brushes the flame.',
  ),
  sample(
    'arrow',
    'skeleton-arrow-2026-10-29T00-02-23-396Z.mp3',
    0.26,
    'combat',
    'Skeleton shot',
    'An arrow in flight right after the archer shoots.',
  ),
  sample(
    'stoneWhoosh',
    'stone-whoosh-deep.wav',
    0.3,
    'ambience',
    'Flying stone',
    'A smooth, drawn-out, low whoosh of a massive stone cutting the air; while a level assembles it comes from where the stone flies in.',
  ),
  sample(
    'levelBuild',
    'level-build-2026-10-31T04-13-57-829Z.mp3',
    0.36,
    'ambience',
    'Level assembly',
    'Flying stones and a calm opening chord while the scene forms.',
  ),
  sample(
    'wind',
    'dungeon-wind-2026-10-28T23-31-02-885Z.mp3',
    0.08,
    'ambience',
    'Dungeon wind',
    'The constant, very quiet background of a level in play.',
    true,
  ),
];

export const soundClips = Object.fromEntries(
  soundCatalog.map(({ id, file, volume, loopRegion, trim }) => [
    id,
    trim
      ? [file, volume, loopRegion ?? null, trim]
      : loopRegion
        ? [file, volume, loopRegion]
        : [file, volume],
  ]),
);

const tone = (id, frequency, category, title, description) => ({
  id,
  frequency,
  category,
  title,
  description,
  duration: 0.2,
  type: 'tone',
});

export const proceduralSoundCatalog = [
  tone('fallTone', 95, 'signals', 'Fall into the abyss', 'A low signal as a jelly slips off.'),
  tone(
    'respawnFirst',
    300,
    'signals',
    'First jelly respawns',
    'The signal of the first hero coming back.',
  ),
  tone(
    'respawnOther',
    400,
    'signals',
    'Other jellies respawn',
    'A higher signal of the other heroes coming back.',
  ),
  tone('pickupTone', 720, 'signals', 'Item pickup', 'A high signal for picking up gear.'),
  tone('archerDeathTone', 180, 'combat', 'Skeleton defeated', 'A low signal as the archer breaks.'),
  tone('victoryTone', 640, 'signals', 'Victory', 'A short signal for finishing a level.'),
  tone('soundOnTone', 400, 'interface', 'Sound on', 'The test signal of the sound button.'),
  {
    id: 'woodHit',
    category: 'combat',
    title: 'Shield hit',
    description: 'A muffled wooden knock when a shield blocks or bashes.',
    duration: 0.2,
    type: 'wood',
    broken: false,
  },
  {
    id: 'woodBreak',
    category: 'combat',
    title: 'Shield broken',
    description: 'A longer wooden crack as a shield loses its last durability.',
    duration: 0.32,
    type: 'wood',
    broken: true,
  },
  {
    id: 'torchGong',
    category: 'magic',
    title: 'Every torch out',
    description:
      'A deep, dramatic gong stroke with heavy beats and a long metallic tail as the last torch of a level goes out.',
    duration: 7.5,
    type: 'gong',
  },
];

export function playProceduralSound(context, sound) {
  const now = context.currentTime;
  if (sound.type === 'tone') {
    const oscillator = context.createOscillator(),
      gain = context.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(sound.frequency, now);
    oscillator.frequency.exponentialRampToValueAtTime(sound.frequency * 0.6, now + 0.14);
    gain.gain.setValueAtTime(0.045, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start();
    oscillator.stop(now + 0.2);
    return { stop: () => stopNode(oscillator) };
  }
  if (sound.type === 'gong') {
    const duration = 7.5,
      master = context.createGain(),
      oscillators = [],
      partials = [
        [62, 0.085, 0.78],
        [86, 0.12, 1],
        [87.15, 0.052, 0.96],
        [121.7, 0.082, 0.9],
        [171.3, 0.06, 0.8],
        [239.4, 0.043, 0.68],
        [318.5, 0.03, 0.56],
        [427, 0.02, 0.42],
      ];
    master.gain.setValueAtTime(0.001, now);
    master.gain.exponentialRampToValueAtTime(1.62, now + 0.009);
    master.gain.exponentialRampToValueAtTime(0.28, now + duration * 0.72);
    master.gain.exponentialRampToValueAtTime(0.001, now + duration);
    master.connect(context.destination);
    partials.forEach(([frequency, volume, life], index) => {
      const oscillator = context.createOscillator(),
        gain = context.createGain(),
        end = now + duration * life;
      oscillator.type = index < 2 ? 'triangle' : 'sine';
      oscillator.frequency.setValueAtTime(frequency, now);
      oscillator.frequency.exponentialRampToValueAtTime(frequency * 0.975, end);
      gain.gain.setValueAtTime(volume, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, end);
      oscillator.connect(gain).connect(master);
      oscillator.start(now);
      oscillator.stop(end);
      oscillators.push(oscillator);
    });
    return { stop: () => oscillators.forEach(stopNode) };
  }
  if (sound.type !== 'wood') return null;
  const duration = sound.broken ? 0.3 : 0.18,
    buffer = context.createBuffer(1, Math.ceil(context.sampleRate * duration), context.sampleRate),
    samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) {
    const t = i / context.sampleRate,
      crack =
        Math.exp(-t * 95) +
        0.5 * Math.exp(-Math.abs(t - 0.018) * 420) +
        0.3 * Math.exp(-Math.abs(t - 0.045) * 380) +
        (sound.broken ? 0.6 * Math.exp(-Math.abs(t - 0.095) * 180) : 0);
    samples[i] = (Math.random() * 2 - 1) * crack;
  }
  const source = context.createBufferSource(),
    filter = context.createBiquadFilter(),
    gain = context.createGain(),
    thud = context.createOscillator(),
    body = context.createGain();
  source.buffer = buffer;
  filter.type = 'bandpass';
  filter.frequency.value = sound.broken ? 780 : 1050;
  filter.Q.value = 0.7;
  gain.gain.value = sound.broken ? 0.36 : 0.26;
  source.connect(filter).connect(gain).connect(context.destination);
  thud.type = 'triangle';
  thud.frequency.setValueAtTime(130, now);
  thud.frequency.exponentialRampToValueAtTime(60, now + 0.075);
  body.gain.setValueAtTime(0.055, now);
  body.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
  thud.connect(body).connect(context.destination);
  source.start(now);
  thud.start(now);
  thud.stop(now + 0.11);
  return { stop: () => (stopNode(source), stopNode(thud)) };
}

function stopNode(node) {
  try {
    node.stop();
  } catch {}
}
