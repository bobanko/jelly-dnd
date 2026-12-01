import { initPageI18n } from './i18n/page-i18n.js';
import { devMessages } from './i18n/locales/dev/index.js';
import { playProceduralSound, proceduralSoundCatalog, soundCatalog } from './game/sound-catalog.js';

// The page's text is English; Russian comes from the dev pages' dictionary.
initPageI18n({
  dictionaries: devMessages,
  place: (switcher) => {
    const back = document.querySelector('.sound-back'),
      actions = document.createElement('div');
    actions.className = 'page-actions';
    back.replaceWith(actions);
    actions.append(switcher, back);
  },
});

const categories = [
  ['interface', 'Interface'],
  ['jelly', 'Jellies'],
  ['mechanisms', 'Mechanisms'],
  ['magic', 'Magic'],
  ['combat', 'Combat and gear'],
  ['ambience', 'Scene and atmosphere'],
  ['signals', 'Procedural signals'],
];
const sounds = [...soundCatalog, ...proceduralSoundCatalog];
const catalog = document.querySelector('#sound-catalog');
const status = document.querySelector('#sound-status');
document.querySelector('#sample-count').textContent = String(soundCatalog.length);
document.querySelector('#procedural-count').textContent = String(proceduralSoundCatalog.length);

let current = null,
  audioContext = null;

for (const [category, label] of categories) {
  const items = sounds.filter((sound) => sound.category === category);
  if (!items.length) continue;
  const section = document.createElement('section');
  section.className = 'sound-group';
  section.setAttribute('aria-labelledby', 'sound-group-' + category);
  const heading = document.createElement('h2');
  heading.id = 'sound-group-' + category;
  heading.textContent = label;
  const grid = document.createElement('div');
  grid.className = 'sound-grid';
  items.forEach((sound) => grid.append(createCard(sound)));
  section.append(heading, grid);
  catalog.append(section);
}

function createCard(sound) {
  const article = document.createElement('article');
  article.className = 'sound-card';
  article.dataset.sound = sound.id;
  const button = document.createElement('button');
  button.className = 'sound-play';
  button.type = 'button';
  button.setAttribute('aria-label', 'Play: ' + sound.title);
  button.innerHTML = '<span aria-hidden="true">▶</span>';
  button.addEventListener('click', () => toggle(sound, button));
  const content = document.createElement('div');
  content.className = 'sound-card-content';
  const heading = document.createElement('h3');
  heading.textContent = sound.title;
  const description = document.createElement('p');
  description.textContent = sound.description;
  const meta = document.createElement('div');
  meta.className = 'sound-meta';
  if (sound.type === 'sample') {
    meta.append(tag(sound.id), tag('gain ' + sound.volume.toFixed(2)));
    if (sound.loop) meta.append(tag('loop'));
    const file = document.createElement('code');
    file.textContent = sound.file;
    content.append(heading, description, meta, file);
  } else {
    meta.append(tag(sound.id), tag('procedural'));
    if (sound.frequency) meta.append(tag(sound.frequency + ' Hz'));
    content.append(heading, description, meta);
  }
  // How far the sound has played; filled while it plays (see trackProgress).
  const progress = document.createElement('div');
  progress.className = 'sound-progress';
  progress.setAttribute('aria-hidden', 'true');
  progress.append(document.createElement('span'));
  article.append(button, content, progress);
  return article;
}

function tag(text) {
  const node = document.createElement('span');
  node.textContent = text;
  return node;
}

async function toggle(sound, button) {
  if (current?.sound === sound) {
    stopCurrent();
    return;
  }
  stopCurrent();
  const state = { sound, button, stop: () => {} };
  current = state;
  setPlaying(state, true);
  try {
    if (sound.type === 'sample') {
      const audio = new Audio('./assets/audio/' + sound.file);
      audio.volume = sound.volume;
      audio.loop = sound.loop;
      audio.currentTime = sound.trim ?? 0;
      state.stop = () => {
        audio.pause();
        audio.currentTime = 0;
      };
      audio.addEventListener('ended', () => finish(state), { once: true });
      await audio.play();
      // A looping sample restarts the bar on every lap.
      trackProgress(state, () =>
        audio.duration ? (audio.currentTime % audio.duration) / audio.duration : 0,
      );
    } else {
      const AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!AudioContextClass) throw Error('Web Audio API unavailable');
      audioContext ??= new AudioContextClass();
      await audioContext.resume?.();
      if (current !== state) return;
      const playback = playProceduralSound(audioContext, sound);
      state.stop = () => playback?.stop();
      state.timer = setTimeout(() => finish(state), sound.duration * 1000 + 80);
      const started = performance.now();
      trackProgress(state, () => (performance.now() - started) / (sound.duration * 1000));
    }
  } catch {
    if (current === state) {
      setPlaying(state, false);
      current = null;
      status.textContent = 'Could not play ' + sound.title;
    }
  }
}

function trackProgress(state, fraction) {
  const bar = state.button.closest('.sound-card').querySelector('.sound-progress span');
  const frame = () => {
    if (current !== state) return;
    bar.style.transform = `scaleX(${Math.max(0, Math.min(1, fraction()))})`;
    state.frame = requestAnimationFrame(frame);
  };
  frame();
}

function finish(state) {
  if (current !== state) return;
  setPlaying(state, false);
  current = null;
  status.textContent = 'Playback finished';
}

function stopCurrent() {
  if (!current) return;
  const state = current;
  current = null;
  clearTimeout(state.timer);
  state.stop();
  setPlaying(state, false);
  status.textContent = 'Playback stopped';
}

function setPlaying(state, playing) {
  if (!playing) {
    cancelAnimationFrame(state.frame);
    const bar = state.button.closest('.sound-card').querySelector('.sound-progress span');
    bar.style.transform = 'scaleX(0)';
  }
  state.button.classList.toggle('playing', playing);
  state.button.innerHTML = `<span aria-hidden="true">${playing ? '■' : '▶'}</span>`;
  state.button.setAttribute('aria-label', (playing ? 'Stop: ' : 'Play: ') + state.sound.title);
  state.button.closest('.sound-card').classList.toggle('playing', playing);
  if (playing) status.textContent = 'Playing: ' + state.sound.title;
}

addEventListener('pagehide', stopCurrent);
