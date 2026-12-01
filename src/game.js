import JellyLevels from './world/levels.js';
import { i18n as JellyI18n } from './i18n/i18n.js';
import * as JellyGPU from './renderer/index.js';
import * as JellySoftBody from './world/soft-body.js';
import * as JellyPhysics from './world/physics.js';
import * as JellyEffects from './game/game-effects.js';
import { prepareShapeChunks } from './game/chunk-shapes.js';
import {
  GameAudio,
  JellyCollisionSounds,
  MechanismSounds,
  SpikeSounds,
} from './game/game-audio.js';
import { playProceduralSound } from './game/sound-catalog.js';
import * as JellySharedCamera from './camera/shared-camera.js';
import * as LevelCamera from './camera/level-camera.js';
import { CameraShake } from './camera/camera-shake.js';
import { createMenuScene } from './game/menu-scene.js';
import { syncBeholderGlyphs } from './game/beholder-glyphs.js';
import { TouchSticks } from './game/touch-sticks.js';
import { seatsBySide } from './game/control-seats.js';
import { menuOnly as JellyMenuOnly, progress as JellyProgress } from './runtime-context.js';
import { createNet, newRoomCode, parseRoomCode, inviteLink } from './net/index.js';
import { pace, CHECK_EVERY } from './net/lockstep.js';
import { captureState, restoreState } from './net/snapshot.js';
import { hashBodies } from './net/state-hash.js';

const tr = (key) => JellyI18n?.t(key) ?? key;
let menuOpen = false,
  hasPlayed = false,
  menuHelp = false,
  menuLevelSelect = false,
  menuOnline = false,
  // The room code chosen with "Create game", while its host picks the first level.
  hostingRoom = null,
  menuSelected = 0;
let winShown = false,
  winSelected = 0;
let restartTransition = null;
let loadingActive = false,
  leaving = false,
  loadingFailed = false,
  loadingStage = 'loadingGraphics',
  autoZoom = 1;
const netStarted = globalThis.performance?.now() ?? 0;
const NET_ASK_SECONDS = 3,
  // What a guest may ask the host for: the key it pressed and the name of the action.
  NET_ASKS = { restart: ['R', 'helpRestart'], undo: ['Z', 'helpUndo'] };
let netLagMarks = [],
  netAskMarks = [],
  netAsks = [], // per machine: what it asks the host for and the game time it shows until
  netIdle = true, // nobody held a movement key on the last network tick
  // Machine driving each jelly (-1: nobody), as of the last order applied in the tick stream,
  // so every machine agrees on it tick for tick. null off line: all of them are driven.
  netOwners = null,
  netReplaying = false;
let playerHints = [],
  spawnGlyphs = [],
  spawnOutlines = null;
let cameraIntro = null;
const SVG_NS = 'http://www.w3.org/2000/svg';
const canvas = document.querySelector('#scene');
const reducedMotion =
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const sceneRenderer = new JellyGPU.Renderer(canvas, JellySoftBody);
let W,
  H,
  DPR,
  scale,
  angle = 0,
  targetAngle = 0,
  last = 0,
  time = 0,
  moves = 0,
  history = [],
  won = false,
  finishHold = 0,
  audioOn = readAudioPreference(),
  audio;
const WIN_HOLD_SECONDS = 1;
const LEVEL_ASSEMBLY_SECONDS = 3.2;
const N = 12,
  colors = JellyLevels.characters.map((p) => p.color),
  names = JellyLevels.characters.map((p) => p.name);
let zoom = 1;
// The manual zoom tops out at 180%, raised on big levels so the closest view is as close as
// on the smallest ones (see SharedCamera.CLOSE_ZOOM).
let zoomCeiling = 1.8;
let fpsElapsed = 0,
  fpsFrames = 0;
const menuOnly = JellyMenuOnly === true;
const menuScene = createMenuScene(reducedMotion);
let mapError = null,
  definition;
try {
  let search = globalThis.location?.search || '';
  const requested = /(?:^|[?&])level=([\w-]+)(?:&|$)/.exec(search)?.[1];
  // A guest in a network room follows the host, whatever its own progress.
  const guest = /(?:^|[?&])room=/.test(search) && !/(?:^|[?&])host=1(?:&|$)/.test(search);
  if (
    requested &&
    ['campaign', 'dark'].includes(JellyLevels.levelKind(requested)) &&
    JellyProgress &&
    !guest &&
    !JellyProgress.canPlay(requested)
  ) {
    search = '?level=' + JellyLevels.campaignKeys[0];
    globalThis.history.replaceState(null, '', search);
  }
  definition = menuOnly
    ? JellyLevels.blank()
    : JellyLevels.forGame(
        search.includes('level=editor') ? globalThis.localStorage : undefined,
        search,
      );
} catch (error) {
  mapError = error.message;
  definition = JellyLevels.read(JellyLevels.level(JellyLevels.campaignKeys[0]));
}
const runtime = menuOnly
  ? menuScene
  : JellyLevels.instantiate(definition, JellyPhysics, JellySoftBody);
const { start, players, crates, bodies, plates, goals, bridges, floor, world, soft } = runtime;
// Network play (see src/net/index.js); null when playing on one machine.
const net =
  menuOnly || mapError || /(?:^|[?&])level=editor(?:&|$)/.test(globalThis.location?.search || '')
    ? null
    : createNet(
        globalThis.location?.search || '',
        players.length,
        levelKey(),
        players.map((p, i) => p.slot ?? i),
        { pressToJoin: JellyLevels.lobbyPlayers(levelKey()) === 4 },
      );
const gameAudio = new GameAudio(() => (audio ??= new AudioContext()));
const spikeSounds = new SpikeSounds();
const mechanismSounds = new MechanismSounds();
const jellyCollisionSounds = new JellyCollisionSounds();
spikeSounds.reset(world);
mechanismSounds.reset(world, bodies);
jellyCollisionSounds.reset(players);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) gameAudio.setActive(false);
});
let followedPlayer = 0;
let runSeconds = 0,
  runDeaths = players.map(() => 0);
const camera = {
  x: start[0].x,
  z: start[0].z,
  targetY: start[0].y || 0,
  focusHeight: (start[0].y || 0) + 0.42,
  mode: 'perspective',
  pitch: LevelCamera.settings(definition).pitch,
  fov: 45,
};
const cameraPitches = { ortho: 30, perspective: camera.pitch };
let targetPitch = camera.pitch,
  orbitGesture = null;
const effects = new JellyEffects.System({ reducedMotion });
const cameraShake = new CameraShake({ reducedMotion });
const level = { ...runtime, effects, won: false, finishProgress: 0, reducedMotion };
const heldKeys = new Set();
// Movement keys physically held down. A fall drops a jelly's keys from heldKeys; those still
// down here drive it again once it lands, without pressing them anew.
const downKeys = new Set();
const keySets = {
  KeyW: [0, 0, -1],
  KeyS: [0, 0, 1],
  KeyA: [0, -1, 0],
  KeyD: [0, 1, 0],
  ArrowUp: [1, 0, -1],
  ArrowDown: [1, 0, 1],
  ArrowLeft: [1, -1, 0],
  ArrowRight: [1, 1, 0],
  KeyI: [2, 0, -1],
  KeyK: [2, 0, 1],
  KeyJ: [2, -1, 0],
  KeyL: [2, 1, 0],
  KeyT: [3, 0, -1],
  KeyG: [3, 0, 1],
  KeyF: [3, -1, 0],
  KeyH: [3, 1, 0],
  Numpad8: [4, 0, -1],
  Numpad5: [4, 0, 1],
  Numpad4: [4, -1, 0],
  Numpad6: [4, 1, 0],
};
// Assign controls by the active roster's order, independently of character colour. In network
// play the roster is the jellies this machine drives; the others have no keys here.
let controlOwners, movementKeys;
// Hotseat seats: seat 0 is WASD, 1 the arrows, 2 IJKL, 3 TFGH, 4 the numpad (two jellies share
// them as WASD+TFGH and arrows+IJKL+numpad). Off line the seats go by where the jellies stand
// on screen (see control-seats.js). In network play this machine's jellies take seats in the
// order of their colours here, as they were walked onto the lobby's pads; others keep the
// roster order after them.
const SEAT_KEY = 'jelly-dnd.controls.seats';
function readSeats() {
  try {
    const seats = JSON.parse(globalThis.localStorage?.getItem(SEAT_KEY) || '[]');
    return Array.isArray(seats) ? seats.filter(Number.isInteger) : [];
  } catch {
    return [];
  }
}
// Remembers the colours of this machine's jellies in seat order (`local`, as localJellies
// gives them), ahead of colours remembered from before.
function rememberSeats(local) {
  const order = local.map((i) => players[i].slot ?? i);
  try {
    globalThis.localStorage?.setItem(
      SEAT_KEY,
      JSON.stringify([...order, ...readSeats().filter((s) => !order.includes(s))]),
    );
  } catch {}
}
// Jellies the host drives for a machine that is away come after its own: its own keep their keys.
function localJellies() {
  const seats = readSeats(),
    rank = (i) => {
      const at = seats.indexOf(players[i].slot ?? i);
      return (at < 0 ? seats.length + i : at) + (net?.session.covering(i) ? 2 * players.length : 0);
    };
  return players
    .map((_, i) => i)
    .filter((i) => !net || net.session.owns(i))
    .sort((a, b) => rank(a) - rank(b));
}
function assignControls() {
  const local = localJellies(),
    keysOf = (i) => (net ? (net.session.keysets[i] ?? -1) : -1),
    fixed = local.filter((i) => keysOf(i) >= 0);
  if (fixed.length) {
    // Keys chosen by pressing them (the lobby for four, and the levels after it): each such
    // jelly keeps its own set; any other jelly here takes the sets nobody holds.
    const rest = local.filter((i) => keysOf(i) < 0);
    controlOwners = [-1, -1, -1, -1, -1];
    for (const i of fixed) controlOwners[keysOf(i)] = i;
    controlOwners = controlOwners.map((owner) => (owner < 0 && rest.length ? rest.shift() : owner));
  } else if (!net)
    // One keyboard: key sets by where the jellies stand in the level's own view at the start.
    controlOwners = seatsBySide(
      players,
      LevelCamera.angle(definition),
      LevelCamera.settings(definition).pitch,
    );
  else
    controlOwners =
      local.length === 1
        ? [0, 0, 0, 0, 0].map(() => local[0])
        : local.length === 2
          ? [0, 1, 1, 0, 1].map((k) => local[k])
          : [0, 1, 2, 3, 4].map((i) => local[i] ?? -1);
  movementKeys = Object.fromEntries(
    Object.entries(keySets)
      .map(([key, [set, x, z]]) => [key, [controlOwners[set], x, z]])
      .filter(([, value]) => value[0] >= 0),
  );
}
assignControls();
let accumulator = 0;
function resize() {
  W = innerWidth;
  H = innerHeight;
  DPR = Math.min(devicePixelRatio, 2);
  scale = Math.min(W / 16, H / 12) * zoom * autoZoom;
}
addEventListener('resize', resize);
resize();
function gameplayCamera() {
  return menuOpen ? camera : cameraShake.camera(camera);
}
function project(x, y, z) {
  return JellyGPU.projectPoint(
    JellyGPU.cameraFrame(gameplayCamera(), angle, W, H, scale),
    x,
    y,
    z,
    W,
    H,
  );
}
function active(i) {
  return world.active(i, players);
}
function readAudioPreference() {
  try {
    return globalThis.localStorage?.getItem('jelly-dnd.audio.enabled') === 'true';
  } catch {
    return false;
  }
}
function updateSoundButton() {
  const button = document.querySelector('#sound');
  button.setAttribute('aria-pressed', String(audioOn));
  button.title = tr(audioOn ? 'Mute sound' : 'Enable sound');
  button.setAttribute('aria-label', button.title);
}
function resumeAudio() {
  if (audioOn && audio?.state === 'suspended') audio.resume().catch(() => {});
}
// A saved preference restores the switch immediately; user input unlocks browser audio.
addEventListener('pointerdown', resumeAudio, { capture: true });
addEventListener('keydown', resumeAudio, { capture: true });
function tone(freq) {
  if (!audioOn || netReplaying) return;
  audio ??= new AudioContext();
  if (audio.state === 'suspended') return;
  playProceduralSound(audio, { type: 'tone', frequency: freq });
}
function respawnTone(player) {
  tone(player ? 400 : 300);
}
function woodHit(broken = false) {
  if (!audioOn || netReplaying) return;
  audio ??= new AudioContext();
  if (audio.state === 'suspended') return;
  playProceduralSound(audio, { type: 'wood', broken });
}
function gong() {
  if (!audioOn || netReplaying) return;
  audio ??= new AudioContext();
  if (audio.state === 'suspended') return;
  playProceduralSound(audio, { type: 'gong' });
}
function updateUI() {
  document.querySelector('#moves').textContent = String(moves).padStart(2, '0');
  // Finishing the lobby starts the game (startFromLobby): no win screen.
  document.querySelector('#win').hidden = !won || inLobby();
  document.body?.classList.toggle('level-won', won && !inLobby());
  if (won && !winShown && JellyI18n && !inLobby()) {
    refreshWin();
    selectWinItem(1);
  }
  winShown = won;
  const lost = players.findIndex((p) => !JellyPhysics.alive(p)),
    moving = world.lifts.some(
      (l) =>
        Math.abs(l.target - l.height) > 0.01 &&
        players.some((p) => Math.abs(p.x - l.x) < 0.4 && Math.abs(p.z - l.z) < 0.4),
    );
  document.querySelector('#status').textContent = won
    ? tr('All runes awakened')
    : lost >= 0
      ? `${tr(names[players[lost].slot])} ${players[lost].state === 'falling' ? tr('is falling…') : players[lost].deathReason === 'spikes' ? tr('hit the spikes. Respawning…') : tr('is respawning…')}`
      : finishHold > 0
        ? tr('The runes are filling with light…')
        : players.some((p) => p.portalBlocked)
          ? tr('Portal exit blocked')
          : moving
            ? tr('The lift is moving')
            : players.some((p) => p.portalFlash > 0)
              ? tr('Teleporting')
              : active(0) || active(1)
                ? tr('Magic bridge raised')
                : tr('The sanctum awaits');
}
function focusPlayer(i) {
  if (players[i]) followedPlayer = i;
}
function clearGoalVisuals() {
  level.won = false;
  level.finishProgress = 0;
  sceneRenderer.goalGlowStrength = [];
  sceneRenderer.goalWinGlow = 0;
  sceneRenderer.goalSealVisibility = 0;
}
// Easter egg: a jelly brushing a wall torch snuffs it out. It stays dark until a jelly dies;
// that sacrifice lights every extinguished torch. Visual only: torchLight scales flame/light.
const TORCH_GONG_DELAY = 2;
let torchStates = [],
  torchGongCountdown = null;
function updateTorches(dt) {
  const torches = (world.torches || []).slice(0, 8);
  if (torchStates.length !== torches.length) {
    torchStates = torches.map(() => ({ lit: 1, out: false }));
    torchGongCountdown = null;
  }
  level.torchLight = torchStates.map((s) => s.lit);
  if ((menuOpen && !net) || level.assembly || loadingActive) return;
  torches.forEach((torch, i) => {
    const s = torchStates[i],
      flame = JellyLevels.torchFrame(torch).light,
      touched = players.some(
        (p) =>
          JellyPhysics.alive(p) &&
          Math.abs(p.x - flame[0]) < 0.48 &&
          Math.abs(p.z - flame[2]) < 0.48 &&
          Math.abs((p.y || 0) + 0.42 - flame[1]) < 0.55,
      );
    if (touched) {
      if (!s.out) {
        s.out = true;
        effects.burst({ type: 'torchOut', position: flame }, players, soft);
        gameAudio.play('torchOut');
        if (torchStates.every((state) => state.out)) {
          torchGongCountdown = TORCH_GONG_DELAY;
          // The necromancer's eyes in the room go blind: his dungeon holds its breath.
          gameAudio.setWindLevel(DARK_WIND);
        }
      }
    }
    const target = s.out ? 0 : 1;
    s.lit = reducedMotion
      ? target
      : s.lit + (target - s.lit) * (1 - Math.exp(-dt * (s.out ? 14 : 3)));
    if (Math.abs(target - s.lit) < 0.002) s.lit = target;
  });
  if (torchGongCountdown !== null) {
    torchGongCountdown -= dt;
    if (torchGongCountdown <= 0) {
      torchGongCountdown = null;
      if (torchStates.length && torchStates.every((state) => state.out)) {
        gong();
        // The first time ever he only wonders where they went; after that he knows.
        necromancerSays(
          JellyProgress && !JellyProgress.discovered && !torchesWentOut
            ? 'necroWhere'
            : NECRO_DARK[torchesWentOut % NECRO_DARK.length],
        );
        torchesWentOut++;
      }
    }
  }
}
function relightTorches() {
  const torches = (world.torches || []).slice(0, 8),
    wasDark = torchesOut();
  let relit = false;
  torchStates.forEach((state, i) => {
    if (!state.out || !torches[i]) return;
    state.out = false;
    effects.burst(
      { type: 'torchLit', position: JellyLevels.torchFrame(torches[i]).light },
      players,
      soft,
    );
    relit = true;
  });
  if (relit) {
    torchGongCountdown = null;
    gameAudio.play('torchLight');
    gameAudio.setWindLevel(1);
    // Every torch burns again: he sees the room, and them, once more.
    if (wasDark) necromancerSays('necroThere');
  }
  return relit && wasDark;
}
// The dungeon talks back: a line under the run's skulls, fading after a few seconds. The
// necromancer watches through the torches (dry, mock-caring, a game master amused by his
// dice); the skeleton and the beholder may speak here too one day (data-speaker). Lines are
// picked from what happened (counts, never chance), so every screen in a network game shows
// the same one.
const NECRO_DARK = ['necroDark1', 'necroDark2', 'necroDark3'],
  NECRO_DEATH = ['necroDeath1', 'necroDeath2', 'necroDeath3', 'necroDeath4', 'necroDeath5'],
  // The wind's loudness while every torch is out.
  DARK_WIND = 0.3;
let torchesWentOut = 0;
function necromancerSays(key) {
  speak('necromancer', key);
}
function speak(speaker, key) {
  if (!JellyI18n || menuOnly || netReplaying) return;
  const line = document.querySelector('#speech-line');
  line.dataset.speaker = speaker;
  line.textContent = '«' + tr(key) + '»';
  line.hidden = false;
  // Restart the fade for a line that follows another.
  line.classList.remove('speaking');
  void line.offsetWidth;
  line.classList.add('speaking');
}
// A remark on the first death of a run and on every third after it, unless the torches
// relighting already drew one.
function necromancerOnDeath() {
  const total = runDeaths.reduce((sum, deaths) => sum + deaths, 0);
  if (inLobby() || (total !== 1 && total % 3)) return;
  const seed = [...levelKey()].reduce((sum, char) => sum + char.charCodeAt(0), 0);
  necromancerSays(NECRO_DEATH[(seed + Math.floor(total / 3)) % NECRO_DEATH.length]);
}
// Whether this run has put out every torch of the level (one at least).
function torchesOut() {
  return torchStates.length > 0 && torchStates.every((state) => state.out);
}
function reset(replayAssembly = false) {
  torchStates = [];
  torchGongCountdown = null;
  gameAudio.setWindLevel(1);
  players.forEach((p, i) =>
    Object.assign(p, start[i], {
      spawn: { ...start[i] },
      state: 'alive',
      y: start[i].y || 0,
      vy: 0,
      deaths: 0,
      respawnTimer: 0,
      respawnFlash: 0,
      rx: start[i].x,
      rz: start[i].z,
      bounce: 0,
      vx: 0,
      vz: 0,
      impact: 0,
      squish: 0,
      squishVelocity: 0,
      shield: null,
      shieldHP: 0,
      sword: null,
      facingX: 0,
      facingZ: 1,
      launchTimer: 0,
      bashCooldown: 0,
      attackTime: 0,
      attackCooldown: 0,
    }),
  );
  crates.forEach((p) =>
    Object.assign(p, p.spawn, {
      y: p.spawn.y || 0,
      state: 'alive',
      vx: 0,
      vy: 0,
      vz: 0,
      deaths: 0,
      respawnTimer: 0,
      appearTime: 2,
      portalAppearPending: false,
    }),
  );
  runSeconds = 0;
  runDeaths.fill(0);
  updateRunSkulls();
  history = [];
  moves = 0;
  won = false;
  finishHold = 0;
  heldKeys.clear();
  world.held.clear();
  world.resetFeatures();
  gameAudio.stop();
  spikeSounds.reset(world);
  mechanismSounds.reset(world, bodies);
  jellyCollisionSounds.reset(players);
  soft.reset();
  applyPlayer1Shape();
  effects.clear();
  cameraShake.clear();
  level.assembly = replayAssembly && !menuOnly && !reducedMotion ? { progress: 0 } : null;
  sceneRenderer.bridgeKey = undefined;
  accumulator = 0;
  players.forEach((p) =>
    Object.assign(p, {
      portalLock: null,
      portalCooldown: 0,
      portalFlash: 0,
      portalBlocked: false,
      deathReason: null,
    }),
  );
  clearGoalVisuals();
  sceneRenderer.platePress = [];
  focusPlayer(0);
  updateGameCamera(0, true);
  updateUI();
}
// In network play only the host undoes, for everybody on the same tick (`ordered`); a guest's
// Z asks it to.
function undo(ordered = false) {
  if (net && !ordered) {
    if (!net.session.host) return net.session.ask('undo');
    if (!history.length || won) return;
    heldKeys.clear();
    return net.session.command({ type: 'undo' }, { release: true });
  }
  if (!history.length) return;
  const previous = history.pop();
  effects.clear();
  cameraShake.clear();
  clearGoalVisuals();
  sceneRenderer.platePress = [];
  players.forEach((p, i) =>
    Object.assign(p, previous.players[i], {
      rx: previous.players[i].x,
      rz: previous.players[i].z,
      vx: previous.players[i].launchTimer ? previous.players[i].vx : 0,
      vz: previous.players[i].launchTimer ? previous.players[i].vz : 0,
      bounce: 0.2,
      impact: 0,
      squish: 0,
      squishVelocity: 0,
    }),
  );
  crates.forEach((p, i) =>
    Object.assign(p, previous.crates[i], {
      vx: 0,
      vy: 0,
      vz: 0,
      appearTime: 2,
      portalAppearPending: false,
    }),
  );
  world.held = new Set(previous.bridges);
  world.restoreFeatures(previous.features);
  gameAudio.stop();
  spikeSounds.reset(world);
  mechanismSounds.reset(world, bodies);
  jellyCollisionSounds.reset(players);
  soft.restore(bodies, previous.soft);
  bodies.forEach((p) => {
    if (!p.launchTimer) soft.get(p).velocities.forEach((v) => v.fill(0));
  });
  sceneRenderer.bridgeKey = undefined;
  heldKeys.clear();
  if (!net) accumulator = 0;
  moves--;
  won = false;
  finishHold = 0;
  updateUI();
}
function rememberMove() {
  history.push(snapshot());
  moves++;
  if (history.length > 256) history.shift();
}
function snapshot() {
  return {
    players: players.map((p) => ({ ...p, spawn: { ...p.spawn } })),
    crates: crates.map((p) => ({ ...p, spawn: { ...p.spawn } })),
    bridges: [...world.held],
    features: world.featureSnapshot(),
    soft: soft.snapshot(bodies),
  };
}
// Test rolling with Shift (see the roll-shift setting below) and whether a Shift key is down.
let rollByKey = false,
  rollKeyHeld = false;
function inputs() {
  const result = players.map(() => ({ x: 0, z: 0 }));
  for (const key of heldKeys) {
    const [i, x, z] = movementKeys[key];
    result[i].x += x;
    result[i].z += z;
  }
  const quarter = controlTurn().quarter;
  for (const v of result) for (let k = 0; k < quarter; k++) [v.x, v.z] = [v.z, -v.x];
  if (rollKeyHeld) for (const v of result) if (v.x || v.z) v.roll = true;
  return result;
}
// Movement keys follow the view actually on screen, however the camera was turned (keys,
// mouse orbit, intro). A key vector [x, z] is also its screen direction (x right, z down),
// turned by `quarter` quarter-turns onto the grid. W takes the grid axis whose screen heading
// is nearest to straight up leaning 2° right. On a diagonal view the two candidates mirror
// each other about the screen centre (about ±45°, more under a tilted camera), so W always
// goes up-right there, never up-left, with room to spare for rounding. The other keys follow.
const turnKey = ([x, z], quarter) => {
  for (let k = 0; k < quarter; k++) [x, z] = [z, -x];
  return [x, z];
};
const CONTROL_LEAN = (2 * Math.PI) / 180;
function controlTurn() {
  const y = camera.targetY ?? 0,
    frame = JellyGPU.cameraFrame(camera, angle, W, H, scale),
    origin = JellyGPU.projectPoint(frame, camera.x, y, camera.z, W, H),
    alongX = JellyGPU.projectPoint(frame, camera.x + 1, y, camera.z, W, H),
    alongZ = JellyGPU.projectPoint(frame, camera.x, y, camera.z + 1, W, H),
    // Screen direction of a grid vector [x, z].
    screen = ([x, z]) => {
      const sx = x * (alongX.x - origin.x) + z * (alongZ.x - origin.x),
        sy = x * (alongX.y - origin.y) + z * (alongZ.y - origin.y),
        length = Math.hypot(sx, sy) || 1;
      return [sx / length, sy / length];
    },
    keys = [
      [0, -1],
      [-1, 0],
      [0, 1],
      [1, 0],
    ];
  let quarter = 0,
    nearest = Infinity;
  for (let q = 0; q < 4; q++) {
    // Heading of W's move, clockwise from straight up.
    const [sx, sy] = screen(turnKey(keys[0], q)),
      off = Math.abs(Math.atan2(sx, -sy) - CONTROL_LEAN);
    if (off < nearest) [quarter, nearest] = [q, off];
  }
  // How far "up" sits from straight up on screen: past 22.5° the view is nearer a diagonal.
  const [ux] = screen(turnKey(keys[0], quarter));
  return {
    quarter,
    diagonal: Math.abs(ux) > Math.sin(Math.PI / 8),
    screen: keys.map((key) => screen(turnKey(key, quarter))),
  };
}
function simulate(dt, elapsed = dt) {
  // A network game has no private pause: the menu, a win and a restart leave the clock running.
  // The host holds the first tick until its level has assembled (see simulateNet), but keeps
  // talking meanwhile: guests hear it is alive, and orders such as a level choice go out.
  const active = net
    ? !(loadingActive || leaving || mapError)
    : !(
        loadingActive ||
        level.assembly ||
        menuOpen ||
        restartTransition ||
        won ||
        mapError ||
        document.hidden
      );
  // A machine catching up replays minutes in seconds: silently.
  netReplaying = Boolean(net) && !net.session.host && net.session.queued > 30;
  gameAudio.setActive(active && !won && !netReplaying && !document.hidden);
  gameAudio.updateWind();
  if (!active) return;
  if (net) simulateNet(dt);
  else {
    runSeconds += Math.max(0, elapsed);
    accumulator += Math.min(dt, 0.05);
    const input = inputs();
    while (accumulator >= JellyPhysics.STEP && !won) {
      stepWorld(input);
      accumulator -= JellyPhysics.STEP;
    }
  }
  players.forEach((p) => {
    p.rx = p.x;
    p.rz = p.z;
    p.bounce = Math.max(p.impact, Math.min(0.24, Math.hypot(p.vx, p.vz) * 0.07));
  });
  updateUI();
}
// One simulation tick and everything the game derives from it: sounds, effects, the win.
function stepWorld(input) {
  // Test rolling stays out of network play, whose inputs carry no roll key.
  world.rollByKey = !net && rollByKey;
  const events = world.step(bodies, input);
  updateEffortEffects(JellyPhysics.STEP, input);
  for (const { name } of jellyCollisionSounds.update(players)) gameAudio.play(name);
  gameAudio.setLoopLevel(
    'crateSlide',
    crates.reduce((level, crate) => {
      const speed = Math.hypot(crate.vx || 0, crate.vz || 0);
      return soft.get(crate).pushingCrate && world.supported(crate)
        ? Math.max(level, Math.min(1, speed / 0.9))
        : level;
    }, 0),
  );
  // A rolling barrel rumbles louder the faster it goes.
  gameAudio.setLoopLevel(
    'barrelRoll',
    crates.reduce((level, crate) => {
      const roll = soft.get(crate).roll;
      return roll && crate.state === 'alive'
        ? Math.max(level, Math.min(1, Math.hypot(crate.vx || 0, crate.vz || 0) / 3))
        : level;
    }, 0),
  );
  gameAudio.setLoopLevel(
    'crystalEnergy',
    world.droneBeams?.length ? Math.min(1, 0.65 + (world.droneBeams.length - 1) * 0.12) : 0,
  );
  for (const { name, spike } of spikeSounds.update(world)) {
    const distance = Math.min(...players.map((p) => Math.hypot(p.x - spike.x, p.z - spike.z)));
    if (distance < 8) gameAudio.play(name, 1 / (1 + distance * 0.3));
  }
  for (const { name, object } of mechanismSounds.update(world, bodies)) {
    const distance = Math.min(...players.map((p) => Math.hypot(p.x - object.x, p.z - object.z)));
    if (distance < 8)
      gameAudio.play(
        name,
        1 / (1 + distance * 0.25),
        name === 'bridge' || name === 'bridgeRetract' ? 0.14 : 0,
      );
  }
  for (const event of events) {
    // A destroyed crate comes back the way it first arrived: a flash, then a drop.
    // A crate or barrel materialises where it comes back (see solidFS), with a flash.
    if (event.type === 'respawn' && bodies[event.player]?.kind === 'crate') {
      bodies[event.player].appearTime = 0;
      // The same chime a jelly makes when it appears.
      respawnTone(0);
      effects.burst(
        { type: 'crateTeleport', center: crateFlashCenter(bodies[event.player], 0) },
        players,
        soft,
      );
    }
    // Any body landing after a drop raises dust round its base; a crate or barrel also
    // booms dully, louder from higher up.
    const body = bodies[event.player];
    // Measured from where the drop began, also across a pivot over an edge.
    if (body && event.type === 'fall') body.fallFrom ??= body.y;
    if (body && event.type === 'land') body.landedAt = runSeconds;
    if (body && event.type === 'death') body.fallFrom = undefined;
    // A crate or barrel reappears a little above its spawn and drops: dust when it lands.
    if (body && event.type === 'respawn')
      body.fallFrom = body.kind === 'crate' ? body.y : undefined;
    if (body && event.type === 'land' && body.fallFrom !== undefined) {
      const drop = body.fallFrom - body.y,
        crate = body.kind === 'crate';
      // A graze on the way down (a crate catching a ledge's rim) keeps the drop's start;
      // it is forgotten once the body has stood still a moment (updateEffortEffects).
      if (drop > 0.3) {
        if (crate) gameAudio.play('crateLand', Math.min(1, 0.55 + drop * 0.25));
        effects.burst(
          {
            type: 'dust',
            center: [body.x, body.y || 0, body.z],
            half: crate && body.large ? 0.47 : 0.38,
            strength: drop / 2,
          },
          players,
          soft,
        );
        body.fallFrom = undefined;
      }
    }
    // A crate or barrel lost off the level breaks apart.
    if (event.type === 'death' && bodies[event.player]?.kind === 'crate')
      gameAudio.play('crateBreak');
    // Props keep their physical momentum through a portal, but remain visually hidden while
    // the wisp travels. At the exit they use the same white materialisation as their spawn.
    if (event.type === 'portal' && body?.kind === 'crate') {
      const delay = reducedMotion ? 0 : JellyEffects.PORTAL_TRAVEL_TIME;
      body.appearTime = -delay;
      body.portalAppearPending = delay > 0;
      effects.burst(event, players, soft);
      if (!delay)
        effects.burst({ type: 'crateTeleport', center: crateFlashCenter(body, 0) }, players, soft);
      gameAudio.play('portal');
    }
    if (event.player >= players.length) continue;
    effects.burst(event, players, soft, angle);
    if (event.type === 'death') {
      runDeaths[event.player]++;
      if (!netReplaying) cameraShake.trigger();
      updateRunSkulls();
      if (!relightTorches()) necromancerOnDeath();
    }
    if (event.type === 'fall' || event.type === 'death') {
      for (const key of heldKeys) if (movementKeys[key][0] === event.player) heldKeys.delete(key);
      input[event.player] = { x: 0, z: 0 };
      if (event.type === 'death') gameAudio.play('death');
      else tone(95);
    } else if (event.type === 'shieldBash') {
      for (const key of heldKeys) if (movementKeys[key][0] === event.target) heldKeys.delete(key);
      input[event.target] = { x: 0, z: 0 };
      woodHit();
    } else if (event.type === 'respawn') respawnTone(event.player);
    else if (event.type === 'portal') gameAudio.play('portal');
    else if (event.type === 'land') {
      resumeHeldKeys(event.player);
      gameAudio.play('jellySlap');
    }
    // Setting down on the next face sounds like a landing.
    else if (event.type === 'tumble') gameAudio.play('jellySlap');
    else if (event.type === 'pickup') tone(720);
    else if (event.type === 'archerShot') gameAudio.play('arrow');
    else if (event.type === 'arrowBlock' && event.durability > 0) woodHit();
    else if (event.type === 'shieldBreak') woodHit(true);
    else if (event.type === 'archerDeath') tone(180);
  }
  if (inLobby()) recolorOnPads();
  // The finish plates' hum also sounds while a number rune group holds (its sigil blazes).
  const runesHeld = (world.runeGroups || []).some(
    (group) => world.runeState(group, players).state === 'active',
  );
  gameAudio.setRuneLevel(
    goals.reduce(
      (charge, goal, index) => {
        const slot = goal.slot ?? index,
          player = players.find(
            (candidate, playerIndex) => (candidate.slot ?? playerIndex) === slot,
          );
        return Math.max(charge, world.goalCharge(goal, player));
      },
      runesHeld ? 1 : 0,
    ),
  );
  // The lobby is done when everybody who drives a jelly (two at least) stands on their pad.
  const finishing = inLobby() ? players.filter((_, i) => drivenInLobby(i)) : players;
  const allFinished =
    finishing.length >= (inLobby() ? 2 : 1) &&
    finishing.every(
      (p) =>
        world.goalActive(
          goals.find((g) => g.slot === p.slot),
          p,
        ) && Math.hypot(p.vx, p.vz) < 0.25,
    );
  finishHold = allFinished ? Math.min(WIN_HOLD_SECONDS, finishHold + JellyPhysics.STEP) : 0;
  if (finishHold >= WIN_HOLD_SECONDS - 1e-9) {
    finishHold = WIN_HOLD_SECONDS;
    won = true;
    players.forEach((p) => {
      p.vx = p.vz = 0;
    });
    effects.burst({ type: 'victory' }, players, soft);
    heldKeys.clear();
    tone(640);
    const key = levelKey(),
      kind = JellyLevels.levelKind(key);
    if ((kind === 'campaign' || kind === 'extra' || kind === 'dark') && JellyProgress) {
      // Every torch out at the finish (a death relights them): the level's Dark World opens.
      JellyProgress.complete(key, runSeconds, skullsLeft(), { dark: torchesOut() });
      updateLevelLocks();
    }
    if (inLobby()) startFromLobby();
  }
  level.finishProgress = finishHold / WIN_HOLD_SECONDS;
}
// The lobby's pads are finishes of every colour. A jelly standing on the pad of a colour nobody
// wears takes that colour; the keys that moved it keep moving it, and keep that colour on the
// levels to come. Part of the simulation (every machine recolours on the same tick).
let lobbyShown = '';
function recolorOnPads() {
  let changed = false;
  players.forEach((p, i) => {
    if (!drivenInLobby(i)) return; // a jelly nobody drives chooses nothing
    const pad = goals.find((goal) => world.goalActive(goal, p));
    if (!pad || pad.slot === p.slot) return;
    const wearer = players.findIndex((other) => other.slot === pad.slot);
    if (wearer >= 0 && drivenInLobby(wearer)) return; // somebody's colour
    const local = localJellies();
    // A jelly nobody drives that wears it takes the colour given up: one of each colour.
    if (wearer >= 0) players[wearer].slot = p.slot;
    p.slot = pad.slot;
    rememberSeats(local);
    changed = true;
  });
  if (changed) {
    touchSticks?.refresh();
    if (JellyI18n) createPlayerHints();
  }
  const shown = players.map((p) => p.slot + (onOwnPad(p) ? '+' : '')).join();
  if (shown !== lobbyShown) {
    lobbyShown = shown;
    updateLobby();
  }
}
// In the lobby for four, jellies nobody has joined with stand aside: they neither choose
// colours nor hold up the start.
function drivenInLobby(i) {
  return !netOwners || netOwners[i] >= 0;
}
function onOwnPad(p) {
  return world.goalActive(
    goals.find((goal) => goal.slot === p.slot),
    p,
  );
}
// Everybody has stood on a colour of their own for a second (the lobby's finish): the host
// sends them all to its furthest open level of the campaign, each keeping their colour.
// Four players go to the first level for four the host has not finished yet.
function startFromLobby() {
  if (net && !net.session.host) return;
  if (net) {
    net.session.pickColours(players.flatMap((p, i) => (drivenInLobby(i) ? [[p.slot, i]] : [])));
    net.remember();
  }
  if (JellyLevels.lobbyPlayers(levelKey()) === 4) {
    const four = JellyLevels.fourPlayerLevels(),
      target = four.find((key) => JellyProgress?.bestTime?.(key) == null) ?? four[0];
    if (target) return navigate('?level=' + target + '&play=1', levelTitle(target));
  }
  const key = JellyProgress?.furthest ?? JellyLevels.campaignKeys[0];
  navigate('?level=' + key + '&play=1', levelTitle(key));
}
// While a network level is being played, its ticks advance the shared effects and torches.
const netTicking = () => Boolean(net) && net.session.ready && !won && !level.assembly;
// Network play: the session says which ticks to simulate and with whose input.
function simulateNet(dt) {
  const session = net.session,
    STEP = JellyPhysics.STEP;
  session.poll();
  if (session.goto) return openNetLevel(session.goto);
  session.setIntent(won ? players.map(() => ({ x: 0, z: 0 })) : inputs());
  accumulator += Math.min(dt, 0.05);
  const due = Math.floor(accumulator / STEP);
  accumulator -= due * STEP;
  // A finished level simulates nothing more; a client still reads on to the host's next order.
  let steps = session.host
    ? won || level.assembly
      ? 0
      : due
    : won
      ? Infinity
      : pace(due, session.queued);
  // A machine far behind (it joined late or its tab was hidden) gives most of each frame to
  // catching up; otherwise ticks may take 10 ms of it.
  const deadline = performance.now() + (session.queued > 240 ? 40 : 10);
  do {
    const chunk = Math.min(steps, 8),
      items = session.advance(chunk);
    for (const item of items) {
      if (item.welcome) {
        if (item.state) restoreNet(item.state);
        else netOwners = [...item.owners];
      } else if (item.command) applyNetCommand(item.command);
      else if (!won) {
        if (level.assembly) {
          stopLevelAssemblySound();
          level.assembly = null;
        }
        // What players watch together is advanced by ticks, not frames, and draws its
        // randomness from the tick: debris, runes and torches match on every screen.
        effects.seed =
          (Math.imul(item.tick + 1, 2654435761) ^ Math.imul(session.epoch + 1, 40503)) >>> 0;
        // A move to undo begins on the tick somebody presses a key after everybody had let go:
        // the same tick on every machine, so they all keep the same history.
        const idle = item.inputs.every((held) => !held.x && !held.z);
        if (netIdle && !idle) rememberMove();
        netIdle = idle;
        stepWorld(item.inputs);
        updateTorches(STEP);
        effects.step(STEP, world, goals, players);
        runSeconds += STEP;
        if (item.tick % CHECK_EVERY === 0) session.checkpoint(item.tick, hashBodies(bodies));
      }
    }
    steps -= chunk;
    if (!items.length) break;
  } while (steps > 0 && performance.now() < deadline);
}
// A picture of the game for a machine joining mid-level (see net/snapshot.js): the world, the
// effects players watch together (debris, runes), and what this file keeps beside them that
// later ticks read (the clock, the finish, undo's notion of a move) or players see.
function captureNet() {
  return {
    world: captureState(world, bodies, { effects }),
    game: {
      runSeconds,
      runDeaths: [...runDeaths],
      finishHold,
      won,
      netIdle,
      moves,
      owners: netOwners,
      torches: torchStates.map((torch) => ({ ...torch })),
    },
  };
}
function restoreNet({ world: picture, game }) {
  restoreState(world, bodies, picture, { effects });
  effects.reducedMotion = reducedMotion; // this machine's own setting, not the host's
  ({ runSeconds, finishHold, won, netIdle, moves } = game);
  netOwners = game.owners ?? null;
  runDeaths.splice(0, runDeaths.length, ...game.runDeaths);
  torchStates = game.torches;
  torchGongCountdown = null;
  gameAudio.setWindLevel(torchesOut() ? DARK_WIND : 1);
  history = [];
  if (level.assembly) {
    stopLevelAssemblySound();
    level.assembly = null;
  }
  cameraShake.clear();
  clearGoalVisuals();
  sceneRenderer.platePress = [];
  sceneRenderer.bridgeKey = undefined;
  spikeSounds.reset(world);
  mechanismSounds.reset(world, bodies);
  jellyCollisionSounds.reset(players);
  level.finishProgress = finishHold / WIN_HOLD_SECONDS;
  updateRunSkulls();
  updateGameCamera(0, true);
  updateUI();
  // Jellies may wear other colours by now (the lobby's pads): hints and sticks follow.
  touchSticks?.refresh();
  if (JellyI18n) createPlayerHints();
  updateLobby();
}
// Something the host ordered every machine to do on this tick.
function applyNetCommand(command) {
  if (command.type === 'ask') {
    // Timed by the game clock, so a backlog replayed at speed shows no stale requests.
    if (NET_ASKS[command.what])
      netAsks[command.peer] = { what: command.what, until: runSeconds + NET_ASK_SECONDS };
    tone(520);
  } else if (command.type === 'owners') {
    netOwners = [...command.owners];
  } else if (command.type === 'forget') {
    // A machine joined from a picture, with no moves to undo: nobody keeps older ones.
    history = [];
  } else if (command.type === 'undo') {
    undo(true);
    // Keys still held do not begin a new move: that takes letting go and pressing again.
    netIdle = false;
  } else if (command.type === 'restart') {
    netAsks = [];
    netIdle = true;
    reset(false);
    // The fade back in is decoration: the world is already running again.
    restartTransition = { elapsed: 0.22, reset: true };
    document.querySelector('#restart-fade').hidden = false;
    document.querySelector('#restart-fade').style.opacity = '1';
  } else if (command.type === 'goto') {
    // Give the order time to leave this machine before the page unloads.
    if (net.session.host) setTimeout(() => openNetLevel(command.level), 120 + net.transport.ping);
    else openNetLevel(command.level);
  }
}
function openNetLevel(key) {
  navigate('?level=' + key + '&play=1' + net.suffix, levelTitle(key), 'loadingLevel', true);
}
// The host dealt the jellies out anew: this machine's keys and hints follow. Keys already
// held survive when its own jellies stay the same (somebody else joined or is lagging).
let netLocalPlayers = '';
// Lobby panel: the room code, a row per jelly (its colour, who drives it, a tick while it stands
// on its colour's pad) and what to do. Choosing happens in the room itself (recolorOnPads).
// The keys of every set, in seat order: WASD, arrows, IJKL, TFGH, numpad.
const KEYSET_KEYS = [
  ['W', 'A', 'S', 'D'],
  ['↑', '←', '↓', '→'],
  ['I', 'J', 'K', 'L'],
  ['T', 'F', 'G', 'H'],
  ['8', '4', '5', '6'],
];
function updateLobby() {
  const panel = document.querySelector('#lobby');
  panel.hidden = !inLobby() || !JellyI18n;
  if (panel.hidden) return;
  const session = net?.session,
    me = session ? session.me : 0,
    list = document.querySelector('#lobby-slots');
  document.querySelector('#lobby-room').textContent = net?.room ?? '—';
  list.replaceChildren(
    ...players.map((p, i) => {
      const owner = session ? session.owners[i] : 0,
        ready = onOwnPad(p),
        row = document.createElement('li'),
        who = document.createElement('span'),
        mark = document.createElement('span');
      row.className = 'lobby-slot' + (owner === me ? ' mine' : '') + (ready ? ' ready' : '');
      row.dataset.slot = String(p.slot);
      const icon = statIcon('jelly', p.slot);
      icon.setAttribute('role', 'img');
      icon.setAttribute('aria-label', JellyLevels.characters[p.slot]?.name ?? String(p.slot));
      icon.removeAttribute('aria-hidden');
      who.className = 'lobby-owner';
      who.textContent =
        owner === undefined || owner < 0
          ? tr('lobbyFree')
          : owner === me
            ? tr('lobbyYou')
            : owner === 0
              ? tr('lobbyHost')
              : tr('lobbyPlayer') + ' ' + (owner + 1);
      mark.className = 'lobby-ready';
      mark.textContent = ready ? '✓' : '';
      if (ready) mark.setAttribute('aria-label', tr('lobbyReady'));
      const keyset = session?.keysets[i] ?? -1;
      if (keyset >= 0) {
        const keys = document.createElement('span');
        keys.className = 'lobby-keys';
        for (const key of KEYSET_KEYS[keyset] ?? []) {
          const kbd = document.createElement('kbd');
          kbd.textContent = key;
          keys.append(kbd);
        }
        who.append(keys);
      }
      row.append(icon, who, mark);
      return row;
    }),
  );
  // Everybody on a pad starts the game; the host may also pick a level from the pause menu.
  const next = document.querySelector('#lobby-next'),
    pads = document.createElement('span');
  pads.textContent = tr('lobbyPads');
  // For four: whoever presses their movement keys gets a jelly.
  if (JellyLevels.lobbyPlayers(levelKey()) === 4) {
    const join = document.createElement('span');
    for (const keys of KEYSET_KEYS.slice(0, 4)) {
      const kbd = document.createElement('kbd');
      kbd.textContent = keys.join('');
      join.append(kbd, ' ');
    }
    join.append(tr('lobbyJoin'));
    pads.prepend(join, document.createElement('br'));
  }
  if (!session || session.host) {
    const key = document.createElement('kbd');
    key.textContent = 'Esc';
    next.replaceChildren(
      pads,
      document.createElement('br'),
      key,
      ' ' + tr('helpMenu') + ' → ' + tr('lobbyHostNext'),
    );
  } else next.replaceChildren(pads);
}
const localRoster = () =>
  players.map((_, i) => net.session.owns(i) + ':' + (net.session.keysets[i] ?? -1)).join();
function netRosterChanged() {
  net.remember();
  updateLobby();
  const local = localRoster();
  if (local === netLocalPlayers) return;
  netLocalPlayers = local;
  heldKeys.clear();
  downKeys.clear();
  assignControls();
  touchSticks?.refresh();
  if (JellyI18n) createPlayerHints();
}
if (net) {
  netLocalPlayers = localRoster();
  net.session.onroster = netRosterChanged;
  net.session.capture = captureNet;
}
// Hands the keys still held for jelly `i` back to it, as a fresh move.
function resumeHeldKeys(i) {
  if (won) return;
  for (const key of downKeys) {
    if (movementKeys[key][0] !== i || heldKeys.has(key)) continue;
    if (!heldKeys.size && !net) rememberMove();
    heldKeys.add(key);
  }
}
function stopInput() {
  rollKeyHeld = false;
  endOrbit();
  touchSticks?.reset();
  heldKeys.clear();
  downKeys.clear();
  // In network play only inputs may touch the world.
  if (net) return;
  players.forEach((p) => {
    if (p.launchTimer) return;
    p.vx = p.vz = 0;
    const b = soft.get(p);
    b.velocities.forEach((v) => {
      v[0] = v[2] = 0;
    });
  });
  accumulator = 0;
}
addEventListener('keydown', (e) => {
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') rollKeyHeld = true;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.code === 'Backquote' && !menuOpen && !won && !loadingActive && !restartTransition) {
    e.preventDefault();
    if (e.repeat) return;
    const panel = document.querySelector('.jelly-settings');
    panel.hidden = !panel.hidden;
    if (panel.hidden && panel.contains?.(document.activeElement)) document.activeElement.blur?.();
    return;
  }
  if (
    e.target?.closest?.('select,textarea,input:not([type=range]):not([type=checkbox])') ||
    (e.target?.matches?.('input[type=range]') && /^(Arrow|Home|End|Page)/.test(e.code))
  )
    return;
  // Physical positions stay the same across layouts, Caps Lock and layout changes while held.
  const k = e.code;
  if (loadingActive) {
    e.preventDefault();
    return;
  }
  if (restartTransition) {
    e.preventDefault();
    return;
  }
  if (menuOpen) {
    handleMenuKey(e);
    return;
  }
  if (won && JellyI18n) {
    handleWinKey(e);
    return;
  }
  if (k === 'Escape') {
    e.preventDefault();
    setMenu(!menuOpen);
    return;
  }
  // In the lobby for four a free set of movement keys joins (see pressMoveKey).
  if (movementKeys[k] || (net?.session.joining && keySets[k])) {
    e.preventDefault();
    setTouchMode(false);
    if (!e.repeat) pressMoveKey(k);
  } else if (!e.repeat) {
    if (k === 'KeyQ') turnCamera(-Math.PI / 4);
    else if (k === 'KeyE') turnCamera(Math.PI / 4);
    else if (k === 'KeyR') restartLevel();
    else if (k === 'KeyZ') undo();
  }
});
addEventListener('keyup', (e) => {
  const key = e.code;
  if (key === 'ShiftLeft' || key === 'ShiftRight') rollKeyHeld = false;
  if (movementKeys[key]) {
    e.preventDefault();
    releaseMoveKey(key);
  }
});
// A movement key goes down: from the keyboard or a touch stick.
function pressMoveKey(k) {
  if (!movementKeys[k]) {
    // The lobby for four: a set of keys that drives nothing here asks for a jelly of its own.
    if (net?.session.joining && keySets[k] && !won) net.session.join(keySets[k][0]);
    return;
  }
  downKeys.add(k);
  if (won || heldKeys.has(k) || !JellyPhysics.alive(players[movementKeys[k][0]])) return;
  stopLevelAssemblySound();
  level.assembly = null;
  focusPlayer(movementKeys[k][0]);
  if (!heldKeys.size && !net) rememberMove();
  heldKeys.add(k);
}
function releaseMoveKey(k) {
  heldKeys.delete(k);
  downKeys.delete(k);
}
// Touch screens: joysticks in the bottom corners instead of key hints. A touch turns them on,
// a movement key turns them off again (a tablet with a keyboard).
const STICK_KEY_SETS = [
  ['KeyW', 'KeyA', 'KeyS', 'KeyD'],
  ['ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight'],
];
let touchMode = false,
  touchSticks = null;
function setTouchMode(on) {
  if (touchMode === on || !touchSticks) return;
  touchMode = on;
  touchSticks.reset();
  document.body.classList.toggle('touch-controls', on);
}
function createTouchSticks() {
  // With one jelly on this machine both sticks drive it, for either thumb; with two or more,
  // the left stick drives the first and the right stick the second (the keyboard's first two
  // key sets).
  touchSticks = new TouchSticks(document.body, {
    sets: () =>
      STICK_KEY_SETS.map((codes, set) => {
        const player = controlOwners[set];
        return player >= 0 && players[player]
          ? { codes, color: colors[players[player].slot] }
          : null;
      }),
    press: (code) => {
      if (!menuOpen && !loadingActive && !restartTransition) pressMoveKey(code);
    },
    release: releaseMoveKey,
  });
  addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType === 'touch') setTouchMode(true);
    },
    { capture: true },
  );
  if (matchMedia?.('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches)
    setTouchMode(true);
}
addEventListener('blur', stopInput);
document.addEventListener('visibilitychange', () => {
  last = 0;
  if (document.hidden) stopInput();
  if (net?.session.host) runHiddenHost(document.hidden);
});
// A hidden page gets no animation frames, and its own timers are slowed to once a second or
// rarer. A host hidden like that would stop the game for everybody, so while hidden it runs the
// simulation, without drawing, from a worker's timer, which keeps its pace.
const HIDDEN_TICK = 20;
let hiddenTicker = null,
  hiddenLast = 0;
function runHiddenHost(hidden) {
  hiddenTicker?.stop();
  hiddenTicker = null;
  if (!hidden) return;
  hiddenLast = performance.now();
  const tick = () => {
    const now = performance.now();
    let remaining = Math.min(1, (now - hiddenLast) / 1000);
    hiddenLast = now;
    if (!sceneRenderer.ready) return;
    while (remaining > 0) {
      const dt = Math.min(remaining, 0.05);
      simulate(dt, dt);
      remaining -= dt;
    }
  };
  try {
    const url = URL.createObjectURL(
        new Blob([`setInterval(() => postMessage(0), ${HIDDEN_TICK});`], {
          type: 'text/javascript',
        }),
      ),
      worker = new Worker(url);
    URL.revokeObjectURL(url);
    worker.onmessage = tick;
    hiddenTicker = { stop: () => worker.terminate() };
  } catch {
    const timer = setInterval(tick, HIDDEN_TICK);
    hiddenTicker = { stop: () => clearInterval(timer) };
  }
}

document.querySelector('#again').onclick = () => restartLevel();
function restartLevel() {
  // The host restarts for everybody, on the same tick; a guest can only ask it to.
  if (net) {
    if (!net.session.host) return net.session.ask('restart');
    heldKeys.clear();
    return net.session.command({ type: 'restart' }, { release: true });
  }
  const replayAssembly = document.querySelector('#restart-assembly').checked;
  if (!JellyI18n) {
    reset(replayAssembly);
    return;
  }
  if (restartTransition) return;
  stopInput();
  restartTransition = { elapsed: 0, reset: false, replayAssembly };
  document.querySelector('#restart-fade').hidden = false;
  document.querySelector('#restart-fade').style.opacity = '0';
}
function updateRestart(dt) {
  if (!restartTransition) return;
  const state = restartTransition;
  state.elapsed += dt;
  if (state.elapsed >= 0.22 && !state.reset) {
    state.reset = true;
    reset(state.replayAssembly);
  }
  const opacity = state.elapsed < 0.22 ? state.elapsed / 0.22 : 1 - (state.elapsed - 0.22) / 0.33;
  document.querySelector('#restart-fade').style.opacity = String(Math.max(0, Math.min(1, opacity)));
  if (state.elapsed >= 0.55) {
    restartTransition = null;
    document.querySelector('#restart-fade').hidden = true;
  }
}
document.querySelector('#sound').onclick = () => {
  audioOn = !audioOn;
  try {
    globalThis.localStorage?.setItem('jelly-dnd.audio.enabled', String(audioOn));
  } catch {}
  gameAudio.setEnabled(audioOn);
  updateSoundButton();
  tone(400);
};
updateSoundButton();
gameAudio.setEnabled(audioOn);

function createPlayerHints() {
  const layouts = [
    ['W', 'A', 'S', 'D'],
    ['↑', '←', '↓', '→'],
    ['I', 'J', 'K', 'L'],
    ['T', 'F', 'G', 'H'],
    ['8', '4', '5', '6'],
  ];
  // Built again whenever network play hands the jellies out differently.
  document
    .querySelectorAll(
      '#player-hints > :is(.player-key-hint, .player-net-lag, .player-net-ask, .spawn-outlines)',
    )
    .forEach((node) => node.remove());
  netLagMarks = !net
    ? []
    : players.map((p) => {
        const node = document.createElement('div');
        node.className = 'player-net-lag';
        node.hidden = true;
        node.style.setProperty('--jelly-color', colors[p.slot]);
        node.append(document.querySelector('#net-status svg').cloneNode(true));
        document.querySelector('#player-hints').append(node);
        return node;
      });
  // A guest's "restart, please": the key and its action, in a bubble over its jelly.
  netAskMarks = !net
    ? []
    : players.map((p) => {
        const node = document.createElement('div'),
          key = document.createElement('kbd'),
          action = document.createElement('span');
        node.className = 'player-net-ask shortcut-tooltip';
        node.hidden = true;
        node.style.setProperty('--jelly-color', colors[p.slot]);
        node.append(key, action);
        document.querySelector('#player-hints').append(node);
        return node;
      });
  playerHints = players.map((p, i) => {
    const node = document.createElement('div');
    node.className = 'player-key-hint';
    node.hidden = true;
    node.style.setProperty('--jelly-color', colors[p.slot]);
    // A jelly driven from another machine has no keys here.
    const control = controlOwners.indexOf(i),
      keys = layouts[control] ?? [];
    if (control === 4) node.title = 'NumPad';
    keys.forEach((key) => {
      const kbd = document.createElement('kbd'),
        label = document.createElement('span');
      label.textContent = key;
      kbd.append(label);
      node.append(kbd);
    });
    node.setAttribute('aria-label', tr('helpMove'));
    document.querySelector('#player-hints').append(node);
    return { node, idle: 0, labels: keys };
  });
  // Dashed outlines of bodies waiting for a taken spawn, drawn over the scene.
  spawnOutlines = document.createElementNS(SVG_NS, 'svg');
  spawnOutlines.classList.add('spawn-outlines');
  document.querySelector('#player-hints').append(spawnOutlines);
}
// What a body waiting at its spawn looks like there: straight edges for cubes and crates; for
// a barrel, the points of its surface (outlined by their hull) and its two heads.
function spawnCenter(p) {
  const y = p.spawn.y || 0,
    tall = p.barrel || (p.kind === 'crate' && p.large);
  return [p.spawn.x, y + (tall ? 0.51 : 0.42), p.spawn.z];
}
function spawnShape(p) {
  const s = p.spawn,
    center = spawnCenter(p);
  if (p.barrel) {
    const cy = center[1],
      point = (t, r, a) =>
        s.barrel === 'z'
          ? [s.x + r * Math.sin(a), cy + r * Math.cos(a), s.z + t]
          : [s.x + t, cy + r * Math.cos(a), s.z + r * Math.sin(a)],
      ring = (t, r) => Array.from({ length: 33 }, (_, k) => point(t, r, (k / 32) * Math.PI * 2)),
      surface = [];
    for (let j = 0; j <= 8; j++) {
      const t = -0.47 + j * 0.1175;
      surface.push(...ring(t, 0.4 + 0.09 * (1 - (t / 0.47) ** 2)));
    }
    return { center, surface, lines: [ring(-0.47, 0.4), ring(0.47, 0.4)] };
  }
  const large = p.kind === 'crate' && p.large,
    h = large ? 0.49 : p.kind === 'crate' ? 0.39 : 0.38,
    corner = (i) => center.map((v, k) => v + ((i >> k) & 1 ? h : -h)),
    lines = [];
  for (let i = 0; i < 8; i++)
    for (let k = 0; k < 3; k++) if (!((i >> k) & 1)) lines.push([corner(i), corner(i | (1 << k))]);
  return { center, lines };
}
// Convex hull of screen points (monotone chain), for a barrel's silhouette.
function hull(points) {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y),
    cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x),
    half = (list) => {
      const out = [];
      for (const q of list) {
        while (out.length > 1 && cross(out.at(-2), out.at(-1), q) <= 0) out.pop();
        out.push(q);
      }
      out.pop();
      return out;
    };
  return [...half(sorted), ...half(sorted.reverse())];
}
function updateSpawnOutlines() {
  if (!spawnOutlines) return;
  const paths = [];
  for (const p of bodies) {
    if (!(p.state === 'dead' && p.respawnBlocked && p.spawn) || level.assembly) continue;
    const shape = spawnShape(p),
      screen = (list) => list.map((q) => project(...q)),
      lines = shape.lines.map(screen),
      silhouette = shape.surface ? hull(screen(shape.surface)) : null;
    if ([...lines.flat(), ...(silhouette || [])].some((q) => !q.visible)) continue;
    const path = (list, closed) =>
        'M' +
        list.map((q) => q.x.toFixed(1) + ' ' + q.y.toFixed(1)).join('L') +
        (closed ? 'Z' : ''),
      d = [...lines.map((l) => path(l)), ...(silhouette ? [path(silhouette, true)] : [])].join(''),
      // Jellies in their own colour; crates and barrels in white.
      color = p.kind === 'crate' ? '#fff' : colors[p.slot];
    paths.push(`<path class="spawn-outline" d="${d}" style="color:${color}"/>`);
  }
  const markup = paths.join('');
  if (spawnOutlines.innerHTML !== markup) spawnOutlines.innerHTML = markup;
}
// Inside a body waiting at a taken spawn, '!' and '?' emerge from the centre of its outline
// and rise as they fade: white for crates and barrels, a jelly's own colour for jellies.
const SPAWN_GLYPH_EVERY = 0.3,
  SPAWN_GLYPH_LIFE = 1.4;
// A jelly kept off its spawn, by a body on it or a crystal beam across it, swears instead:
// grawlix and cartoon curses rise from its outline. Crates and barrels just ask '!' and '?'.
const GRAWLIX = '!@#$%&*',
  SWEAR_GLYPH_EVERY = 0.2,
  // Drawn inline so they look the same without a colour emoji font.
  INK = '#2b1d1a',
  CURSES = [
    // Skull
    `<path d="M12 2.5c-5 0-8.5 3.4-8.5 8 0 2.7 1.3 4.6 3.3 5.6V20h2.4v-2h1.6v2h2.4v-2h1.6v2h2.4v-3.9c2-1 3.3-2.9 3.3-5.6 0-4.6-3.5-8-8.5-8Z" fill="#f3ead2"/><circle cx="8.6" cy="10.8" r="2.2" fill="${INK}"/><circle cx="15.4" cy="10.8" r="2.2" fill="${INK}"/><path d="m12 13.3-1.3 2.2h2.6Z" fill="${INK}"/>`,
    // Lightning
    `<path d="M14 1.5 4.5 13.5H11L9 22.5l10.5-13H13Z" fill="#ffcf33"/>`,
    // Spiral
    `<path d="M12.3 12.2c.4-1-.7-1.7-1.5-1.2-1.3.8-.9 2.9.5 3.4 2.1.8 4.1-1.1 3.7-3.2-.5-2.7-3.6-3.9-6-2.7-3 1.5-3.5 5.6-1.3 8 2.5 2.7 7.1 2.4 9.2-.6 2.4-3.3 1.3-8.3-2.1-10.2" fill="none" stroke="#c0262d" stroke-width="2.6" stroke-linecap="round"/>`,
    // Bomb
    `<circle cx="10.5" cy="14" r="7" fill="${INK}"/><path d="M14.5 8.2 16 6.5l2 2-1.5 1.6" fill="${INK}"/><path d="M17 7.5c1-2.3 2.6-3 4-2.5" fill="none" stroke="${INK}" stroke-width="1.6"/><path d="m21 2 .7 1.8L23.5 4l-1.5 1 .4 1.9-1.4-1.1-1.6 1 .5-1.9L18.5 4l1.9-.3Z" fill="#ff7a1a"/><circle cx="8" cy="11.5" r="1.6" fill="#fff6df" opacity=".6"/>`,
    // Burst
    `<path d="m12 1.5 2.3 6 6.2-1.8-3.5 5.4 5.5 3.5-6.4.8.5 6.4-4.6-4.5-4.6 4.5.5-6.4-6.4-.8 5.5-3.5L3.5 5.7l6.2 1.8Z" fill="#c0262d"/>`,
  ].map(
    (inner) =>
      `<svg viewBox="0 0 24 24" aria-hidden="true"><g stroke="${INK}" stroke-width="1.4" stroke-linejoin="round">${inner}</g></svg>`,
  );
const swearing = (p) =>
  p.state === 'dead' && p.respawnBlocked && p.spawn && p.kind !== 'crate' && !level.assembly;
function updateSpawnMarks(dt) {
  updateSpawnOutlines();
  for (const crate of crates) {
    const previous = crate.appearTime;
    if (crate.appearTime < 2) crate.appearTime += dt;
    if (crate.portalAppearPending && previous < 0 && crate.appearTime >= 0) {
      crate.portalAppearPending = false;
      effects.burst({ type: 'crateTeleport', center: crateFlashCenter(crate, 0) }, players, soft);
    }
  }
  const layer = document.querySelector('#player-hints');
  for (const p of bodies) {
    // With reduced motion only the still outline remains.
    const waiting =
      !reducedMotion && p.state === 'dead' && p.respawnBlocked && p.spawn && !level.assembly;
    if (!waiting) {
      p.glyphTimer = 0;
      continue;
    }
    p.glyphTimer = (p.glyphTimer || 0) - dt;
    if (p.glyphTimer > 0) continue;
    const swear = swearing(p),
      [cx, cy, cz] = spawnCenter(p);
    p.glyphTimer = (swear ? SWEAR_GLYPH_EVERY : SPAWN_GLYPH_EVERY) * (0.7 + Math.random() * 0.6);
    const node = document.createElement('span');
    node.className = 'spawn-glyph';
    if (swear && Math.random() < 0.35) {
      node.innerHTML = CURSES[Math.floor(Math.random() * CURSES.length)];
      p.lastGlyph = '';
    } else if (swear) {
      // Never the same symbol twice in a row.
      const pool = [...GRAWLIX].filter((c) => c !== p.lastGlyph);
      p.lastGlyph = node.textContent = pool[Math.floor(Math.random() * pool.length)];
    } else node.textContent = Math.random() < 0.5 ? '!' : '?';
    node.setAttribute('aria-hidden', 'true');
    node.style.setProperty('--glyph-color', p.kind === 'crate' ? '#fff' : colors[p.slot]);
    node.style.setProperty('--tilt', (Math.random() * 24 - 12).toFixed(0) + 'deg');
    layer.append(node);
    // A golden-ratio fan across the screen: each glyph leaves on another side than the last,
    // so they fly apart instead of piling up on one rising column.
    p.glyphFan = ((p.glyphFan ?? Math.random()) + 0.618034) % 1;
    const side = p.glyphFan * 2 - 1;
    spawnGlyphs.push({
      node,
      origin: [cx, cy + 0.2, cz],
      offset: side * 0.16,
      spread: side * (swear ? 0.45 : 0.38),
      age: 0,
      rise: 0.5 + Math.random() * 0.2,
    });
  }
  spawnGlyphs = spawnGlyphs.filter((glyph) => {
    glyph.age += dt;
    const t = glyph.age / SPAWN_GLYPH_LIFE;
    if (t >= 1) {
      glyph.node.remove();
      return false;
    }
    const [x, y, z] = glyph.origin,
      point = project(x, y + glyph.age * glyph.rise, z);
    glyph.node.hidden = !point.visible;
    if (point.visible) {
      glyph.node.style.left =
        point.x + (glyph.offset + glyph.spread * glyph.age) * point.scale + 'px';
      glyph.node.style.top = point.y + 'px';
      glyph.node.style.fontSize = Math.max(12, point.scale * 0.3) + 'px';
      glyph.node.style.opacity = String(
        Math.min(1, t / 0.15) * (1 - Math.max(0, (t - 0.55) / 0.45)),
      );
    }
    return true;
  });
}
// Developer option: 'overlay' keys float above each idle jelly; 'floor' lays them around it
// at its feet (see floorKeyVS in the shaders).
let controlHintStyle = 'overlay';
const KEY_MOVES = [
  [0, -1],
  [-1, 0],
  [0, 1],
  [1, 0],
];
// The four keys lie around the jelly at its feet, each on the side it moves towards, also
// over empty space, so all of them are always shown.
const KEY_DISTANCE = 0.66;
function floorHintKeys(hint, p, turn, keys) {
  const fade = Math.min(1, (hint.idle - 2) / 0.35);
  hint.labels.forEach((label, k) => {
    const [dx, dz] = turnKey(KEY_MOVES[k], turn.quarter);
    keys.push({
      x: p.x + dx * KEY_DISTANCE,
      y: p.y || 0,
      z: p.z + dz * KEY_DISTANCE,
      alpha: fade,
      label: ARROW_LABEL.test(label) ? '↑' : label,
      slot: p.slot ?? 0,
      dx,
      dz,
    });
  });
}
// Network play: the room and connection quality, and a mark over every jelly whose machine
// the host has stopped hearing from.
function updateNetStatus() {
  const session = net.session,
    chip = document.querySelector('#net-status'),
    trouble = session.desync
      ? 'netDesync'
      : !session.ready
        ? 'netConnecting'
        : session.stalled
          ? 'netHostLost'
          : '';
  const detail = session.host
      ? String(session.peerIds.length)
      : session.ping === null
        ? '…'
        : Math.round(session.ping) + ' ms',
    // Direct WebRTC links: the guest's own, or how many guests the host has one with.
    direct = net.transport.direct,
    route = session.host
      ? ', ' + tr('netDirect') + ': ' + (direct || 0)
      : ', ' + tr(direct ? 'netDirect' : 'netRelayed');
  chip.hidden = false;
  chip.classList.toggle('trouble', Boolean(trouble));
  chip.classList.toggle('relayed', !trouble && !session.host && !direct);
  const text = net.room + ' · ' + (session.desync ? '≠' : trouble ? '…' : detail);
  const title = trouble
    ? tr(trouble)
    : tr('netRoom') +
      ' ' +
      net.room +
      ', ' +
      (session.host ? tr('netMachines') + ': ' + detail : tr('netPing') + ' ' + detail) +
      route;
  if (document.querySelector('#net-text').textContent !== text) {
    document.querySelector('#net-text').textContent = text;
  }
  if (chip.title !== title) {
    chip.title = title;
    chip.setAttribute('aria-label', title);
  }
  netLagMarks.forEach((node, i) => {
    const p = players[i],
      point = project(p.rx, (p.y || 0) + 1.25, p.rz);
    // Also over a jelly the host drives while its player is away, unless its keys show there.
    const covered = session.covering(i);
    node.hidden =
      !(session.playerLagging(i) || covered) ||
      !point.visible ||
      (covered && playerHints[i]?.node.hidden === false);
    if (node.hidden) return;
    node.classList.toggle('covered', covered);
    node.setAttribute('aria-label', tr(covered ? 'netPlayerCovered' : 'netPlayerLagging'));
    node.style.left = point.x + 'px';
    node.style.top = point.y + 'px';
  });
  netAskMarks.forEach((node, i) => {
    const p = players[i],
      point = project(p.rx, (p.y || 0) + 1.25, p.rz);
    const ask = netAsks[session.owners[i]];
    node.hidden = !(ask?.until > runSeconds) || !point.visible;
    if (node.hidden) return;
    node.firstChild.textContent = NET_ASKS[ask.what][0];
    node.lastChild.textContent = tr(NET_ASKS[ask.what][1]) + '!';
    node.style.left = point.x + 'px';
    node.style.top = point.y + 'px';
  });
  // A guest whose host has not answered yet: the room it waits in, and a hint after a while.
  const waiting = !session.host && !session.ready && !session.goto;
  document.querySelector('#net-wait').hidden = !waiting || menuOpen;
  if (waiting) {
    document.querySelector('#net-wait-code').textContent = net.room;
    document.querySelector('#net-wait-hint').hidden = performance.now() - netStarted < 8000;
  }
  // Only the host decides what follows a win.
  document.querySelector('#win-wait').hidden = session.host;
  document.querySelector('#win .menu-items').hidden = !session.host;
}
let beholderGlyphs = new Map();
function updatePlayerHints(dt) {
  updateSpawnMarks(dt);
  beholderGlyphs = syncBeholderGlyphs(
    document.querySelector('#player-hints'),
    effects.particles,
    project,
    beholderGlyphs,
  );
  if (net && JellyI18n) updateNetStatus();
  level.floorKeys = [];
  if (!playerHints.length) return;
  // Touch players have the sticks, not keys.
  if (touchMode) {
    for (const hint of playerHints) hint.node.hidden = true;
    return;
  }
  const inactive = menuOpen || won || loadingActive || restartTransition || level.assembly;
  const boxes = [],
    turn = controlTurn();
  playerHints.forEach((hint, i) => {
    if (!hint.labels.length) return;
    if (netAskMarks[i] && !netAskMarks[i].hidden) hint.idle = 0;
    const p = players[i],
      moving =
        Math.hypot(p.vx || 0, p.vz || 0) > 0.08 ||
        [...heldKeys].some((key) => movementKeys[key][0] === i);
    hint.idle = inactive || moving || !JellyPhysics.alive(p) ? 0 : hint.idle + dt;
    const point = project(p.rx, (p.y || 0) + 1.2, p.rz);
    if (controlHintStyle === 'floor') {
      hint.node.hidden = true;
      if (hint.idle >= 2) floorHintKeys(hint, p, turn, level.floorKeys);
      return;
    }
    hint.node.hidden = hint.idle < 2 || !point.visible;
    if (hint.node.hidden) return;
    const x = Math.max(50, Math.min(W - 50, point.x));
    let y = Math.max(110, Math.min(H - 90, point.y));
    for (const box of boxes)
      if (Math.abs(x - box.x) < 98 && Math.abs(y - box.y) < 72) y = box.y - 78;
    boxes.push({ x, y });
    hint.node.style.left = x + 'px';
    hint.node.style.top = y + 'px';
    layoutHint(hint.node, turn);
  });
}
// Near a diagonal view the keys form an X, each in the corner of the screen its jelly will
// move towards; otherwise the usual T (see .player-key-hint in the styles).
// Arrow labels also turn to point the way their key moves; letters stay upright.
const ARROW_LABEL = /^[↑↓←→]$/,
  KEY_UP_ANGLE = [0, -90, 180, 90];
function layoutHint(node, turn) {
  node.classList.toggle('diagonal', turn.diagonal);
  [...node.children].forEach((kbd, k) => {
    const [sx, sy] = turn.screen[k];
    kbd.style.gridColumn = turn.diagonal ? (sx > 0 ? '3' : '1') : '';
    kbd.style.gridRow = turn.diagonal ? (sy > 0 ? '3' : '1') : '';
    const label = kbd.firstElementChild;
    if (!label || !ARROW_LABEL.test(label.textContent)) return;
    // Screen heading of the move, against the arrow's own heading (up, left, down, right).
    const heading = (Math.atan2(sx, -sy) * 180) / Math.PI - KEY_UP_ANGLE[k];
    label.style.rotate = turn.diagonal ? Math.round(heading) + 'deg' : '';
  });
}
function frame(t) {
  const elapsed = last ? Math.max(0, (t - last) / 1000) : 0,
    dt = Math.min(elapsed, 0.05);
  last = t;
  time = t / 1000;
  fpsElapsed += elapsed;
  fpsFrames++;
  if (fpsElapsed >= 0.5) {
    const counter = document.querySelector('#fps');
    if (counter) counter.textContent = Math.round(fpsFrames / fpsElapsed) + ' FPS';
    fpsElapsed = 0;
    fpsFrames = 0;
  }
  updateRestart(dt);
  if (!netTicking()) updateTorches(dt);
  updateLevelAssembly(dt);
  if (cameraIntro) updateCameraIntro(dt);
  else
    angle = reducedMotion ? targetAngle : angle + (targetAngle - angle) * (1 - Math.exp(-dt * 11));
  camera.pitch = reducedMotion
    ? targetPitch
    : camera.pitch + (targetPitch - camera.pitch) * (1 - Math.exp(-dt * 11));
  cameraShake.step(elapsed);
  if (sceneRenderer.ready) simulate(dt, elapsed);
  if (!netTicking()) effects.step(dt, world, goals, players);
  updateGameCamera(dt);
  level.won = won;
  if (menuBackdrop()) {
    menuScene.animate(dt);
    const menuCamera = {
      x: 3.1,
      z: 4.8,
      targetY: 0.2,
      focusHeight: 0.5,
      mode: 'perspective',
      pitch: 24,
      fov: 45,
    };
    sceneRenderer.render(
      menuScene,
      menuScene.players,
      menuCamera,
      -0.15,
      reducedMotion ? 0 : time,
      Math.min(W / 7.5, H / 5),
      dt,
    );
  } else {
    sceneRenderer.render(
      level,
      players,
      gameplayCamera(),
      angle,
      reducedMotion ? 0 : time,
      scale,
      dt,
    );
  }
  updatePlayerHints(dt);
  requestAnimationFrame(frame);
}
function startCameraIntro() {
  level.assembly = !menuOnly && !reducedMotion ? { progress: 0 } : null;
  if (menuOnly) return;
  targetAngle = LevelCamera.angle(definition);
  targetPitch = camera.pitch = LevelCamera.settings(definition).pitch;
  if (reducedMotion) {
    angle = targetAngle;
    cameraIntro = null;
    return;
  }
  angle = targetAngle + Math.PI / 4;
  cameraIntro = { elapsed: 0, overview: 1 };
}
// Centre of a crate (raised by `above` cells), where its teleport flash bursts.
function crateFlashCenter(p, above) {
  return [p.x, (p.y || 0) + JellySoftBody.bodyLift(p) + above, p.z];
}
function stopLevelAssemblySound() {
  if (!level.assembly) return;
  for (const source of level.assembly.whooshSources || []) gameAudio.stopSource(source);
  level.assembly.whooshSources = [];
  level.assembly.whooshes = [];
}
// The masonry flies in from the sides of the screen (see assemblyPosition in the shaders):
// the same hash as the shader picks each block's side, so a whoosh plays from where its
// stones come. Blocks are split by launch order into a few groups, one whoosh each.
const ASSEMBLY_BLOCK_END = 0.7;
function shaderHash([x, y, z]) {
  const fract = (v) => v - Math.floor(v);
  let q = [fract((x + 17) * 0.1031), fract((y + 3) * 0.1031), fract((z + 41) * 0.1031)];
  const d = q[0] * (q[2] + 31.32) + q[1] * (q[1] + 31.32) + q[2] * (q[0] + 31.32);
  q = q.map((v) => v + d);
  return fract((q[0] + q[1]) * q[2]);
}
function assemblyWhooshes() {
  const cells = [...(sceneRenderer.assemblyCells?.values() || [])].sort((a, b) => a[3] - b[3]);
  if (!cells.length) return [];
  const count = Math.max(4, Math.min(9, Math.round(cells.length / 12))),
    whooshes = [];
  for (let k = 0; k < count; k++) {
    const group = cells.slice(
      Math.floor((k / count) * cells.length),
      Math.floor(((k + 1) / count) * cells.length),
    );
    if (!group.length) continue;
    let pan = 0;
    for (const cell of group) {
      const side = Math.floor(shaderHash(cell) * 6),
        screen = project(cell[0], cell[1], cell[2]);
      // From the left or right edge: hard to that side; from above or below: where it lands.
      pan += side === 0 ? -1 : side === 1 ? 1 : (screen.x / W) * 2 - 1;
    }
    const order = group[Math.floor(group.length / 2)][3];
    whooshes.push({
      // A little after the group's launch, while its stones are mid-flight.
      at: ASSEMBLY_BLOCK_END * (order * 0.6 + 0.08),
      pan: Math.max(-0.9, Math.min(0.9, (pan / group.length) * 1.2)),
      rate: 0.9 + ((k * 7) % 5) * 0.05,
    });
  }
  return whooshes;
}
// Effort shows: dust kicked up by crates and barrels moving over the floor, and sweat flying
// off a jelly pushing a load. Also forgets a drop once its body has stood still a moment.
function updateEffortEffects(dt, input) {
  for (const body of bodies)
    if (
      body.fallFrom !== undefined &&
      body.state === 'alive' &&
      runSeconds - (body.landedAt ?? runSeconds) > 0.4
    )
      body.fallFrom = undefined;
  for (const crate of crates) {
    const b = soft.get(crate),
      speed = Math.hypot(crate.vx || 0, crate.vz || 0);
    if (
      crate.state !== 'alive' ||
      speed < 0.25 ||
      !(b.pushingCrate || b.roll) ||
      b.tipping ||
      b.airborne
    ) {
      crate.scuffTimer = 0;
      continue;
    }
    crate.scuffTimer = (crate.scuffTimer || 0) - dt;
    if (crate.scuffTimer > 0) continue;
    crate.scuffTimer = 0.06;
    effects.burst(
      {
        type: 'scuff',
        center: [crate.x, crate.y || 0, crate.z],
        half: crate.large ? 0.47 : 0.38,
        direction: [crate.vx / speed, crate.vz / speed],
        // Even a slow shove raises some dust; a fast roll raises more.
        strength: 0.5 + speed / 4,
      },
      players,
      soft,
    );
  }
  players.forEach((p, i) => {
    const push = input[i],
      effort = Math.hypot(push?.x || 0, push?.z || 0);
    if (p.state !== 'alive' || !effort || !soft.get(p).pushingCrate) {
      // The first drop comes soon after a push starts.
      p.sweatTimer = Math.min(p.sweatTimer ?? 0.15, 0.15);
      return;
    }
    p.sweatTimer -= dt;
    if (p.sweatTimer > 0) return;
    p.sweatTimer = 0.35 + effects.random() * 0.3;
    // Towards the camera, so the drop runs down a face that can be seen.
    const eye = JellyGPU.cameraFrame(camera, angle, W, H, scale).eye,
      dx = eye[0] - p.x,
      dz = eye[2] - p.z,
      length = Math.hypot(dx, dz) || 1;
    effects.burst(
      { type: 'sweat', player: i, toCamera: [dx / length, dz / length] },
      players,
      soft,
    );
  });
}
function updateLevelAssembly(dt) {
  // Network play does not pause for one player's menu: the host's first tick waits for this.
  if (!level.assembly || loadingActive || (menuOpen && !net) || document.hidden) return;
  level.assembly.whooshes ??= assemblyWhooshes();
  level.assembly.whooshSources ??= [];
  level.assembly.progress = Math.min(1, level.assembly.progress + dt / LEVEL_ASSEMBLY_SECONDS);
  while (level.assembly.whooshes[0]?.at <= level.assembly.progress) {
    const { pan, rate } = level.assembly.whooshes.shift();
    const source = gameAudio.playUI('stoneWhoosh', 1, 0, { pan, rate });
    if (source) level.assembly.whooshSources.push(source);
  }
  // Each jelly is summoned with a ring and sparks as it starts to grow in place.
  level.assembly.summoned ??= new Set();
  players.forEach((p, i) => {
    if (level.assembly.summoned.has(i) || JellyGPU.jellySummonProgress?.(level, players, i) == null)
      return;
    level.assembly.summoned.add(i);
    effects.burst({ type: 'summon', player: i }, players, soft);
    respawnTone(i);
  });
  // Crates are teleported in: a white flash above the cell they then drop onto, and a puff
  // of dust with a dull boom as they touch down.
  crates.forEach((p, i) => {
    const key = 'crate-' + i,
      arrival = JellyGPU.crateArrivalProgress?.(level, players, i);
    if (arrival == null) return;
    if (!level.assembly.summoned.has(key)) {
      level.assembly.summoned.add(key);
      p.appearTime = 0;
      respawnTone(0);
      effects.burst({ type: 'crateTeleport', center: crateFlashCenter(p, 0.9) }, players, soft);
    }
    // The drop touches the floor 60% of the way through (assemblyCrateArrival).
    if (arrival < 0.6 || level.assembly.summoned.has(key + '-landed')) return;
    level.assembly.summoned.add(key + '-landed');
    gameAudio.play('crateLand', 0.7);
    effects.burst(
      {
        type: 'dust',
        center: [p.x, p.y || 0, p.z],
        half: p.large ? 0.47 : 0.38,
        strength: 0.45,
      },
      players,
      soft,
    );
  });
  if (level.assembly.progress === 1) level.assembly = null;
}
function updateCameraIntro(dt) {
  if (!cameraIntro || loadingActive || menuOpen || document.hidden) return;
  cameraIntro.elapsed += dt;
  const pose = LevelCamera.intro(definition, cameraIntro.elapsed);
  angle = pose.angle;
  cameraIntro.overview = pose.overview;
  if (pose.done) {
    angle = targetAngle = LevelCamera.angle(definition);
    cameraIntro = null;
  }
}
function cancelCameraIntro() {
  if (cameraIntro) {
    cameraIntro = null;
    targetAngle = angle;
  }
}
function turnCamera(delta) {
  cancelCameraIntro();
  targetAngle += delta;
}
function updateGameCamera(dt, snap = false) {
  const target = JellySharedCamera.target(
      players,
      definition,
      camera,
      angle,
      W,
      H,
      cameraIntro?.overview ?? 0,
    ),
    tracking = snap || reducedMotion ? 1 : 1 - Math.exp(-dt * 3);
  camera.x += (target.x - camera.x) * tracking;
  camera.z += (target.z - camera.z) * tracking;
  camera.targetY += (target.targetY - camera.targetY) * tracking;
  camera.focusHeight += (target.focusHeight - camera.focusHeight) * tracking;
  camera.frameY =
    (camera.frameY ?? target.frameY) +
    (target.frameY - (camera.frameY ?? target.frameY)) * tracking;
  const smoothing =
    snap || reducedMotion ? 1 : 1 - Math.exp(-dt * (target.zoom < autoZoom ? 6 : 1.8));
  autoZoom += (target.zoom - autoZoom) * smoothing;
  zoomCeiling = 1.8 * Math.max(1, JellySharedCamera.CLOSE_ZOOM / target.closest);
  if (zoom > zoomCeiling) {
    zoom = zoomCeiling;
    updateCameraUI();
  }
  scale = Math.min(W / 16, H / 12) * zoom * autoZoom;
}
function showLoadingScreen(title) {
  document.querySelector('#level-intro').hidden = false;
  document.querySelector('#level-intro').classList.add('loading');
  document.querySelector('#level-intro-title').textContent = title;
  document.querySelector('#level-loading').hidden = false;
}
// Texture downloads, e.g. "Stone 1.2 / 3.4 MB", so a slow connection still shows progress.
function loadingDetail(files = []) {
  const megabytes = (bytes) => (bytes / 1048576).toFixed(1);
  return files
    .filter((file) => !file.done)
    .map(
      (file) =>
        tr(file.name) +
        ' ' +
        megabytes(file.loaded) +
        (file.total ? ' / ' + megabytes(file.total) : '') +
        ' ' +
        tr('megabytes'),
    )
    .join(' · ');
}
function updateLoading(progress, stage, files) {
  if (!JellyI18n) return;
  loadingActive = true;
  loadingStage = stage;
  if (menuOnly && !loadingFailed) return;
  showLoadingScreen(currentLevelTitle());
  document.querySelector('#loading-status').textContent = tr(stage);
  document.querySelector('#loading-detail').textContent = loadingDetail(files);
  document.querySelector('#loading-progress').value = progress;
}
// The next page may take a while on a slow connection: show its loading screen at once
// and stop input instead of leaving the finished level visible and interactive.
function navigate(url, title = '', stage = 'loadingLevel', ordered = false) {
  if (leaving) return;
  // In network play the host picks the level and every machine opens it on its order.
  const target = /^\?level=([\w-]+)/.exec(url)?.[1];
  if (net && target && !ordered) {
    net.session.command({ type: 'goto', level: target });
    return;
  }
  leaving = loadingActive = true;
  stopInput();
  document.querySelector('#win').hidden = true;
  document.querySelector('#main-menu').hidden = true;
  document.querySelector('.jelly-settings').hidden = true;
  document.querySelector('#loading-spinner').hidden = false;
  if (JellyI18n) {
    showLoadingScreen(title);
    document.querySelector('#loading-status').textContent = tr(stage);
    document.querySelector('#loading-detail').textContent = '';
    document.querySelector('#loading-progress').removeAttribute('value');
  }
  globalThis.location.href = url;
}
// Returning with Back restores this page from the bfcache with its loading screen up.
addEventListener('pageshow', (e) => {
  if (e.persisted && leaving) globalThis.location.reload();
});
// "07. Name" for a level of the campaign, "E27. Name" for an extra one, just the name else.
function levelTitle(key) {
  const number = JellyLevels.levelNumber(key),
    name = JellyLevels.displayName(JellyLevels.level(key), JellyI18n?.language);
  return number ? number + '. ' + name : name;
}
function gpuFailure(message) {
  document.querySelector('#loading-spinner').hidden = true;
  if (!JellyI18n) return;
  loadingFailed = true;
  updateLoading(0, 'loadingGraphics');
  document.querySelector('#loading-status').textContent = JellyI18n.translateText(message);
  document.querySelector('#loading-progress').hidden = true;
  document.querySelector('#loading-retry').hidden = false;
}
sceneRenderer.onFailure = gpuFailure;
sceneRenderer.onProgress = updateLoading;
if (JellyI18n) updateLoading(0, 'loadingGraphics');
sceneRenderer
  .init()
  .then(async () => {
    if (mapError) {
      gpuFailure(mapError);
      return;
    }
    startCameraIntro();
    updateGameCamera(0, true);
    // Paint "Building the scene" before the geometry is built in one long task.
    // The timeout keeps loading going in a background tab, where frames never come.
    await new Promise((resolve) => {
      const fallback = setTimeout(resolve, 100);
      requestAnimationFrame(() => {
        clearTimeout(fallback);
        setTimeout(resolve, 0);
      });
    });
    // Build and submit the actual scene before revealing it or accepting input.
    if (menuBackdrop()) {
      const menuCamera = {
        x: 3.1,
        z: 4.8,
        targetY: 0.2,
        focusHeight: 0.5,
        mode: 'perspective',
        pitch: 24,
        fov: 45,
      };
      sceneRenderer.render(
        menuScene,
        menuScene.players,
        menuCamera,
        -0.15,
        0,
        Math.min(W / 7.5, H / 5),
        0,
      );
    } else sceneRenderer.render(level, players, camera, angle, 0, scale, 0);
    await sceneRenderer.device?.queue?.onSubmittedWorkDone();
    if (loadingFailed) return;
    document.querySelector('#loading-spinner').hidden = true;
    if (JellyI18n) {
      document.querySelector('#level-loading').hidden = true;
      document.querySelector('#level-intro').hidden = true;
      document.querySelector('#level-intro').classList.remove('loading');
    }
    loadingActive = false;
  })
  .catch((error) => gpuFailure(error.message));
if (net) {
  // Jelly softness is part of the simulation: every machine must keep the same values.
  document.querySelector('#softness').disabled =
    document.querySelector('#decay').disabled =
    document.querySelector('#jelly-reset').disabled =
      true;
  const slider = document.querySelector('#net-ping'),
    show = () =>
      (document.querySelector('#net-ping-value').textContent =
        Math.round(net.transport.ping) + ' ' + tr('ms'));
  document.querySelector('#net-ping-row').hidden = false;
  slider.value = String(net.transport.ping);
  slider.addEventListener('input', () => {
    net.transport.ping = Number(slider.value);
    show();
  });
  show();
}
document.querySelector('#softness').addEventListener('input', (e) => {
  soft.softness = Number(e.target.value);
  document.querySelector('#softness-value').textContent = soft.softness.toFixed(2);
  players.forEach((p) => {
    soft.get(p).sleeping = false;
    soft.get(p).calm = 0;
  });
});
document.querySelector('#decay').addEventListener('input', (e) => {
  soft.decay = Number(e.target.value);
  document.querySelector('#decay-value').textContent = soft.decay.toFixed(2);
});
document
  .querySelector('#mesh')
  .addEventListener('change', (e) => (sceneRenderer.mesh = e.target.checked));
document
  .querySelector('#colliders')
  .addEventListener('change', (e) => (sceneRenderer.colliders = e.target.checked));
document
  .querySelector('#object-colliders')
  .addEventListener('change', (e) => (sceneRenderer.objectColliders = e.target.checked));
document
  .querySelector('#film-grain')
  .addEventListener('change', (e) => (sceneRenderer.grain = e.target.checked));
document
  .querySelector('#ambient-dust')
  .addEventListener('change', (e) => (sceneRenderer.dust = e.target.checked));
document.querySelector('#level-pillars').addEventListener('change', (e) => {
  sceneRenderer.pillars = e.target.checked;
  sceneRenderer.bridgeKey = undefined; // rebuild the static masonry
});
document
  .querySelector('#depth-glow')
  .addEventListener('change', (e) => (sceneRenderer.underglow = e.target.checked));
for (const radio of document.querySelectorAll('[name=control-hints]'))
  radio.addEventListener('change', (e) => (controlHintStyle = e.target.value));
for (const radio of document.querySelectorAll('[name=see-through]'))
  radio.addEventListener('change', (e) => (sceneRenderer.seeThrough = e.target.value));
for (const radio of document.querySelectorAll('[name=depth-glow-color]'))
  radio.addEventListener('change', (e) => (sceneRenderer.depthGlowColor = e.target.value));
function applyPlayer1Shape(shape = sceneRenderer?.playerSkin?.shape || 'cube') {
  if (!players?.[0]) return;
  players[0].shape = shape;
  soft.get(players[0]).setShape?.(shape);
  // Cut the figure's debris pieces now, between frames, rather than on its first break.
  globalThis.setTimeout?.(() => prepareShapeChunks(shape), 0);
}
for (const radio of document.querySelectorAll('[name=player1-skin-material]'))
  radio.addEventListener('change', (e) =>
    sceneRenderer.setPlayerSkin?.({ material: e.target.value }),
  );
// Developer panel: alternative looks of models (see MODEL_STYLES in renderer/props.js), one
// radio group per model, kept between visits so a combination can be judged over reloads.
const MODEL_STYLE_KEY = 'jelly-dnd.model-styles';
let modelStyles = {};
try {
  modelStyles = JSON.parse(globalThis.localStorage?.getItem(MODEL_STYLE_KEY) || '{}') || {};
} catch {}
for (const group of document.querySelectorAll('[data-model-style]')) {
  const model = group.dataset?.modelStyle,
    radios = [...(group.querySelectorAll?.('input[type=radio]') || [])];
  if (!model || !radios.length) continue;
  if (radios.some((radio) => radio.value === modelStyles[model]))
    for (const radio of radios) radio.checked = radio.value === modelStyles[model];
  sceneRenderer.setModelStyle?.(model, radios.find((radio) => radio.checked)?.value);
  for (const radio of radios)
    radio.addEventListener('change', (e) => {
      modelStyles[model] = e.target.value;
      sceneRenderer.setModelStyle?.(model, e.target.value);
      try {
        globalThis.localStorage?.setItem(MODEL_STYLE_KEY, JSON.stringify(modelStyles));
      } catch {}
    });
}
// Test rolling with Shift (see Soft.wantsTumble), local games only: kept between visits.
const ROLL_KEY = 'jelly-dnd.roll-shift';
try {
  rollByKey = globalThis.localStorage?.getItem(ROLL_KEY) === 'on';
} catch {}
document.querySelector('#roll-shift').checked = rollByKey;
document.querySelector('#roll-shift').addEventListener('change', (e) => {
  rollByKey = e.target.checked;
  try {
    globalThis.localStorage?.setItem(ROLL_KEY, rollByKey ? 'on' : 'off');
  } catch {}
});
for (const radio of document.querySelectorAll('[name=player1-skin-shape]'))
  radio.addEventListener('change', (e) => {
    sceneRenderer.setPlayerSkin?.({ shape: e.target.value });
    applyPlayer1Shape(e.target.value);
  });
for (const [id, property] of [
  ['grain-strength', 'grainStrength'],
  ['grain-size', 'grainSize'],
  ['dust-density', 'dustDensity'],
  ['dust-speed', 'dustSpeed'],
  ['depth-glow-strength', 'depthGlowStrength'],
])
  document.querySelector(`#${id}`).addEventListener('input', (e) => {
    sceneRenderer[property] = Number(e.target.value) / 100;
    document.querySelector(`#${id}-value`).textContent = e.target.value + '%';
  });
// Developer panel: settings that only matter while another one is on are locked with it, and
// ↺ puts its group back to the values written in the page.
const devInput = (id) => document.querySelector(`#${id}`),
  devRadios = (name) => [...document.querySelectorAll(`[name=${name}]`)],
  devLocks = [
    [() => devInput('film-grain').checked, ['grain-strength', 'grain-size']],
    [() => devInput('ambient-dust').checked, ['dust-density', 'dust-speed']],
    // The light from the depths falls on the pillars under the level.
    [() => devInput('level-pillars').checked, ['depth-glow']],
    [
      () => devInput('level-pillars').checked && devInput('depth-glow').checked,
      ['depth-glow-strength', 'depth-glow-color'],
    ],
  ],
  // A name is a radio group's (its options) or else an input's id.
  devControls = (names) =>
    names.flatMap((name) => {
      const options = devRadios(name);
      return options.length ? options : [devInput(name)];
    }),
  syncDevLocks = () => {
    for (const [on, names] of devLocks)
      for (const input of devControls(names)) input.disabled = !on();
  };
for (const id of ['film-grain', 'ambient-dust', 'level-pillars', 'depth-glow'])
  devInput(id).addEventListener('change', syncDevLocks);
for (const [button, names] of [
  ['jelly-reset', ['softness', 'decay']],
  ['grain-reset', ['film-grain', 'grain-strength', 'grain-size']],
  ['dust-reset', ['ambient-dust', 'dust-density', 'dust-speed']],
  ['pillars-reset', ['level-pillars', 'depth-glow', 'depth-glow-color', 'depth-glow-strength']],
])
  devInput(button).addEventListener('click', () => {
    for (const input of devControls(names)) {
      if (input.type === 'range') {
        input.value = input.defaultValue;
        input.dispatchEvent(new Event('input'));
        continue;
      }
      input.checked = input.defaultChecked;
      if (input.type === 'checkbox' || input.checked) input.dispatchEvent(new Event('change'));
    }
    syncDevLocks();
  });
syncDevLocks();
function updateCameraUI() {
  document.querySelector('#camera-zoom-value').textContent = Math.round(zoom * 100) + '%';
  document.querySelector('#camera-pitch').value = targetPitch;
  document.querySelector('#camera-pitch-value').textContent = Math.round(targetPitch) + '°';
  document.querySelector('#camera-fov-value').textContent = camera.fov + '°';
  document.querySelector('#camera-fov').disabled = camera.mode !== 'perspective';
}
document.querySelector('#camera-mode').addEventListener('change', (e) => {
  if (e.target.type !== 'radio') return;
  stopInput();
  camera.mode = e.target.value;
  targetPitch = camera.pitch = cameraPitches[camera.mode];
  updateCameraUI();
});
function setCameraZoom(value) {
  zoom = Math.max(0.65, Math.min(zoomCeiling, value));
  resize();
  updateCameraUI();
}
document
  .querySelector('#camera-zoom-out')
  .addEventListener('click', () => setCameraZoom(zoom * 0.8));
document
  .querySelector('#camera-zoom-in')
  .addEventListener('click', () => setCameraZoom(zoom * 1.25));
document
  .querySelector('#camera-turn-left')
  .addEventListener('click', () => turnCamera(-Math.PI / 4));
document
  .querySelector('#camera-turn-right')
  .addEventListener('click', () => turnCamera(Math.PI / 4));
document.querySelector('#camera-pitch').addEventListener('input', (e) => {
  targetPitch = camera.pitch = Number(e.target.value);
  cameraPitches[camera.mode] = camera.pitch;
  updateCameraUI();
});
document.querySelector('#camera-fov').addEventListener('input', (e) => {
  camera.fov = Number(e.target.value);
  updateCameraUI();
});
// Back to the level's own view: perspective, its pitch and angle, default zoom and FOV.
document.querySelector('#camera-reset').addEventListener('click', () => {
  stopInput();
  cancelCameraIntro();
  camera.mode = 'perspective';
  for (const radio of document.querySelectorAll('[name=game-camera-projection]'))
    radio.checked = radio.value === camera.mode;
  cameraPitches.ortho = 30;
  cameraPitches.perspective = targetPitch = camera.pitch = LevelCamera.settings(definition).pitch;
  const fov = document.querySelector('#camera-fov');
  fov.value = fov.defaultValue;
  camera.fov = Number(fov.defaultValue);
  targetAngle = LevelCamera.angle(definition);
  setCameraZoom(1);
});
updateCameraUI();
canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    if (menuOpen) return;
    setCameraZoom(zoom * Math.exp(-e.deltaY * 0.001));
  },
  { passive: false },
);
function endOrbit() {
  if (!orbitGesture) return;
  const id = orbitGesture.id;
  orbitGesture = null;
  if (canvas.hasPointerCapture?.(id)) canvas.releasePointerCapture(id);
}
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointermove', (e) => {
  if (!orbitGesture || e.pointerId !== orbitGesture.id) return;
  if (e.pointerType !== 'touch' && !(e.buttons & 2)) {
    endOrbit();
    return;
  }
  targetAngle -= (e.clientX - orbitGesture.x) * 0.008;
  targetPitch = Math.max(20, Math.min(85, targetPitch + (e.clientY - orbitGesture.y) * 0.25));
  cameraPitches[camera.mode] = targetPitch;
  updateCameraUI();
  orbitGesture.x = e.clientX;
  orbitGesture.y = e.clientY;
});
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
  canvas.addEventListener(type, (e) => {
    if (e.pointerId === orbitGesture?.id) endOrbit();
  });
canvas.addEventListener('pointerdown', (e) => {
  if (menuOpen || restartTransition || loadingActive) return;
  // The right mouse button, or a finger on the scene outside the sticks, orbits the camera.
  if (e.button === 2 || e.pointerType === 'touch') {
    e.preventDefault();
    cancelCameraIntro();
    endOrbit();
    orbitGesture = { id: e.pointerId, x: e.clientX, y: e.clientY };
    canvas.setPointerCapture(e.pointerId);
    return;
  }
});
requestAnimationFrame(frame);
focusPlayer(0);
updateUI();

function refreshLanguage() {
  document
    .querySelectorAll('.player-key-hint')
    .forEach((node) => node.setAttribute('aria-label', tr('helpMove')));
  if (JellyI18n) {
    // The title is drawn letter by letter: the first word in the jellies' colours, each "o" of
    // the second (Latin or Cyrillic, U+043E) a skull.
    const title = document.querySelector('#menu-title');
    title.replaceChildren();
    const word = document.createElement('span');
    word.className = 'jelly-word';
    [...tr('titleJelly')].forEach((letter, i) => {
      const span = document.createElement('span');
      span.className = 'jelly-letter';
      span.style.color = colors[i % colors.length];
      span.textContent = letter;
      word.append(span);
    });
    const and = document.createElement('span');
    and.textContent = ' ' + tr('titleAnd');
    title.append(word, and, document.createElement('br'));
    const bones = document.createElement('span');
    bones.className = 'bones-word';
    bones.setAttribute('aria-hidden', 'true');
    for (const letter of tr('titleBones')) {
      if (['o', '\u043e'].includes(letter.toLowerCase())) {
        const skull = document.createElement('span');
        skull.className = 'title-skull';
        skull.innerHTML = skullMarkup();
        bones.append(skull);
      } else bones.append(document.createTextNode(letter));
    }
    title.append(bones);
    title.setAttribute('aria-label', tr('titleFull'));
    document.title = tr('titleFull');
  }
  if (JellyI18n && !menuOnly)
    document.querySelector('#level-intro-title').textContent = currentLevelTitle();
  if (loadingActive && !loadingFailed)
    document.querySelector('#loading-status').textContent = tr(loadingStage);
  updateSoundButton();
  updateRunSkulls();
  if (JellyI18n) document.querySelector('#play').textContent = tr(hasPlayed ? 'resume' : 'play');
  document.querySelectorAll('[data-level-name]').forEach((node) => {
    node.textContent = JellyLevels.displayName(
      JellyLevels.level(node.dataset.levelName),
      JellyI18n?.language,
    );
  });
  updateMenuCurrentLevel();
  updateLevelLocks();
  updateUI();
  if (won && JellyI18n) refreshWin();
  if (JellyI18n) updateLobby();
}
// The network lobbies (levels/lobby.json, levels/lobby-4.json): no campaign progress.
function inLobby() {
  return JellyLevels.lobbyPlayers(levelKey()) > 0;
}
// The level this page plays, by its key (the file name without ".json"): the address's
// ?level=, 'editor' for a map sent from the editor, the campaign's first when it names none.
function levelKey() {
  const key = /(?:^|[?&])level=([\w-]+)(?:&|$)/.exec(globalThis.location?.search || '')?.[1];
  if (key === 'editor') return key;
  return key && JellyLevels.levelKind(key) ? key : JellyLevels.campaignKeys[0];
}
function currentLevelTitle() {
  if (menuOnly) return '';
  const key = levelKey(),
    number = key === 'editor' ? '' : JellyLevels.levelNumber(key),
    name = JellyLevels.displayName(definition, JellyI18n?.language);
  return number ? number + '. ' + name : name;
}
function updateMenuCurrentLevel() {
  const label = document.querySelector('#menu-current-level');
  if (!label) return;
  label.hidden = menuOnly;
  label.textContent = menuOnly ? '' : currentLevelTitle();
}
// The editor opens on the map being played, any but a lobby: it is handed the file name.
function openEditor() {
  const key = menuOnly ? '' : levelKey(),
    kind = JellyLevels.levelKind(key),
    file = ['campaign', 'extra', 'dark'].includes(kind) ? JellyLevels.levelFile(key) : null;
  try {
    if (file) globalThis.sessionStorage?.setItem(JellyLevels.EDITOR_LEVEL_KEY, file);
    else globalThis.sessionStorage?.removeItem(JellyLevels.EDITOR_LEVEL_KEY);
  } catch {}
  navigate('editor.html', '', 'loadingEditor');
}
function formatRunTime(seconds) {
  const n = Math.floor((seconds + 1e-9) * 100);
  return `${Math.floor(n / 6000)}:${String(Math.floor(n / 100) % 60).padStart(2, '0')}.${String(n % 100).padStart(2, '0')}`;
}
function statIcon(kind, slot) {
  const icon = document.createElement('span');
  icon.className = 'stat-icon stat-' + kind;
  icon.setAttribute('aria-hidden', 'true');
  if (kind === 'skull') {
    icon.innerHTML = skullMarkup(false, darkRun());
    return icon;
  }
  if (kind === 'jelly') icon.style.color = colors[slot];
  const drawings = {
    // A torch flame: amber once a run has put out every torch of the level.
    torch:
      '<path d="M12 2.5c.6 3.2 5 5 5 10.2a5 5 0 0 1-10 0c0-2.5 1.3-4 2.6-5 .2 2 1.1 3 2.3 3.3-.7-2.6-.6-5.4.1-8.5Z"/>',
    moon: '<path d="M19.5 14.6A8 8 0 1 1 9.4 4.5a6.4 6.4 0 0 0 10.1 10.1Z"/>',
    timer:
      '<path d="M9 2h6M12 2v3m6 1 2-2"/><circle cx="12" cy="14" r="8"/><path d="M12 9v5l3 2"/>',
    jelly:
      '<path d="M16 3 29 10 16 17 3 10Z" fill="currentColor" fill-opacity=".55"/><path d="M3 10v14l13 7V17Z" fill="currentColor" fill-opacity=".3"/><path d="m16 17 13-7v14l-13 7Z" fill="currentColor" fill-opacity=".18"/><path d="m16 3 13 7v14l-13 7-13-7V10Zm0 14v14M3 10l13 7 13-7" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M8 15c-3-1-4 0-4 3 0 2 1 4 2 5v3l5 3v-3c2 0 3-1 3-3 0-3-2-6-6-8Z" fill="currentColor"/><path d="m6 19 2 1v3l-2-1Zm4 2 2 1v3l-2-1Z" fill="#142023"/>',
  };
  icon.innerHTML =
    '<svg viewBox="' +
    (kind === 'jelly' ? '0 0 32 34' : '0 0 24 24') +
    '" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" focusable="false">' +
    drawings[kind] +
    '</svg>';
  return icon;
}
// Shared SVG asset for the title, death statistics and skull counters.
// Keep the crack overlay separate so intact and broken icons use the same drawing.
// `dark`: the Dark World skull, blackened with burning violet sockets. A cracked one shows
// its twin with the light gone out, laid over it (see .skull-out in style.css).
function skullMarkup(crack = false, dark = false) {
  const image = (name, extra = '') =>
    '<img class="skull-image' +
    extra +
    '" src="assets/icons/' +
    name +
    '.svg" alt="" aria-hidden="true" draggable="false">';
  return (
    (dark
      ? image('skull-dark') + (crack ? image('skull-dark-out', ' skull-out') : '')
      : image('skull')) +
    (crack
      ? '<svg class="skull-crack" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><path d="M35 3 29 15l7 7-9 9 4 6" fill="none" stroke="#151819" stroke-width="3.5" stroke-linejoin="round"/></svg>'
      : '')
  );
}
// The team starts each run with three skulls; every death cracks one. The level
// counts as complete either way, and the best number kept is remembered per level.
const RUN_SKULLS = 3;
function winSkullCrackDelay(index, count = RUN_SKULLS) {
  return 1.75 + (count - index - 1) * 0.4;
}
function skullsLeft() {
  return Math.max(0, RUN_SKULLS - runDeaths.reduce((sum, deaths) => sum + deaths, 0));
}
// A Dark World level (its own twin, or a map with the dark theme) is played for dark skulls.
function darkRun() {
  return (
    !menuOnly && (definition?.theme === 'dark' || JellyLevels.levelKind(levelKey()) === 'dark')
  );
}
function skullIcon(intact, dark = false) {
  const icon = document.createElement('span');
  icon.className = 'run-skull' + (intact ? '' : ' cracked') + (dark ? ' dark' : '');
  icon.setAttribute('aria-hidden', 'true');
  icon.innerHTML = skullMarkup(true, dark);
  return icon;
}
function skullRow(host, kept, dark = false) {
  host.replaceChildren(...Array.from({ length: RUN_SKULLS }, (_, i) => skullIcon(i < kept, dark)));
  host.setAttribute('aria-label', tr('skullsKept') + ': ' + kept + ' / ' + RUN_SKULLS);
}
function updateRunSkulls() {
  if (!JellyI18n) return;
  const host = document.querySelector('#run-skulls'),
    left = skullsLeft();
  host.hidden = menuOnly;
  if (host.children.length !== RUN_SKULLS) skullRow(host, left, darkRun());
  [...host.children].forEach((skull, i) => {
    const cracked = i >= left;
    // Rightmost skulls crack first, with a short shake and flash.
    if (cracked && !skull.classList.contains('cracked')) skull.classList.add('cracked', 'breaking');
    else if (!cracked) skull.classList.remove('cracked', 'breaking');
  });
  host.setAttribute('aria-label', tr('skullsKept') + ': ' + left + ' / ' + RUN_SKULLS);
  // A restart brings all three back, so point at it once one has been lost.
  document.querySelector('#restart-hint')?.classList.toggle('restart-ready', left < RUN_SKULLS);
}
function refreshWin() {
  const time = document.querySelector('#win-time');
  time.replaceChildren(statIcon('timer'), document.createTextNode(formatRunTime(runSeconds)));
  time.setAttribute('aria-label', tr('completionTime') + ': ' + formatRunTime(runSeconds));
  const deaths = document.querySelector('#win-deaths');
  deaths.replaceChildren();
  players.forEach((p, i) => {
    const row = document.createElement('div');
    row.className = 'death-stat';
    row.setAttribute('aria-label', tr(names[p.slot]) + ', ' + tr('deaths') + ': ' + runDeaths[i]);
    row.append(statIcon('jelly', p.slot), statIcon('skull'), String(runDeaths[i]));
    deaths.append(row);
  });
  const key = levelKey(),
    next = key === 'editor' ? null : JellyLevels.nextLevel(key);
  document.querySelector('#win-title').textContent = tr(
    key !== 'editor' && !next ? 'demoComplete' : 'levelComplete',
  );
  document.querySelector('#win-level-name').textContent = currentLevelTitle();
  // Skulls appear one by one, then the lost ones crack from right to left.
  const kept = skullsLeft();
  skullRow(document.querySelector('#win-skulls'), kept, darkRun());
  const winSkulls = [...document.querySelector('#win-skulls').children];
  winSkulls.forEach((skull, i) => {
    const crackDelay = winSkullCrackDelay(i, winSkulls.length);
    skull.style.setProperty('--appear', 0.3 + i * 0.4 + 's');
    skull.style.setProperty('--crack', crackDelay + 's');
    if (!winShown && i >= kept)
      gameAudio.playUI('skullCrack', 1, crackDelay, { allowOverlap: true });
  });
  document.querySelector('#win-next').textContent = tr(
    next ? 'nextLevel' : key === 'editor' ? 'editor' : 'levels',
  );
  // Every torch out: say so, and open the way into the level's Dark World if it has one.
  const out = torchesOut(),
    dark = out && key !== 'editor' ? JellyLevels.darkOf(key) : null,
    banner = document.querySelector('#win-dark');
  banner.hidden = !out;
  banner.replaceChildren();
  if (out) {
    const line = (kind, text) => {
      const row = document.createElement('p');
      row.className = 'win-dark-line win-dark-' + kind;
      row.append(statIcon(kind), document.createTextNode(tr(text)));
      banner.append(row);
    };
    line('torch', 'torchesOut');
    if (dark && JellyProgress?.canPlay(dark)) line('moon', 'darkOpened');
  }
  document.querySelector('#win-dark-go').hidden = !(dark && JellyProgress?.canPlay(dark));
}
const winButtons = () => [...document.querySelectorAll('#win .menu-items button:not([hidden])')];
function selectWinItem(index, focus = true) {
  const buttons = winButtons();
  const previous = winSelected;
  winSelected = (index + buttons.length) % buttons.length;
  if (winShown && winSelected !== previous) gameAudio.playUI('uiMove');
  buttons.forEach((button, i) => button.classList.toggle('selected', i === winSelected));
  if (focus) buttons[winSelected].focus({ preventScroll: true });
}
function handleWinKey(e) {
  const k = e.code;
  if (['ArrowDown', 'ArrowRight', 'KeyS', 'KeyD', 'Tab'].includes(k)) {
    e.preventDefault();
    selectWinItem(winSelected + (e.shiftKey && k === 'Tab' ? -1 : 1));
  } else if (['ArrowUp', 'ArrowLeft', 'KeyW', 'KeyA'].includes(k)) {
    e.preventDefault();
    selectWinItem(winSelected - 1);
  } else if (k === 'Enter' || k === 'KeyE') {
    e.preventDefault();
    if (!e.repeat) winButtons()[winSelected]?.click();
  } else if (k === 'Escape' || k === 'KeyQ') {
    e.preventDefault();
    if (!e.repeat) setMenu(true);
  }
}
// Torches per level, for the menu's marks (counted once: reading a level copies it).
const levelTorchCounts = new Map();
function levelTorches(key) {
  if (!levelTorchCounts.has(key)) {
    let count = 0;
    try {
      count = JellyLevels.level(key).torches?.length ?? 0;
    } catch {}
    levelTorchCounts.set(key, count);
  }
  return levelTorchCounts.get(key);
}
// A level's row shows the level or, once it has opened, its Dark World twin: data-level names
// the one shown, which the row's stats, lock and click follow. The number stays the level's.
function setLevelVariant(button, dark) {
  const key = dark ? button.dataset.darkLevel : button.dataset.lightLevel;
  if (!key || button.dataset.level === key) return;
  if (dark && JellyProgress && !JellyProgress.canPlay(key)) return;
  button.dataset.level = key;
  button.classList.toggle('level-dark', dark);
  const name = button.querySelector('[data-level-name]');
  name.dataset.levelName = key;
  name.textContent = JellyLevels.displayName(JellyLevels.level(key), JellyI18n?.language);
  updateLevelLocks();
}
// Whether the row of a level can switch to its Dark World twin.
const darkSwitchable = (button) =>
  !!button?.dataset?.darkLevel &&
  (!JellyProgress || JellyProgress.canPlay(button.dataset.darkLevel));
// Once the players have put out every torch of some level, each level shows whether its
// torches are out and, where it has a Dark World twin, whether that is done. Once the twin is
// open its crescent also switches the row to it and back.
function updateDarkMarks(button, levelId, stats) {
  const light = button.dataset.lightLevel ?? levelId,
    twin = button.dataset.darkLevel,
    show = !!JellyProgress?.discovered;
  let marks = stats.querySelector('.level-marks');
  if (!marks) {
    marks = document.createElement('span');
    marks.className = 'level-marks';
    stats.prepend(marks);
  }
  marks.hidden = !show;
  if (!show) return;
  const mark = (kind, on, label) => {
    const icon = statIcon(kind);
    icon.classList.add('level-mark', on ? 'achieved' : 'pending');
    icon.removeAttribute('aria-hidden');
    icon.setAttribute('role', 'img');
    icon.setAttribute('aria-label', tr(label));
    icon.title = tr(label);
    return icon;
  };
  const doused = JellyProgress.doused(light),
    moon = twin
      ? mark(
          'moon',
          JellyProgress.completed(twin),
          JellyProgress.completed(twin) ? 'darkComplete' : 'darkIncomplete',
        )
      : null;
  if (moon && darkSwitchable(button)) {
    const dark = button.dataset.level === twin;
    moon.classList.add('switch');
    moon.classList.toggle('current', dark);
    moon.title += ' · ' + tr('darkSwitch') + ' (← →)';
    moon.addEventListener('click', (event) => {
      // The crescent sits inside the row's button: switch without starting the level.
      event.stopPropagation();
      event.preventDefault();
      gameAudio.playUI('uiMove');
      setLevelVariant(button, button.dataset.level !== twin);
    });
  }
  marks.replaceChildren(
    ...(levelTorches(light)
      ? [mark('torch', doused, doused ? 'torchesDoused' : 'torchesBurning')]
      : []),
    ...(moon ? [moon] : []),
  );
}
function updateLevelLocks() {
  document.querySelectorAll('[data-level]').forEach((button) => {
    const levelId = button.dataset.level;
    const locked = JellyProgress && !JellyProgress.canPlay(levelId);
    let stats = button.querySelector('.level-stats');
    if (!stats) {
      stats = document.createElement('span');
      stats.className = 'level-stats';
      button.append(stats);
    }
    let best = stats.querySelector('.level-best');
    if (!best) {
      best = document.createElement('span');
      best.className = 'level-best';
      stats.append(best);
    }
    const seconds = JellyProgress?.bestTime(levelId);
    const value = seconds == null ? '\u2014' : formatRunTime(seconds);
    best.replaceChildren(statIcon('timer'), document.createTextNode(value));
    best.setAttribute('aria-label', tr('bestTime') + ': ' + value);
    const kept = JellyProgress?.bestSkulls?.(levelId) ?? null;
    let skulls = stats.querySelector('.level-skulls');
    if (!skulls) {
      skulls = document.createElement('span');
      skulls.className = 'level-skulls';
      stats.append(skulls);
    }
    // No record yet: the skulls' place stays empty, so the row's columns still line up.
    skulls.classList.toggle('empty', kept === null);
    if (kept === null) {
      skulls.replaceChildren();
      skulls.removeAttribute('aria-label');
    }
    if (kept !== null) skullRow(skulls, kept, !!JellyLevels.lightOf(levelId));
    button.disabled = !!locked;
    button.classList.toggle('locked', !!locked);
    let icon = stats.querySelector('.level-lock');
    if (!icon) {
      icon = document.createElement('span');
      icon.className = 'level-lock';
      icon.setAttribute('aria-hidden', 'true');
      icon.innerHTML =
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>';
      stats.append(icon);
    }
    icon.hidden = !locked;
    updateDarkMarks(button, levelId, stats);
  });
  // ← → switch a row to its Dark World twin: said in the footer while any twin is open.
  const hint = document.querySelector('#menu-dark-hint');
  if (hint) hint.hidden = ![...document.querySelectorAll('[data-dark-level]')].some(darkSwitchable);
}
function menuButtons() {
  const screen = menuHelp
    ? '#menu-back'
    : menuLevelSelect
      ? '#menu-levels button:not(:disabled)'
      : menuOnline
        ? '#menu-online :is(button, input)'
        : '#menu-root button:not([hidden])';
  // The room card's copy button comes last, after the screen's own items.
  return [...document.querySelectorAll(screen + ', #room-card:not([hidden]) button')];
}
function selectMenuItem(index, focus = true) {
  const buttons = menuButtons();
  const previous = menuSelected;
  menuSelected = (index + buttons.length) % buttons.length;
  if (menuOpen && menuSelected !== previous) gameAudio.playUI('uiMove');
  buttons.forEach((button, i) => button.classList.toggle('selected', i === menuSelected));
  if (focus) {
    const button = buttons[menuSelected];
    button?.focus({ preventScroll: true });
    const list = menuLevelSelect && button?.closest('.level-list');
    if (list) {
      const item = button.getBoundingClientRect(),
        box = list.getBoundingClientRect();
      if (item.top < box.top) list.scrollTop += item.top - box.top;
      else if (item.bottom > box.bottom) list.scrollTop += item.bottom - box.bottom;
    }
  }
}
function isDevMenuOpen() {
  const panel = document.querySelector('#dev-menu-panel');
  return Boolean(panel && !panel.hidden);
}
function setDevMenu(open) {
  const panel = document.querySelector('#dev-menu-panel'),
    toggle = document.querySelector('#dev-menu-toggle');
  if (!panel || !toggle) return;
  panel.hidden = !open;
  toggle.setAttribute?.('aria-expanded', String(Boolean(open)));
}
function showMenuScreen(screen) {
  setDevMenu(false);
  menuHelp = screen === 'help';
  menuLevelSelect = screen === 'levels';
  menuOnline = screen === 'online';
  if (menuLevelSelect) {
    // Coming from a Dark World level, its row shows that level.
    document
      .querySelectorAll('[data-dark-level]')
      .forEach((button) => setLevelVariant(button, button.dataset.darkLevel === levelKey()));
    updateLevelLocks();
  }
  document.querySelector('#menu-root').hidden = menuHelp || menuLevelSelect || menuOnline;
  document.querySelector('#menu-help').hidden = !menuHelp;
  document.querySelector('#menu-levels').hidden = !menuLevelSelect;
  document.querySelector('#menu-online').hidden = !menuOnline;
  document.querySelector('#net-join-error').hidden = true;
  document.querySelector('#main-menu').classList.toggle('selecting-level', menuLevelSelect);
  document
    .querySelector('#main-menu')
    .classList.toggle('submenu', menuHelp || menuLevelSelect || menuOnline);
  updateOnlineMenu();
  const buttons = menuButtons(),
    currentLevelIndex = menuLevelSelect
      ? buttons.findIndex((button) => button.dataset.level === levelKey())
      : -1;
  selectMenuItem(currentLevelIndex >= 0 ? currentLevelIndex : 0);
}
// Back from a submenu: from the levels of a game being created, back to the online screen.
function menuBack() {
  if (menuLevelSelect && hostingRoom) {
    hostingRoom = null;
    showMenuScreen('online');
  } else showMenuScreen('root');
}
// Menu items that depend on network play, and the room card with its code and invite link.
function updateOnlineMenu() {
  const guest = net && !net.session.host,
    exit = document.querySelector('#exit-to-menu');
  document.querySelector('#show-online').hidden = Boolean(net);
  // A guest follows the host's choice of level.
  document.querySelector('#show-levels').hidden = Boolean(guest);
  exit.dataset.t = net ? 'netLeave' : 'mainMenu';
  exit.textContent = tr(exit.dataset.t);
  const room = net?.room ?? hostingRoom,
    card = document.querySelector('#room-card');
  card.hidden = !room || menuHelp || menuOnline || (!net && !menuLevelSelect);
  document.querySelector('#room-code').textContent = room || '';
  document.querySelector('#room-note').hidden = !(hostingRoom && menuLevelSelect);
  document.querySelector('#net-code').placeholder = tr('netCodePlaceholder');
}
async function copyInvite() {
  const button = document.querySelector('#copy-invite'),
    link = inviteLink(net?.room ?? hostingRoom);
  let copied = false;
  try {
    await navigator.clipboard.writeText(link);
    copied = true;
  } catch {
    // Embedded pages (itch.io) may not get the clipboard API: the old way.
    const field = document.createElement('textarea');
    field.value = link;
    document.body.append(field);
    field.select();
    try {
      copied = document.execCommand('copy');
    } catch {}
    field.remove();
  }
  button.textContent = tr(copied ? 'netCopied' : 'netCopyFailed');
  clearTimeout(copyInvite.timer);
  copyInvite.timer = setTimeout(() => (button.textContent = tr('netCopyLink')), 1800);
}
function joinRoom() {
  const field = document.querySelector('#net-code'),
    code = parseRoomCode(field.value);
  document.querySelector('#net-join-error').hidden = Boolean(code);
  if (!code) {
    field.focus();
    return;
  }
  navigate(inviteLink(code), '', 'loadingLevel');
}
function showMenuHelp(show) {
  showMenuScreen(show ? 'help' : 'root');
}
function handleMenuKey(e) {
  const k = e.code;
  if (isDevMenuOpen()) {
    const links = [...document.querySelectorAll('#dev-menu-panel .dev-menu-link')];
    if (k === 'Escape' || k === 'KeyQ') {
      e.preventDefault();
      if (!e.repeat) {
        setDevMenu(false);
        document.querySelector('#dev-menu-toggle')?.focus?.({ preventScroll: true });
      }
      return;
    }
    if (['ArrowDown', 'ArrowUp', 'KeyS', 'KeyW'].includes(k) && links.length) {
      e.preventDefault();
      const current = links.indexOf(document.activeElement);
      const step = k === 'ArrowUp' || k === 'KeyW' ? -1 : 1;
      const next =
        current < 0
          ? step > 0
            ? 0
            : links.length - 1
          : (current + step + links.length) % links.length;
      links[next].focus({ preventScroll: true });
      return;
    }
    if ((k === 'Enter' || k === 'KeyE') && e.target?.closest?.('#dev-menu-panel')) {
      if (k === 'KeyE' && !e.repeat) {
        e.preventDefault();
        e.target.click();
      }
      return;
    }
    if ((k === 'Enter' || k === 'Space') && e.target?.id === 'dev-menu-toggle') return;
  } else if ((k === 'Enter' || k === 'Space') && e.target?.id === 'dev-menu-toggle') {
    return;
  }
  // On a level whose Dark World twin is open, → shows the twin and ← the level again.
  const levelRow = menuLevelSelect ? menuButtons()[menuSelected] : null;
  if (['ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD'].includes(k) && darkSwitchable(levelRow)) {
    e.preventDefault();
    const dark = k === 'ArrowRight' || k === 'KeyD';
    if (!e.repeat && (levelRow.dataset.level === levelRow.dataset.darkLevel) !== dark) {
      gameAudio.playUI('uiMove');
      setLevelVariant(levelRow, dark);
    }
  } else if (
    ['ArrowDown', 'ArrowRight', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'KeyW', 'KeyA'].includes(k)
  ) {
    e.preventDefault();
    selectMenuItem(menuSelected + (['ArrowUp', 'ArrowLeft', 'KeyW', 'KeyA'].includes(k) ? -1 : 1));
  } else if (k === 'Enter' || k === 'KeyE') {
    e.preventDefault();
    if (!e.repeat) menuButtons()[menuSelected]?.click();
  } else if (k === 'Escape' || k === 'KeyQ') {
    e.preventDefault();
    if (e.repeat) return;
    if (menuHelp || menuLevelSelect || menuOnline) menuBack();
    else if (hasPlayed) setMenu(false);
  }
}
// The title scene with the archer stands behind the menu on the title page and before the
// first play; a pause menu opened during play shows the level itself, frozen behind it.
function menuBackdrop() {
  return menuOpen && menuScene && (menuOnly || !hasPlayed);
}
function setMenu(open) {
  const backdrop = menuBackdrop();
  if (open) stopLevelAssemblySound();
  menuOpen = open;
  // Switching between the title scene and the level rebuilds the renderer's scene.
  if (backdrop !== menuBackdrop()) {
    sceneRenderer.bridgeKey = undefined;
    sceneRenderer.propGeometryKey = undefined;
    sceneRenderer.decorationKey = undefined;
  }
  stopInput();
  document.querySelector('#main-menu').hidden = !open;
  document.body?.classList.toggle('menu-open', open);
  if (open) {
    refreshLanguage();
    if (JellyI18n) showMenuHelp(false);
  } else {
    setDevMenu(false);
    hasPlayed = true;
    const active = document.activeElement;
    if (document.querySelector('#main-menu').contains?.(active)) active.blur?.();
  }
}
if (JellyI18n) {
  createPlayerHints();
  updateLobby();
  if (!menuOnly) createTouchSticks();
  updateRunSkulls();
  document.querySelector('#win-next').onclick = () => {
    const key = levelKey(),
      next = key === 'editor' ? null : JellyLevels.nextLevel(key);
    if (next) navigate('?level=' + next + '&play=1', levelTitle(next));
    else if (key === 'editor') navigate('editor.html', '', 'loadingEditor');
    else {
      setMenu(true);
      showMenuScreen('levels');
    }
  };
  document.querySelector('#win-dark-go').onclick = () => {
    const dark = JellyLevels.darkOf(levelKey());
    if (dark) navigate('?level=' + dark + '&play=1', levelTitle(dark));
  };
  document.querySelectorAll('#win .menu-items button').forEach((button) => {
    const index = () => winButtons().indexOf(button);
    button.addEventListener('pointerenter', () => selectWinItem(index(), false));
    button.addEventListener('focus', () => selectWinItem(index(), false));
  });
  document.querySelector('#play').onclick = () => {
    hostingRoom = null;
    hasPlayed ? setMenu(false) : showMenuScreen('levels');
  };
  document.querySelector('#show-levels').onclick = () => {
    hostingRoom = null;
    showMenuScreen('levels');
  };
  document.querySelector('#levels-back').onclick = menuBack;
  // Online game: create a room (then pick its first level) or join one by its code.
  document.querySelector('#show-online').onclick = () => showMenuScreen('online');
  document.querySelector('#online-back').onclick = menuBack;
  // A room for two or for four: everybody gathers in its lobby first.
  const createRoom = (lobby) => {
    // The same code for the whole tab: a link already sent stays good.
    try {
      hostingRoom = sessionStorage.getItem('jelly-dnd.net.hostRoom');
      if (!hostingRoom)
        sessionStorage.setItem('jelly-dnd.net.hostRoom', (hostingRoom = newRoomCode()));
    } catch {
      hostingRoom ??= newRoomCode();
    }
    navigate(
      '?level=' +
        lobby +
        '&play=1&room=' +
        hostingRoom +
        '&host=1' +
        (/(?:^|[?&])(relay=\w+)/.exec(location.search)?.[1].replace(/^/, '&') ?? ''),
      levelTitle(lobby),
    );
  };
  document.querySelector('#net-create').onclick = () => createRoom(JellyLevels.lobbyKey(2));
  document.querySelector('#net-create-4').onclick = () => createRoom(JellyLevels.lobbyKey(4));
  document.querySelector('#copy-invite').onclick = copyInvite;
  document.querySelector('#net-join-form').onsubmit = (e) => {
    e.preventDefault();
    joinRoom();
  };
  // The code field is a menu item too: arrows leave it, Escape goes back.
  const codeField = document.querySelector('#net-code');
  codeField.addEventListener('keydown', (e) => {
    if (e.code === 'ArrowUp' || e.code === 'ArrowDown') {
      e.preventDefault();
      selectMenuItem(menuSelected + (e.code === 'ArrowUp' ? -1 : 1));
    } else if (e.code === 'Escape') {
      e.preventDefault();
      menuBack();
    }
  });
  codeField.addEventListener('focus', () => {
    const index = menuButtons().indexOf(codeField);
    if (index >= 0) selectMenuItem(index, false);
  });
  codeField.addEventListener('input', () => {
    document.querySelector('#net-join-error').hidden = true;
  });
  document.querySelector('#net-wait-leave').onclick = () => navigate('./', '', 'loadingMenu');
  document.querySelector('#open-editor').onclick = openEditor;
  // Leaving a level for the title screen ends the current run.
  document.querySelector('#exit-to-menu').hidden = menuOnly;
  document.querySelector('#exit-to-menu').onclick = () => navigate('./', '', 'loadingMenu');
  document.querySelectorAll('[data-level]').forEach(
    (button) =>
      (button.onclick = () => {
        if (!JellyProgress || JellyProgress.canPlay(button.dataset.level))
          navigate(
            '?level=' +
              button.dataset.level +
              '&play=1' +
              (hostingRoom
                ? '&room=' +
                  hostingRoom +
                  '&host=1' +
                  // Development: keep the chosen transport (&relay=local or dev).
                  (/(?:^|[?&])(relay=\w+)/.exec(location.search)?.[1].replace(/^/, '&') ?? '')
                : ''),
            levelTitle(button.dataset.level),
          );
      }),
  );
  document.querySelector('#menu-button').onclick = () => setMenu(true);
  document.querySelector('#show-controls').onclick = () => showMenuHelp(true);
  document.querySelector('#menu-back').onclick = () => showMenuHelp(false);
  const devMenu = document.querySelector('#dev-menu'),
    devMenuToggle = document.querySelector('#dev-menu-toggle');
  if (devMenu && devMenuToggle) {
    devMenuToggle.onclick = () => {
      const open = !isDevMenuOpen();
      setDevMenu(open);
      if (open)
        document.querySelector('#dev-menu-panel .dev-menu-link')?.focus?.({ preventScroll: true });
    };
    document.addEventListener('pointerdown', (event) => {
      if (isDevMenuOpen() && !devMenu.contains(event.target)) setDevMenu(false);
    });
    document.querySelector('#dev-open-dark')?.addEventListener('click', () => {
      JellyProgress?.douseAll();
      updateLevelLocks();
    });
    document.querySelectorAll('#dev-menu-panel .dev-menu-link').forEach((link) => {
      link.addEventListener('click', () => {
        gameAudio.playUI('uiConfirm');
        setDevMenu(false);
      });
    });
  }
  document.querySelectorAll('#main-menu button').forEach((button) => {
    button.addEventListener('pointerenter', () => {
      const index = menuButtons().indexOf(button);
      if (index >= 0) selectMenuItem(index, false);
    });
    button.addEventListener('focus', () => {
      const index = menuButtons().indexOf(button);
      if (index >= 0) selectMenuItem(index, false);
    });
  });
  document.addEventListener(
    'click',
    (event) => {
      const button = event.target.closest?.('button');
      if (
        button &&
        !button.disabled &&
        button.closest('#main-menu, #win, .game-tools, .jelly-settings')
      )
        gameAudio.playUI('uiConfirm');
    },
    true,
  );
  addEventListener('languagechange', refreshLanguage);
  refreshLanguage();
  setMenu(
    !globalThis.location?.search?.includes('level=editor') &&
      !/(?:^|[?&])play=1(?:&|$)/.test(globalThis.location?.search || ''),
  );
}
