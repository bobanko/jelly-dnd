import * as menuSceneModule from '../src/game/menu-scene.js';
import * as SharedCamera from '../src/camera/shared-camera.js';
import * as LevelCamera from '../src/camera/level-camera.js';
import { CameraShake } from '../src/camera/camera-shake.js';
import Levels from '../src/world/levels.js';
import * as GameEffects from '../src/game/game-effects.js';
import * as ChunkShapes from '../src/game/chunk-shapes.js';
import * as GameAudio from '../src/game/game-audio.js';
import * as SoundCatalog from '../src/game/sound-catalog.js';
import * as Physics from '../src/world/physics.js';
import * as SoftBody from '../src/world/soft-body.js';
import * as GPU from '../src/renderer/index.js';
import sunkenSanctum from '../levels/05-sunken-sanctum.json' with { type: 'json' };
import * as Net from '../src/net/index.js';
import * as TouchSticksModule from '../src/game/touch-sticks.js';
import * as ControlSeats from '../src/game/control-seats.js';
import * as Lockstep from '../src/net/lockstep.js';
import * as StateHash from '../src/net/state-hash.js';
import * as Snapshot from '../src/net/snapshot.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { readLevelFile } from './setup.js';
import * as levelCatalog from '../levels/catalog.js';
import { create as createProgress } from '../src/game/progression.js';
async function game(options = {}) {
  const noop = () => {},
    ctx = new Proxy(
      { createRadialGradient: () => ({ addColorStop: noop }) },
      { get: (o, k) => o[k] ?? noop },
    );
  const element = () => ({
    listeners: {},
    addEventListener(type, fn) {
      this.listeners[type] = fn;
    },
    setPointerCapture: noop,
    getContext: () => ctx,
    classList: { toggle: noop },
    attributes: {},
    setAttribute(name, value) {
      this.attributes[name] = value;
    },
    querySelector: () => element(),
  });
  const elements = {},
    listeners = {};
  // Menu metadata is optional; keep this VM test independent of network access.
  const fetch = async () => ({ ok: false });
  const sandbox = {
    matchMedia: () => ({ matches: !!options.reducedMotion }),
    fetch,
    innerWidth: 1440,
    innerHeight: 900,
    devicePixelRatio: 1,
    JellySharedCamera: SharedCamera,
    JellyLevels: Levels,
    JellyEffects: GameEffects,
    JellyPhysics: Physics,
    JellySoftBody: SoftBody,
    JellyGPU: {
      ...GPU,
      Renderer: class {
        constructor() {
          this.ready = true;
        }
        async init() {}
        render() {}
      },
    },
    document: {
      addEventListener: () => {},
      querySelector: (s) => (elements[s] ??= element()),
      // The level list is built by the loader, which this sandbox skips.
      querySelectorAll: (selector) =>
        ['[data-level]', '[data-dark-level]'].includes(selector) ? [] : [element(), element()],
    },
    addEventListener: (k, f) => (listeners[k] = f),
    requestAnimationFrame: noop,
  };
  if (!options.map && options.search === undefined) options.map = structuredClone(sunkenSanctum);
  sandbox.location = { search: options.search ?? (options.map ? '?level=editor' : '') };
  if (options.map) {
    sandbox.localStorage = {
      getItem: (key) =>
        key === 'jelly-dnd.editor.v1' || key === 'jelly-dnd.play.v1'
          ? JSON.stringify(options.map)
          : (options.storage?.getItem(key) ?? null),
      setItem: (key, value) => options.storage?.setItem(key, value),
    };
  }
  const context = vm.createContext(sandbox);
  const dependencies = {
    './world/levels.js': { default: Levels },
    './world/physics.js': Physics,
    './world/soft-body.js': SoftBody,
    './game/game-effects.js': GameEffects,
    './game/chunk-shapes.js': ChunkShapes,
    './game/game-audio.js': { ...GameAudio, GameAudio: options.audioClass || GameAudio.GameAudio },
    './game/sound-catalog.js': SoundCatalog,
    './renderer/index.js': sandbox.JellyGPU,
    './camera/shared-camera.js': SharedCamera,
    './camera/level-camera.js': LevelCamera,
    './camera/camera-shake.js': { CameraShake },
    './game/menu-scene.js': menuSceneModule,
    // Beholder glyphs are DOM nodes; the sandbox document only stubs lookups.
    './game/beholder-glyphs.js': {
      syncBeholderGlyphs: (layer, particles, project, nodes = new Map()) => nodes,
    },
    './game/touch-sticks.js': TouchSticksModule,
    './game/control-seats.js': ControlSeats,
    './i18n/i18n.js': { i18n: null },
    './runtime-context.js': { menuOnly: !!options.menuOnly, progress: options.progress ?? null },
    './net/index.js': Net,
    './net/lockstep.js': Lockstep,
    './net/state-hash.js': StateHash,
    './net/snapshot.js': Snapshot,
  };
  const source =
    fs.readFileSync('src/game.js', 'utf8') +
    '\nexport function evaluateTest(source){return eval(source);}';
  const entry = new vm.SourceTextModule(source, { context }),
    // Every linked module stays reachable from here: Node crashes (SIGSEGV in its synthetic
    // module evaluation) when a SyntheticModule's wrapper is collected before the entry
    // evaluates it, and nothing else holds the ones returned from link().
    linked = [];
  await entry.link((specifier) => {
    const api = dependencies[specifier];
    if (!api) throw Error('Unexpected game dependency: ' + specifier);
    const module = new vm.SyntheticModule(
      Object.keys(api),
      function () {
        for (const [key, value] of Object.entries(api)) this.setExport(key, value);
      },
      { context },
    );
    linked.push(module);
    return module;
  });
  await entry.evaluate();
  if (!options.intro)
    entry.namespace.evaluateTest(
      'cameraIntro=null;level.assembly=null;angle=targetAngle=LevelCamera.angle(definition);updateGameCamera(0,true)',
    );
  const codeFor = (key) =>
    ({
      arrowup: 'ArrowUp',
      arrowdown: 'ArrowDown',
      arrowleft: 'ArrowLeft',
      arrowright: 'ArrowRight',
    })[key] || (/^\d$/.test(key) ? 'Digit' + key : 'Key' + key.toUpperCase());
  return {
    pointer: (type, options = {}) =>
      elements['#scene'].listeners[type]({
        pointerId: 1,
        button: 2,
        buttons: 2,
        clientX: 100,
        clientY: 100,
        preventDefault: noop,
        ...options,
      }),
    run: (s) => entry.namespace.evaluateTest(s),
    key: (key, code = codeFor(key), options = {}) =>
      listeners.keydown({ key, code, preventDefault: noop, ...options }),
    up: (key, code = codeFor(key)) => listeners.keyup({ key, code, preventDefault: noop }),
    blur: () => listeners.blur(),
    modules: linked,
  };
}

function partyMap(slots) {
  const map = Levels.blank();
  map.size = 8;
  for (let x = 0; x < 8; x++) for (let z = 0; z < 8; z++) map.tiles.push({ x, z, height: 0 });
  slots.forEach((slot, i) => {
    map.spawns[slot] = { x: 1 + i * 2, z: 4 };
    map.goals[slot] = { x: 1 + i * 2, z: 1 };
  });
  return map;
}

function portalPropMap() {
  const map = partyMap([0]);
  map.crates.push({ x: 2, z: 2, large: true, barrel: 'z' });
  map.portals.push({ x: 2, z: 2, color: 'violet' }, { x: 6, z: 2, color: 'violet' });
  return map;
}

test('a prop travels as a portal wisp and materialises at the exit like a spawned prop', async () => {
  const g = await game({ map: portalPropMap() });
  g.run('simulate(.05)');
  assert.ok(g.run('Math.abs(crates[0].x-6)<.05'));
  assert.ok(g.run('crates[0].appearTime<0'), 'hidden while the portal wisp travels');
  assert.equal(g.run("effects.particles.filter(p=>p.kind==='wisp').length"), 26);
  assert.equal(g.run('effects.rings.length'), 2);
  g.run('updateSpawnMarks(JellyEffects.PORTAL_TRAVEL_TIME+.01)');
  assert.ok(g.run('crates[0].appearTime>=0'));
  assert.equal(g.run('crates[0].portalAppearPending'), false);
  assert.ok(
    g.run(
      "effects.particles.some(p=>p.kind==='magic'&&p.size===.66&&String(p.color)==='1,0.97,0.9')",
    ),
    'the exit starts the white prop materialisation flash',
  );
  g.run('crates[0].appearTime=-.2;crates[0].portalAppearPending=true;reset()');
  assert.equal(g.run('crates[0].appearTime'), 2);
  assert.equal(g.run('crates[0].portalAppearPending'), false);
});

test('snuffed torches stay dark until a jelly dies, then all relight', async () => {
  const g = await game({ map: partyMap([0, 1]) });
  g.run(`
    world.torches=[
      {x:2,y:1,z:2,face:'south'},
      {x:5,y:1,z:2,face:'south'},
    ];
    torchStates=[];
    globalThis.gongCount=0;
    gong=()=>gongCount++;
    globalThis.said=[];
    necromancerSays=(key)=>said.push(key);
    globalThis.wind=[];
    gameAudio.setWindLevel=(level)=>wind.push(level);
    for(const torch of world.torches){
      const flame=JellyLevels.torchFrame(torch).light;
      Object.assign(players[0],{x:flame[0],y:flame[1]-.42,z:flame[2],state:'alive'});
      updateTorches(.05);
    }
    Object.assign(players[0],{x:1,y:0,z:4});
    updateTorches(1.9);
  `);
  assert.equal(
    g.run('JSON.stringify(torchStates.map(({out,lit})=>[out,lit]))'),
    '[[true,0],[true,0]]',
  );
  assert.equal(g.run('gongCount'), 0, 'the last extinguished torch starts a quiet delay');
  g.run('updateTorches(.11)');
  assert.equal(g.run('gongCount'), 1, 'the gong sounds two seconds after every torch goes dark');
  assert.equal(g.run('JSON.stringify(wind)'), '[0.3]', 'the wind hushes once every torch is out');
  assert.equal(g.run('said[0]'), 'necroDark1', 'the necromancer wonders with the gong');
  g.run(`
    effects.clear();
    const step=world.step.bind(world);
    let died=false;
    world.step=()=>{
      if(died)return [];
      died=true;
      players[0].state='dead';
      return [{type:'death',player:0}];
    };
    simulate(.05);
    world.step=step;
    updateTorches(.05);
  `);
  assert.equal(g.run('runDeaths[0]'), 1, 'the relight is triggered by a real death event');
  assert.equal(g.run('said.at(-1)'), 'necroThere', 'he sees them again, instead of a death quip');
  assert.equal(g.run('wind.at(-1)'), 1);
  assert.ok(g.run('torchStates.every(state=>!state.out&&state.lit>0)'));
  assert.equal(
    g.run("effects.particles.filter(p=>p.kind==='spark').length"),
    18,
    'both torches emit their relight sparks',
  );
  g.run(`
    torchStates.forEach(state=>state.out=true);
    torchGongCountdown=1;
    relightTorches();
    updateTorches(2);
  `);
  assert.equal(g.run('gongCount'), 1, 'relighting the torches cancels a pending gong');
});

test('the necromancer remarks on the first death of a run and on every third after it', async () => {
  const g = await game({ map: partyMap([0, 1]) });
  g.run(`
    globalThis.said=[];
    necromancerSays=(key)=>said.push(key);
    const step=world.step.bind(world);
    for(let n=0;n<6;n++){
      let died=false;
      world.step=()=>{if(died)return [];died=true;players[0].state='dead';return [{type:'death',player:0}];};
      simulate(.05);
      world.step=step;
      players[0].state='alive';
    }
  `);
  assert.equal(g.run('runDeaths[0]'), 6);
  const said = JSON.parse(g.run('JSON.stringify(said)'));
  assert.equal(said.length, 3, 'deaths 1, 3 and 6');
  assert.ok(said.every((key) => /^necroDeath\d$/.test(key)));
  assert.notEqual(said[1], said[2], 'the remarks vary');
});

test('solo and duo levels assign controls by active order, keeping undo/reset and victory', async () => {
  for (const slots of [[0], [1], [2], [3], [1, 3]]) {
    const g = await game({ map: partyMap(slots) });
    assert.equal(g.run('players.length'), slots.length);
    const slot = slots[slots.length - 1],
      key = slots.length === 1 ? 'KeyW' : 'ArrowUp';
    g.key('layout independent', key);
    g.run('simulate(.05)');
    g.up('', key);
    assert.ok(g.run(`players[${slots.length - 1}].z<4`));
    assert.equal(g.run('followedPlayer'), slots.length - 1);
    g.key('z');
    assert.equal(g.run(`players[${slots.length - 1}].z`), 4);
    g.key(String(slot + 1));
    assert.equal(g.run('followedPlayer'), slots.length - 1);
    g.key('r');
    assert.equal(g.run('players.length'), slots.length);
    assert.ok(g.run('players.every(p=>p.state==="alive")'));
    g.run(
      'players.forEach(p=>{const g=goals.find(g=>g.slot===p.slot);Object.assign(p,g,{rx:g.x,rz:g.z});});soft.reset();for(let n=0;n<61;n++)simulate(.05)',
    );
    assert.equal(g.run('won'), true);
  }
  const solo = await game({ map: partyMap([1]) });
  for (const key of ['Digit1', 'Digit3', 'Digit4']) solo.key('', key);
  assert.equal(solo.run('moves'), 0);
  assert.equal(solo.run('followedPlayer'), 0);
  const withUnused = partyMap([1]);
  withUnused.goals[0] = { x: 5, z: 1 };
  const extra = await game({ map: withUnused });
  extra.run(
    'Object.assign(players[0],goals.find(g=>g.slot===1));soft.reset();for(let n=0;n<61;n++)simulate(.05)',
  );
  assert.equal(extra.run('won'), true, 'unused colours do not block victory');
  const wrong = await game({ map: withUnused });
  wrong.run(
    'players[0].x=5;players[0].z=1;soft.reset();simulate(.05);effects.step(.1,world,goals,players)',
  );
  assert.equal(wrong.run('won'), false);
  assert.equal(
    wrong.run('effects.runes.length'),
    0,
    'another colour cannot activate an unused rune',
  );
});
test('every control set works for every solo colour, using physical positions in all directions', async () => {
  const sets = [
    ['KeyW', 'KeyA', 'KeyS', 'KeyD'],
    ['ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight'],
    ['KeyI', 'KeyJ', 'KeyK', 'KeyL'],
    ['KeyT', 'KeyF', 'KeyG', 'KeyH'],
  ];
  for (const slot of [0, 1, 2, 3])
    for (const keys of sets)
      for (const [direction, [axis, sign]] of [
        ['z', -1],
        ['x', -1],
        ['z', 1],
        ['x', 1],
      ].entries()) {
        const g = await game({ map: partyMap([slot]) }),
          before = g.run(`players[0].${axis}`),
          code = keys[direction];
        g.key('любая раскладка', code);
        g.run('simulate(.05)');
        g.up('changed layout', code);
        assert.ok((g.run(`players[0].${axis}`) - before) * sign > 0, `${slot}: ${code}`);
        assert.equal(g.run('heldKeys.size'), 0);
        assert.equal(g.run('followedPlayer'), 0);
      }
});
test('two players split all four sets as WASD/TFGH and arrows/IJKL, irrespective of colours', async () => {
  for (const slots of [
    [0, 1],
    [0, 2],
    [0, 3],
    [1, 2],
    [1, 3],
    [2, 3],
  ])
    for (const [key, owner] of [
      ['KeyW', 0],
      ['KeyT', 0],
      ['ArrowUp', 1],
      ['KeyI', 1],
    ]) {
      const g = await game({ map: partyMap(slots) });
      g.key('layout independent', key);
      g.run('simulate(.05)');
      assert.equal(g.run('followedPlayer'), owner);
      assert.ok(g.run(`players[${owner}].z<4`));
      assert.equal(g.run(`inputs()[${1 - owner}].z`), 0);
      assert.ok(Math.abs(g.run(`players[${1 - owner}].z`) - 4) < 0.001);
    }
  const g = await game({ map: partyMap([1, 3]) });
  g.key('', 'KeyW');
  g.key('', 'KeyT');
  g.key('', 'ArrowUp');
  g.key('', 'KeyI');
  assert.equal(g.run('heldKeys.size'), 4);
  g.run('simulate(.05)');
  assert.ok(g.run('players.every(p=>p.z<4)'));
  g.run('players[0].x=20;players[0].rx=20;soft.reset();simulate(.05)');
  assert.equal(g.run('players[0].state'), 'falling');
  assert.equal(g.run('heldKeys.has("KeyW")||heldKeys.has("KeyT")'), false);
  assert.equal(g.run('heldKeys.has("ArrowUp")&&heldKeys.has("KeyI")'), true);
  g.key('', 'KeyZ');
  assert.equal(g.run('heldKeys.size'), 0);
});
test('three and four players receive control sets from left to right on screen', async () => {
  for (const slots of [
    [0, 1, 2],
    [0, 1, 3],
    [0, 2, 3],
    [1, 2, 3],
    [0, 1, 2, 3],
  ]) {
    // partyMap lines the jellies up from left to right in the default view.
    const g = await game({ map: partyMap(slots) }),
      keys = slots.length === 3 ? ['KeyW', 'KeyT', 'ArrowUp'] : ['KeyW', 'KeyT', 'KeyI', 'ArrowUp'];
    keys.forEach((key, i) => {
      g.key('', key);
      assert.equal(g.run('followedPlayer'), i);
      g.up('', key);
    });
    if (slots.length === 3) {
      g.key('', 'KeyI');
      assert.equal(g.run('heldKeys.size'), 0);
    }
  }
});
test('purple jelly second from the left uses physical TFGH, participates in victory, and respawns normally', async () => {
  for (const [code, axis, sign] of [
    ['KeyT', 'z', -1],
    ['KeyF', 'x', -1],
    ['KeyG', 'z', 1],
    ['KeyH', 'x', 1],
  ]) {
    // Purple stands second from the left: TFGH.
    const g = await game({ map: partyMap([0, 3, 1, 2]) }),
      before = g.run('players[3].' + axis);
    g.key('русская раскладка', code);
    g.run('simulate(.05)');
    g.up('', code);
    assert.ok((g.run('players[3].' + axis) - before) * sign > 0);
    assert.equal(g.run('followedPlayer'), 3);
    g.key('4');
    assert.equal(g.run('followedPlayer'), 3);
  }
  const g = await game({ map: partyMap([0, 1, 2, 3]) });
  g.run('players.slice(0,3).forEach((p,i)=>Object.assign(p,goals[i]));soft.reset();simulate(.05)');
  assert.equal(g.run('won'), false);
  g.run('Object.assign(players[3],goals[3]);soft.reset();for(let n=0;n<61;n++)simulate(.05)');
  assert.equal(g.run('won'), true);
  g.run('reset();players[3].state="dead";players[3].respawnTimer=.01;simulate(.05)');
  assert.equal(g.run('players[3].state'), 'alive');
  assert.equal(g.run('players.length'), 4);
});
test('physical WASD works on Russian layout and releases after a layout change', async () => {
  for (const [key, code, axis, sign] of [
    ['ц', 'KeyW', 'z', -1],
    ['ф', 'KeyA', 'x', -1],
    ['ы', 'KeyS', 'z', 1],
    ['в', 'KeyD', 'x', 1],
  ]) {
    const g = await game(),
      before = g.run('players[0].' + axis);
    g.key(key, code);
    g.run('simulate(.05)');
    assert.ok((g.run('players[0].' + axis) - before) * sign > 0);
    g.up(code.slice(3).toLowerCase(), code);
    assert.equal(g.run('heldKeys.size'), 0);
  }
});
test('shortcuts follow physical positions and movement ignores repeat and modifier shortcuts', async () => {
  const g = await game(),
    initialAngle = g.run('targetAngle');
  g.key('Ц', 'KeyW');
  g.key('Ц', 'KeyW', { repeat: true });
  assert.equal(g.run('moves'), 1);
  g.run('simulate(.05)');
  g.key('я', 'KeyZ');
  assert.equal(g.run('players[0].z'), 8);
  g.key('й', 'KeyQ');
  assert.equal(g.run('targetAngle'), initialAngle - Math.PI / 4);
  g.key('у', 'KeyE');
  assert.equal(g.run('targetAngle'), initialAngle);
  g.key('@', 'Digit2');
  assert.equal(g.run('followedPlayer'), 0);
  g.key('к', 'KeyR');
  assert.equal(g.run('followedPlayer'), 0);
  for (const modifier of ['ctrlKey', 'metaKey', 'altKey']) g.key('ц', 'KeyW', { [modifier]: true });
  assert.equal(g.run('heldKeys.size'), 0);
  // A printed Latin W on another physical key must not activate WASD.
  g.key('w', 'KeyP');
  assert.equal(g.run('heldKeys.size'), 0);
});

test('tilde toggles the complete developer settings panel without a collapsed state', async () => {
  const g = await game();
  g.run('document.querySelector(".jelly-settings").hidden=true');
  g.key('`', 'Backquote');
  assert.equal(g.run('document.querySelector(".jelly-settings").hidden'), false);
  assert.equal(g.run('"open" in document.querySelector(".jelly-settings")'), false);
  g.key('`', 'Backquote');
  assert.equal(g.run('document.querySelector(".jelly-settings").hidden'), true);
});

test('red jelly uses physical IJKL positions on either keyboard layout with shared camera', async () => {
  for (const [key, code, axis, sign] of [
    ['ш', 'KeyI', 'z', -1],
    ['о', 'KeyJ', 'x', -1],
    ['л', 'KeyK', 'z', 1],
    ['д', 'KeyL', 'x', 1],
  ]) {
    const g = await game(),
      before = g.run('players[2].' + axis);
    g.key(key, code);
    g.run('simulate(.05)');
    g.up(key, code);
    assert.ok((g.run('players[2].' + axis) - before) * sign > 0);
    assert.equal(g.run('followedPlayer'), 2);
    assert.equal(g.run('heldKeys.size'), 0);
    g.key('3');
    assert.equal(g.run('followedPlayer'), 2);
  }
});
test('camera frames the group independently of the active input and resets to the group', async () => {
  const g = await game();
  g.run('updateGameCamera(0,true)');
  const before = g.run('({x:camera.x,z:camera.z,scale})');
  g.run('focusPlayer(1);updateGameCamera(0,true)');
  assert.deepEqual(g.run('({x:camera.x,z:camera.z,scale})'), before);
  g.run('players[1].x+=2;players[1].rx=players[1].x;updateGameCamera(0,true)');
  assert.ok(g.run('camera.x') > before.x);
  g.key('r');
  assert.deepEqual(g.run('({x:camera.x,z:camera.z,scale})'), before);
});

test('continuous keyboard motion, release friction, undo and camera-relative input', async () => {
  const g = await game();
  g.key('w');
  g.run('simulate(.05)');
  assert.ok(g.run('players[0].z<8&&players[0].z>7.9'));
  assert.equal(g.run('players[0].rz===players[0].z'), true);
  g.key('z');
  assert.equal(g.run('players[0].z'), 8);
  assert.equal(g.run('heldKeys.size'), 0);
  // Input follows the view actually on screen: turn the camera itself, not only its target.
  g.run('angle=targetAngle=Math.PI/2');
  g.key('d');
  g.run('simulate(.05)');
  assert.ok(g.run('players[0].z<8'));
  assert.ok(Math.abs(g.run('players[0].x') - 2) < 0.025);
  g.up('d');
  g.run('for(let n=0;n<40;n++)simulate(.05)');
  assert.ok(Math.abs(g.run('players[0].vz')) < 0.002);
  g.key('arrowdown');
  assert.equal(g.run('followedPlayer'), 1);
  g.blur();
  assert.equal(g.run('heldKeys.size'), 0);
});
test('continuous route activates both plates and finishes the puzzle', async () => {
  const g = await game();
  function travel(i, axis, target) {
    let routeGuard = 0;
    while (true) {
      const position = g.run('players[' + i + '].' + axis),
        velocity = g.run('players[' + i + '].v' + axis),
        error = target - position;
      if (g.run('won') || (Math.abs(error) < 0.065 && Math.abs(velocity) < 0.08)) break;
      const direction = Math.sign(error),
        key =
          axis === 'x'
            ? i
              ? direction > 0
                ? 'arrowright'
                : 'arrowleft'
              : direction > 0
                ? 'd'
                : 'a'
            : i
              ? direction > 0
                ? 'arrowdown'
                : 'arrowup'
              : direction > 0
                ? 's'
                : 'w';
      if (Math.abs(error) > 0.04) g.key(key);
      g.run('simulate(1/120)');
      g.up(key);
      if (++routeGuard > 3000)
        throw Error(
          'Route failed at ' +
            i +
            ' ' +
            axis +
            ' ' +
            target +
            ' current ' +
            position +
            ' state ' +
            g.run('players[' + i + '].state'),
        );
    }
  }
  travel(0, 'z', 5);
  assert.equal(g.run('active(0)'), true);
  travel(1, 'x', 8);
  travel(1, 'z', 2);
  assert.equal(g.run('active(1)'), true);
  // The red companion takes the same bridge and steps aside to its own rune.
  const redTravel = (axis, target) => {
    const sign = Math.sign(target - g.run('players[2].' + axis)),
      key = axis === 'x' ? (sign > 0 ? 'l' : 'j') : sign > 0 ? 'k' : 'i';
    for (let n = 0; n < 1800 && Math.abs(target - g.run('players[2].' + axis)) > 0.035; n++) {
      g.key(key);
      g.run('simulate(1/120)');
      g.up(key);
    }
    assert.ok(Math.abs(target - g.run('players[2].' + axis)) < 0.05);
  };
  redTravel('x', 8);
  redTravel('z', 3);
  redTravel('x', 9);
  redTravel('z', 2);
  travel(0, 'x', 3);
  travel(0, 'z', 2);
  // Blue leaves the bridge button for its separate finish tile.
  travel(1, 'z', 3);
  g.run('for(let n=0;n<61;n++)simulate(.05)');
  assert.equal(g.run('won'), true);
  g.key('z');
  assert.equal(g.run('won'), false);
});

// Drives two jellies along a route with held keys, as players would: green (WASD) is
// players[0], red (arrows) players[1]. Torches answer to the frame loop, so it runs them too.
function router(g) {
  const keys = [
    { x: ['a', 'd'], z: ['w', 's'] },
    { x: ['arrowleft', 'arrowright'], z: ['arrowup', 'arrowdown'] },
  ];
  const step = () => g.run('simulate(1/120); updateTorches(1/120)');
  return {
    travel(i, axis, target) {
      for (let n = 0; ; n++) {
        const position = g.run(`players[${i}].${axis}`),
          error = target - position;
        if (Math.abs(error) < 0.06 && Math.abs(g.run(`players[${i}].v${axis}`)) < 0.08) return;
        assert.ok(n < 3000, `jelly ${i} could not reach ${axis}=${target} (at ${position})`);
        assert.equal(g.run(`players[${i}].state`), 'alive', `jelly ${i} on its way to ${target}`);
        const key = keys[i][axis][error > 0 ? 1 : 0];
        if (Math.abs(error) > 0.04) g.key(key);
        step();
        g.up(key);
      }
    },
    wait(condition) {
      for (let n = 0; n < 2000 && !g.run(condition); n++) step();
      assert.ok(g.run(condition), condition);
    },
    // Whether each torch is out, as "[true,false,…]".
    out: () => g.run('JSON.stringify(torchStates.map((torch) => torch.out))'),
    finish() {
      g.run('for (let n = 0; n < 40 && !won; n++) simulate(.05)');
      assert.equal(g.run('won'), true);
    },
  };
}
function darkProgress() {
  const values = new Map(),
    progress = createProgress({
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
    });
  progress.configure(levelCatalog.standard, Levels.extraFiles, Levels.darkPairs());
  return progress;
}
const spikesSink = (i) => `world.spikeState(world.spikes[${i}]).stage === 'retracting'`;

test('finishing Candle Crypt with all three torches out opens its Dark World twin', async () => {
  const progress = darkProgress();
  assert.equal(progress.canPlay('claude-candle-crypt-dark'), false);
  const g = await game({ search: '?level=claude-candle-crypt&play=1', progress }),
    { travel, wait, out, finish } = router(g);
  assert.equal(g.run('darkRun()'), false, 'an ordinary level keeps bone skulls');
  // Green brushes the wall torch on its way round the crate, then pushes it on to the plate.
  travel(0, 'z', 1);
  travel(0, 'x', 1);
  assert.equal(out(), '[true,false,false]');
  travel(0, 'x', 2);
  travel(0, 'z', 3.3);
  assert.equal(g.run('world.held.has(0)'), true, 'the crate holds the bridge plate');
  travel(0, 'z', 2);
  // Red slips past the timed spikes to the alcove torch and back.
  travel(1, 'z', 5);
  travel(1, 'x', 2);
  wait(spikesSink(0));
  travel(1, 'z', 7);
  wait(spikesSink(0));
  travel(1, 'z', 5);
  assert.equal(out(), '[true,false,true]');
  // Over the bridge; green takes the narrow ledge to the last torch.
  travel(1, 'x', 3);
  travel(1, 'z', 3);
  travel(1, 'x', 7);
  travel(1, 'z', 4);
  travel(0, 'x', 3);
  travel(0, 'z', 3);
  travel(0, 'x', 8);
  travel(0, 'z', 7);
  assert.equal(out(), '[true,true,true]');
  travel(0, 'z', 2);
  travel(0, 'x', 7);
  finish();
  assert.equal(progress.doused('claude-candle-crypt'), true);
  assert.equal(progress.canPlay('claude-candle-crypt-dark'), true);
});

test('Candle Crypt in the Dark is won by the watcher gaze and the far plate', async () => {
  const progress = darkProgress();
  progress.douseAll();
  const g = await game({ search: '?level=claude-candle-crypt-dark&play=1', progress }),
    { travel, wait, out, finish } = router(g);
  assert.equal(g.run('levelKey()'), 'claude-candle-crypt-dark');
  assert.equal(g.run('definition.theme'), 'dark');
  assert.equal(g.run('darkRun()'), true, 'a Dark World level is played for dark skulls');
  // Red stands in the watcher's gaze: the bridge rises while it is seen.
  travel(1, 'z', 5);
  travel(0, 'z', 1);
  travel(0, 'x', 1);
  travel(0, 'x', 3);
  travel(0, 'z', 3);
  travel(0, 'x', 6);
  travel(0, 'z', 1);
  // Green holds the far plate; red is free to fetch the alcove torch past two spike rows.
  travel(1, 'x', 2);
  wait(spikesSink(0));
  travel(1, 'z', 8);
  wait(spikesSink(0));
  travel(1, 'z', 5);
  travel(1, 'x', 3);
  travel(1, 'z', 3);
  travel(1, 'x', 7);
  travel(1, 'z', 4);
  // Green leaves the plate for the ledge, timing the spikes there both ways.
  travel(0, 'x', 8);
  travel(0, 'z', 5);
  wait(spikesSink(2));
  travel(0, 'z', 7);
  wait(spikesSink(2));
  travel(0, 'z', 5);
  assert.equal(out(), '[true,true,true]');
  travel(0, 'z', 2);
  travel(0, 'x', 7);
  finish();
  assert.equal(progress.completed('claude-candle-crypt-dark'), true);
});

test('victory requires one continuous second for solo, duo, three and four active colours', async () => {
  for (const slots of [[3], [1, 3], [0, 2, 3], [0, 1, 2, 3]]) {
    const g = await game({ map: partyMap(slots) });
    g.run(
      'players.forEach(p=>Object.assign(p,goals.find(g=>g.slot===p.slot),{vx:0,vz:0}));soft.reset();for(let n=0;n<119;n++)simulate(JellyPhysics.STEP)',
    );
    assert.equal(g.run('won'), false);
    assert.ok(g.run('finishHold>.98&&finishHold<1'));
    assert.match(
      g.run('document.querySelector("#status").textContent'),
      /The runes are filling with light/,
    );
    assert.ok(g.run('level.finishProgress>.99&&level.finishProgress<1'));
    g.run('simulate(JellyPhysics.STEP)');
    assert.equal(g.run('won'), true);
    assert.equal(g.run('finishHold'), 1);
    assert.equal(g.run('level.finishProgress'), 1);
    assert.equal(g.run('document.querySelector("#win").hidden'), false);
  }
});
test('leaving any finish before the deadline cancels the timer and re-entry requires a full second', async () => {
  const g = await game({ map: partyMap([1, 3]) });
  g.run(
    'players.forEach(p=>Object.assign(p,goals.find(g=>g.slot===p.slot),{vx:0,vz:0}));soft.reset();for(let n=0;n<60;n++)simulate(JellyPhysics.STEP)',
  );
  assert.ok(g.run('finishHold>.49'));
  assert.equal(g.run('won'), false);
  g.run('players[1].x+=.8;soft.reset();simulate(JellyPhysics.STEP)');
  assert.equal(g.run('finishHold'), 0);
  assert.equal(g.run('level.finishProgress'), 0);
  assert.equal(g.run('won'), false);
  g.run(
    'Object.assign(players[1],goals.find(g=>g.slot===players[1].slot),{vx:0,vz:0});soft.reset();for(let n=0;n<119;n++)simulate(JellyPhysics.STEP)',
  );
  assert.equal(g.run('won'), false);
  g.run('simulate(JellyPhysics.STEP)');
  assert.equal(g.run('won'), true);
});
test('death, reset and undo clear pending victory; wrong or unoccupied finishes never start it', async () => {
  const g = await game({ map: partyMap([0, 2]) });
  g.run(
    'players.forEach(p=>Object.assign(p,goals.find(g=>g.slot===p.slot),{vx:0,vz:0}));soft.reset();for(let n=0;n<60;n++)simulate(JellyPhysics.STEP)',
  );
  assert.ok(g.run('finishHold>.49'));
  g.run('players[1].state="dead";players[1].respawnTimer=10;simulate(JellyPhysics.STEP)');
  assert.equal(g.run('finishHold'), 0);
  assert.equal(g.run('won'), false);
  g.key('r');
  assert.equal(g.run('finishHold'), 0);
  assert.equal(g.run('level.finishProgress'), 0);
  g.run(
    'players.forEach(p=>Object.assign(p,goals.find(g=>g.slot===p.slot),{vx:0,vz:0}));soft.reset();history.push(snapshot());moves++;for(let n=0;n<60;n++)simulate(JellyPhysics.STEP)',
  );
  assert.ok(g.run('finishHold>.49'));
  g.key('z');
  assert.equal(g.run('finishHold'), 0);
  assert.equal(g.run('level.finishProgress'), 0);
  assert.equal(g.run('won'), false);
  g.key('r');
  g.run(
    'players.forEach((p,i)=>{const g=goals.find(g=>g.slot===[2,0][i]);p.x=g.x;p.z=g.z;});soft.reset();for(let n=0;n<720;n++)simulate(JellyPhysics.STEP)',
  );
  assert.equal(g.run('finishHold'), 0);
  assert.equal(g.run('won'), false);
});

test('each finish has a floor tile separate from bridge buttons and portals', async () => {
  const g = await game();
  assert.equal(g.run('goals.length'), 3);
  assert.equal(
    g.run(
      'goals.every(g=>world.heightAt(g.x,g.z)!==null&&!plates.some(p=>p.x===g.x&&p.z===g.z)&&!world.portals.some(p=>p.x===g.x&&p.z===g.z))',
    ),
    true,
  );
  assert.equal(g.run('new Set(goals.map(g=>`${g.x},${g.z}`)).size'), 3);
});
test('fall clears only the affected controls; respawn resets height and undo restores life', async () => {
  const g = await game();
  // Start just before the internal pit at (4,8).
  g.run('players[0].x=3.4');
  g.key('d');
  g.key('arrowup');
  g.run('for(let n=0;n<10;n++)simulate(.05)');
  assert.equal(g.run('players[0].state'), 'falling');
  assert.equal(g.run('heldKeys.has("KeyD")'), false);
  assert.equal(g.run('heldKeys.has("ArrowUp")'), true);
  const z = g.run('players[1].z');
  g.run('simulate(.05)');
  assert.ok(g.run('players[1].z') < z);
  g.up('arrowup');
  g.run('for(let n=0;n<35&&players[0].state!=="dead";n++)simulate(.05)');
  assert.equal(g.run('players[0].state'), 'dead');
  // The companion may also hit its spike trap; count the droplets below the level.
  assert.equal(g.run('effects.particles.filter(p=>p.position[1]<-3).length'), 10);
  assert.ok(g.run('effects.chunks.filter(c=>c.position[1]<-3).length') >= 7);
  g.run('for(let n=0;n<35;n++)simulate(.05)');
  assert.equal(g.run('players[0].state'), 'alive');
  assert.equal(g.run('players[0].deaths'), 1);
  assert.ok(Math.abs(g.run('players[0].x') - 2) < 0.025);
  assert.ok(Math.abs(g.run('players[0].y')) < 0.05);
  g.key('z');
  assert.equal(g.run('players[0].x'), 3.4);
  assert.equal(g.run('players[0].state'), 'alive');
  assert.equal(g.run('players[0].deaths'), 0);
  g.run('players[0].state="falling";players[0].y=-2');
  g.key('r');
  assert.equal(g.run('players[0].state'), 'alive');
  assert.equal(g.run('players[0].y'), 0);
});
function dieFromFall(g, body = 'players[0]') {
  g.run(`
    Object.assign(${body}, { state: 'falling', y: JellyPhysics.DEATH_HEIGHT - 0.1 });
    soft.reset();
    stepWorld(inputs());
  `);
}

test('jelly deaths shake the rendered camera and world overlays until the effect decays', async () => {
  const g = await game({ map: partyMap([0]) });
  const facing = g.run('JSON.stringify(controlTurn())');
  g.run('rememberMove(); players[0].x=20; soft.reset(); stepWorld(inputs())');
  assert.equal(g.run('players[0].state'), 'falling');
  assert.equal(g.run('gameplayCamera() === camera'), true);

  dieFromFall(g);
  assert.equal(g.run('players[0].state'), 'dead');
  assert.equal(g.run('runDeaths[0]'), 1);
  assert.equal(g.run('JSON.stringify(cameraShake.offset())'), '[8,0]');
  assert.equal(g.run('JSON.stringify(controlTurn())'), facing);

  // Physics ticks alone do not consume the shake.
  g.run('for (let i = 0; i < 40; i++) stepWorld(inputs())');
  assert.equal(g.run('JSON.stringify(cameraShake.offset())'), '[8,0]');
  g.run(`
    sceneRenderer.render = (_level, _players, view) => (globalThis.renderedCamera = view);
    frame(1000);
  `);
  assert.equal(g.run('JSON.stringify(renderedCamera.screenOffset)'), '[8,0]');
  assert.equal(g.run('camera.screenOffset'), undefined);
  assert.ok(
    g.run(`(() => {
      const point = [camera.x, camera.targetY, camera.z];
      const base = JellyGPU.projectPoint(
        JellyGPU.cameraFrame(camera, angle, W, H, scale), ...point, W, H
      );
      return Math.abs(project(...point).x - base.x - 8) < 0.001;
    })()`),
  );

  g.run('hasPlayed=true; menuOpen=true; frame(1050)');
  assert.equal(g.run('renderedCamera === camera'), true);
  assert.ok(g.run('Math.hypot(...cameraShake.offset()) > 0'));
  g.run('menuOpen=false; undo()');
  assert.equal(g.run('gameplayCamera() === camera'), true);

  dieFromFall(g);
  g.run('frame(1510)');
  assert.equal(g.run('renderedCamera === camera'), true);
  g.run('reset()');
  dieFromFall(g);
  assert.ok(g.run('Math.hypot(...cameraShake.offset()) > 0'));
  g.run('reset()');
  assert.equal(g.run('gameplayCamera() === camera'), true);
});

test('crate deaths, network catch-up and reduced motion leave the camera steady', async () => {
  const map = partyMap([0]);
  map.crates.push({ x: 5, z: 4 });
  const g = await game({ map });
  dieFromFall(g, 'crates[0]');
  assert.equal(g.run('crates[0].state'), 'dead');
  assert.equal(g.run('gameplayCamera() === camera'), true);

  g.run('netReplaying=true');
  dieFromFall(g);
  assert.equal(g.run('players[0].state'), 'dead');
  assert.equal(g.run('gameplayCamera() === camera'), true);

  const reduced = await game({ map, reducedMotion: true });
  dieFromFall(reduced);
  assert.equal(reduced.run('players[0].state'), 'dead');
  assert.equal(reduced.run('gameplayCamera() === camera'), true);
});

test('undo restores a raised lift and the full passenger lattice', async () => {
  const g = await game();
  g.run('players[0].x=4.1;players[0].z=7;players[0].rx=4.1;players[0].rz=7;soft.reset()');
  g.key('d');
  g.run('for(let n=0;n<120&&players[0].x<4.95;n++)simulate(1/120)');
  g.up('d');
  g.run('for(let n=0;n<50;n++)simulate(.05)');
  assert.equal(g.run('world.lifts[0].height'), 1);
  assert.ok(g.run('players[0].y') > 0.85);
  g.key('z');
  assert.equal(g.run('world.lifts[0].height'), 0);
  assert.equal(g.run('players[0].x'), 4.1);
  assert.equal(g.run('players[0].y'), 0);
  assert.ok(g.run('Math.abs(soft.get(players[0]).center[1]-.42)<.001'));
});
test('spike death clears held input and undo restores a living character', async () => {
  const g = await game();
  g.run('players[0].x=2.2;players[0].z=9;soft.reset()');
  g.key('d');
  g.run('for(let n=0;n<20&&players[0].state!=="dead";n++)simulate(.05)');
  assert.equal(g.run('players[0].state'), 'dead');
  assert.equal(g.run('heldKeys.size'), 0);
  assert.equal(g.run('players[0].deathReason'), 'spikes');
  assert.ok(g.run('effects.particles.length') > 0);
  g.run('for(let n=0;n<30;n++)simulate(.05)');
  assert.equal(g.run('players[0].state'), 'alive');
  g.key('z');
  assert.equal(g.run('players[0].x'), 2.2);
  assert.equal(g.run('players[0].deaths'), 0);
  assert.equal(g.run('effects.particles.length'), 0);
});
test('undo of the first portal trip restores position, height and portal lock', async () => {
  const g = await game();
  g.run('players[0].x=3;players[0].z=5.4;soft.reset()');
  g.key('s');
  g.run('for(let n=0;n<20&&players[0].portalLock===null;n++)simulate(.05)');
  g.up('s');
  assert.equal(g.run('players[0].portalLock'), 'violet');
  assert.ok(g.run('players[0].y') > 0.85);
  assert.equal(g.run('effects.rings.length'), 2);
  g.key('z');
  assert.equal(g.run('players[0].portalLock'), null);
  assert.equal(g.run('players[0].x'), 3);
  assert.equal(g.run('players[0].z'), 5.4);
  assert.equal(g.run('players[0].y'), 0);
  assert.equal(g.run('effects.rings.length+effects.particles.length'), 0);
  g.run(
    "effects.burst({type:'portal',color:'amber',source:[1,0,1],destination:[2,1,2]},players,soft)",
  );
  g.key('r');
  assert.equal(g.run('effects.rings.length+effects.particles.length'), 0);
});

test('first-gesture shield pickup and facing undo without duplicating inventory; reset clears equipment', async () => {
  const g = await game();
  g.run('players[1].x=8.6;players[1].rx=8.6;soft.reset()');
  g.key('arrowleft');
  g.run('for(let n=0;n<30&&!players[1].shield;n++)simulate(.05)');
  g.up('arrowleft');
  assert.equal(g.run('players[1].shield'), 'oak-shield');
  assert.equal(g.run('world.pickups[0].holder'), 1);
  assert.equal(g.run('players[1].facingX'), -1);
  g.key('z');
  assert.equal(g.run('players[1].shield'), null);
  assert.equal(g.run('world.pickups[0].holder'), null);
  assert.equal(g.run('players[1].facingX'), 0);
  assert.equal(g.run('players[1].facingZ'), 1);
  g.run('players[1].shield="oak-shield";world.pickups[0].holder=1');
  g.key('r');
  assert.equal(g.run('players[1].shield'), null);
  assert.equal(g.run('world.pickups[0].holder'), null);
  assert.equal(g.run('world.arrows.length'), 0);
});

test('arrow death clears the affected controls and undo restores equipped protection and the firing clock', async () => {
  const g = await game();
  g.run(
    'Object.assign(players[1],{x:10,z:7,rx:10,rz:7,shield:"oak-shield",facingZ:1});world.pickups[0].holder=1;world.archers[0].cooldown=.1;soft.reset()',
  );
  g.key('arrowdown');
  g.run('for(let n=0;n<40&&players[1].state!=="dead";n++)simulate(.05)');
  assert.equal(g.run('players[1].deathReason'), 'arrow');
  assert.equal(g.run('heldKeys.size'), 0);
  assert.equal(g.run('players[1].shield'), null);
  assert.ok(g.run('effects.particles.some(p=>p.kind==="jelly")'));
  g.key('z');
  assert.equal(g.run('players[1].state'), 'alive');
  assert.equal(g.run('players[1].shield'), 'oak-shield');
  assert.equal(g.run('world.pickups[0].holder'), 1);
  assert.equal(g.run('world.archers[0].cooldown'), 0.1);
  assert.equal(g.run('world.arrows.length'), 0);
});

test('undo restores shield durability, sword inventory, skeleton recovery time and an airborne throw', async () => {
  const g = await game();
  g.run(`
  Object.assign(players[1],{shield:'oak-shield',shieldHP:1});Object.assign(world.pickups[0],{holder:1,durability:1});
  Object.assign(players[2],{sword:'iron-sword',launchTimer:.8,state:'falling',y:.8,vx:2.22,vy:3,vz:0});world.pickups[1].holder=2;
  Object.assign(world.archers[0],{state:'dead',respawnTimer:2.3});soft.reset();soft.get(players[2]).velocities.forEach(v=>{v[0]=2.22;v[1]=3;});
  history.push(snapshot());moves++;players[1].shield=null;world.pickups[0].destroyed=true;players[2].sword=null;players[2].launchTimer=0;world.archers[0].state='alive';
 `);
  g.key('z');
  assert.equal(g.run('players[1].shieldHP'), 1);
  assert.equal(g.run('world.pickups[0].durability'), 1);
  assert.equal(g.run('world.pickups[0].destroyed'), false);
  assert.equal(g.run('players[2].sword'), 'iron-sword');
  assert.equal(g.run('players[2].launchTimer'), 0.8);
  assert.equal(g.run('world.archers[0].respawnTimer'), 2.3);
  assert.ok(g.run('soft.get(players[2]).velocities.every(v=>v[0]===2.22&&v[1]===3)'));
  g.run('stopInput()');
  assert.equal(
    g.run('players[2].vx'),
    2.22,
    'camera/UI input changes do not interrupt a physical throw',
  );
  g.key('r');
  assert.ok(
    g.run(
      'players.every(p=>!p.shield&&!p.sword&&!p.launchTimer)&&world.pickups.every(p=>!p.destroyed)&&world.archers[0].state==="alive"',
    ),
  );
});

test('edited level preserves raised spawns and arbitrary crate start heights on reset', async () => {
  const map = Levels.read(sunkenSanctum);
  map.spawns[0] = { x: 5, z: 9 };
  map.crates = [{ x: 6, z: 7 }];
  map.name = 'Custom chamber';
  const g = await game({ map });
  assert.equal(g.run('definition.name'), 'Custom chamber');
  assert.equal(g.run('players[0].y'), 1);
  assert.equal(g.run('crates[0].y'), 0);
  const initialCamera = g.run('({...camera})');
  assert.ok(g.run('players.every(p=>project(p.x,p.y+.42,p.z).visible)'));
  g.run('players[0].y=3;crates[0].y=4');
  g.key('r');
  assert.equal(g.run('players[0].y'), 1);
  assert.equal(g.run('crates[0].y'), 0);
  assert.deepEqual(
    g.run('({...camera})'),
    initialCamera,
    'reset restores framing for the authored spawn heights',
  );
  assert.equal(g.run('mapError'), null);
});

test('blocked spawn marks emerge from the centre of each phantom body', async () => {
  const map = partyMap([0]);
  map.crates.push({ x: 2, z: 2, large: true, barrel: 'z' });
  const g = await game({ map });
  assert.equal(
    g.run('JSON.stringify([spawnCenter(players[0]),spawnCenter(crates[0])])'),
    JSON.stringify([
      [1, 0.42, 4],
      [2, 0.51, 2],
    ]),
  );
});

test('run statistics pause, survive undo, and reset for a new attempt', async () => {
  const g = await game({ map: partyMap([1, 3]) });
  g.run('simulate(.05,1.25)');
  assert.equal(g.run('runSeconds'), 1.25);
  g.run('menuOpen=true;simulate(.05,10);menuOpen=false');
  assert.equal(g.run('runSeconds'), 1.25);
  g.key('', 'KeyW');
  g.run('players[0].x=30;soft.reset();for(let n=0;n<100;n++)simulate(.05)');
  assert.equal(g.run('runDeaths[0]'), 1);
  assert.equal(g.run('runDeaths[1]'), 0);
  const elapsed = g.run('runSeconds');
  g.run('undo()');
  assert.equal(g.run('runDeaths[0]'), 1);
  assert.equal(g.run('runSeconds'), elapsed);
  g.run('reset()');
  assert.equal(g.run('runSeconds'), 0);
  assert.equal(g.run('runDeaths.reduce((a,b)=>a+b,0)'), 0);
  assert.equal(g.run('formatRunTime(65.12)'), '1:05.12');
});

test('initial menu uses only its diorama instead of creating a playable level', async () => {
  const g = await game({ menuOnly: true });
  assert.equal(g.run('runtime===menuScene'), true);
  assert.equal(g.run('definition.blocks.length'), 0);
  assert.equal(g.run('definition.tiles.length'), 0);
  assert.equal(g.run('currentLevelTitle()'), '');
});

test('levels go by file name; titles show the number with leading zero and dot', async () => {
  const g = await game({ search: '?level=01-first-steps&play=1' });
  assert.equal(g.run('currentLevelTitle()'), '01. First Steps');
  assert.equal(g.run('levelTitle("01-first-steps")'), '01. First Steps');
  assert.equal(g.run('levelTitle("02-helping-hands")'), '02. Helping Hands');
  // Extra levels are curated freely, so the expected name comes from the catalog itself.
  const key = g.run('JellyLevels.extraKeys[0]'),
    firstExtra = g.run(`JellyLevels.displayName(JellyLevels.level("${key}"), JellyI18n?.language)`);
  assert.ok(firstExtra);
  assert.equal(g.run(`levelTitle("${key}")`), `E01. ${firstExtra}`);

  const gExtra = await game({ search: '?level=' + key + '&play=1' });
  assert.equal(gExtra.run('currentLevelTitle()'), `E01. ${firstExtra}`);
  assert.equal(gExtra.run('JellyLevels.nextLevel(levelKey())'), g.run('JellyLevels.extraKeys[1]'));

  const gEditor = await game();
  assert.equal(gEditor.run('currentLevelTitle()'), 'The Sunken Sanctum');
});

test('right drag orbits without counting a move and releases on cancellation or blur', async () => {
  const g = await game();
  const moves = g.run('moves'),
    initialAngle = g.run('targetAngle');
  g.pointer('pointerdown');
  g.pointer('pointermove', { clientX: 200, clientY: 140 });
  assert.ok(Math.abs(g.run('targetAngle') - initialAngle + 0.8) < 1e-9);
  assert.equal(g.run('targetPitch'), 65);
  assert.equal(g.run('moves'), moves);
  g.pointer('pointermove', { clientY: 1000 });
  assert.equal(g.run('targetPitch'), 85);
  g.pointer('pointermove', { clientY: -1000 });
  assert.equal(g.run('targetPitch'), 20);
  g.pointer('pointercancel');
  const angle = g.run('targetAngle');
  g.pointer('pointermove', { clientX: 400 });
  assert.equal(g.run('targetAngle'), angle);
  g.pointer('pointerdown');
  g.blur();
  assert.equal(g.run('orbitGesture'), null);
});

test('single movement keys stay on grid axes at 45 degree and free orbit angles', async () => {
  const g = await game();
  for (const angle of [
    0,
    Math.PI / 4,
    -Math.PI / 4,
    Math.PI / 2,
    (3 * Math.PI) / 4,
    Math.PI,
    (5 * Math.PI) / 4,
    (3 * Math.PI) / 2,
    (7 * Math.PI) / 4,
    0.37,
    -0.83,
    8.2,
  ]) {
    g.run(`angle=targetAngle=${angle}`);
    for (const key of ['w', 'a', 's', 'd']) {
      g.key(key);
      const input = g.run('inputs()[0]');
      assert.equal(
        Math.abs(input.x) + Math.abs(input.z),
        1,
        `${key} at ${angle} stays on one grid axis`,
      );
      assert.ok(input.x === 0 || input.z === 0);
      g.up(key);
    }
  }
  // Every key moves the way it points on screen, whatever the view: W up, A left, S down,
  // D right (screen y grows downwards), within 45° plus a little hysteresis and the squash of
  // a tilted camera.
  for (const angle of [Math.PI / 2, -Math.PI / 4, 0.5, 2.6, -2]) {
    g.run(`angle=targetAngle=${angle}`);
    for (const [key, sx, sy] of [
      ['w', 0, -1],
      ['a', -1, 0],
      ['s', 0, 1],
      ['d', 1, 0],
    ]) {
      g.key(key);
      const [x, y] = g.run(`(() => {
        const v = inputs()[0], y = camera.targetY ?? 0,
          o = project(camera.x, y, camera.z), q = project(camera.x + v.x, y, camera.z + v.z),
          l = Math.hypot(q.x - o.x, q.y - o.y);
        return [(q.x - o.x) / l, (q.y - o.y) / l];
      })()`);
      assert.ok(x * sx + y * sy > 0.55, `${key} at ${angle} moves along its screen direction`);
      g.up(key);
    }
  }
});

test('on every diagonal view W moves up-right on screen, along the grid', async () => {
  const g = await game();
  // Camera angle 0 and its quarter turns are the diagonal views. Whichever side the camera
  // turned in from, W ends up on the axis that runs up-right on screen.
  for (const angle of [0, Math.PI / 2, Math.PI, -Math.PI / 2, (5 * Math.PI) / 2, 1e-9, -1e-9])
    for (const from of [angle - 0.6, angle + 0.6]) {
      g.run(`angle=targetAngle=${from};inputs()`);
      g.run(`angle=targetAngle=${angle}`);
      g.key('w');
      const [move, x, y] = g.run(`(() => {
        const v = inputs()[0], h = camera.targetY ?? 0,
          o = project(camera.x, h, camera.z), q = project(camera.x + v.x, h, camera.z + v.z);
        return [v, q.x - o.x, q.y - o.y];
      })()`);
      assert.equal(Math.abs(move.x) + Math.abs(move.z), 1, 'one grid axis');
      assert.ok(x > 0 && y < 0, `W at ${angle} from ${from} goes up-right: ${x}, ${y}`);
      g.up('w');
    }
});

test('mouse orbit turns the controls with the view, without needing the turn keys', async () => {
  const g = await game();
  // An orbit only changes the camera angle; no Q/E. Half a turn later W still means "up".
  g.run('angle=targetAngle=-Math.PI/4');
  g.key('w');
  const before = g.run('inputs()[0]');
  g.up('w');
  g.run('angle=targetAngle=-Math.PI/4+Math.PI');
  g.key('w');
  const after = g.run('inputs()[0]');
  assert.ok(after.x === -before.x && after.z === -before.z, 'W now moves the opposite way');
});

test('camera frame correction and focal height advance with follow smoothing', async () => {
  const g = await game({ map: Levels.level('01-first-steps') });
  g.run('updateGameCamera(0,true)');
  const before = g.run('({...camera})');
  g.run('players.forEach(p=>{p.x-=1;p.rx=p.x;p.y+=1;});updateGameCamera(0)');
  const paused = g.run('({...camera})');
  assert.deepEqual(paused, before, 'zero elapsed time must not change framing or focal height');
  const wanted = g.run('JellySharedCamera.target(players,definition,camera,angle,W,H)');
  g.run('updateGameCamera(1/60)');
  const next = g.run('({...camera})');
  for (const key of ['x', 'z', 'targetY', 'focusHeight', 'frameY']) {
    assert.ok(
      Math.abs(next[key] - before[key]) <= Math.abs(wanted[key] - before[key]) * 0.051 + 1e-9,
      key + ' must ease into the new frame',
    );
  }
});

// Campaign maps store authored start views; without one a level keeps the default straight view (yaw 0).
function defaultViewLevel() {
  const map = Levels.level('01-first-steps');
  delete map.camera;
  return map;
}

test('level camera opens at 45 degrees and eases to a straight view only after loading', async () => {
  const g = await game({ map: defaultViewLevel(), intro: true });
  assert.equal(g.run('angle'), 0);
  assert.equal(g.run('cameraIntro.overview'), 1);
  g.run('loadingActive=true;updateCameraIntro(.6)');
  assert.equal(g.run('angle'), 0);
  g.run('loadingActive=false;updateCameraIntro(.3)');
  const first = g.run('angle');
  assert.ok(first < 0 && first > -Math.PI / 4);
  assert.ok(g.run('cameraIntro.overview>0&&cameraIntro.overview<1'));
  g.run('menuOpen=true;updateCameraIntro(.6)');
  assert.equal(g.run('angle'), first);
  g.run('menuOpen=false;updateCameraIntro(.3)');
  assert.ok(g.run('angle') < first);
  g.run('updateCameraIntro(.6)');
  assert.equal(g.run('cameraIntro'), null);
  assert.equal(g.run('angle+Math.PI/4'), 0);
  assert.equal(g.run('targetAngle'), g.run('angle'));
  g.run('reset()');
  assert.equal(g.run('cameraIntro'), null, 'restart does not replay the opening orbit');
});

test('manual orbit takes over from the opening camera without a jump', async () => {
  const g = await game({ map: Levels.level('01-first-steps'), intro: true });
  g.run('updateCameraIntro(.4)');
  const before = g.run('angle');
  g.key('q');
  assert.equal(g.run('cameraIntro'), null);
  assert.equal(g.run('angle'), before);
  assert.equal(g.run('targetAngle'), before - Math.PI / 4);
});

test('reduced motion starts straight without the opening orbit', async () => {
  const g = await game({ map: defaultViewLevel(), intro: true, reducedMotion: true });
  assert.equal(g.run('cameraIntro'), null);
  assert.equal(g.run('angle'), -Math.PI / 4);
  assert.equal(g.run('targetAngle'), -Math.PI / 4);
  assert.equal(g.run('level.assembly'), null);
});

test('level assembly pauses gameplay clocks and hazards until complete and pauses with the menu', async () => {
  const g = await game({ map: defaultViewLevel(), intro: true });
  const before = g.run('JSON.stringify({players,features:world.featureSnapshot()})');
  assert.equal(g.run('level.assembly.progress'), 0);
  g.run('simulate(.05);loadingActive=true;updateLevelAssembly(.5)');
  assert.equal(g.run('level.assembly.progress'), 0);
  g.run('loadingActive=false;updateLevelAssembly(.5);simulate(.05)');
  assert.equal(g.run('level.assembly.progress'), g.run('.5/LEVEL_ASSEMBLY_SECONDS'));
  assert.equal(g.run('runSeconds'), 0);
  assert.equal(g.run('JSON.stringify({players,features:world.featureSnapshot()})'), before);
  g.run('menuOpen=true;updateLevelAssembly(.5);menuOpen=false');
  assert.equal(g.run('level.assembly.progress'), g.run('.5/LEVEL_ASSEMBLY_SECONDS'));
  g.run('document.hidden=true;updateLevelAssembly(.5);document.hidden=false');
  assert.equal(g.run('level.assembly.progress'), g.run('.5/LEVEL_ASSEMBLY_SECONDS'));
  g.run('updateLevelAssembly(3)');
  assert.equal(g.run('level.assembly'), null);
  g.run('simulate(.05)');
  assert.ok(g.run('runSeconds') > 0);
});

test('initial jelly summons use each player respawn tone once', async () => {
  const g = await game({ map: defaultViewLevel(), intro: true });
  g.run(`
    globalThis.spawnTones=[];
    tone=frequency=>globalThis.spawnTones.push(frequency);
    updateLevelAssembly(LEVEL_ASSEMBLY_SECONDS)
  `);
  const expected = Array.from({ length: g.run('players.length') }, (_, index) =>
    index ? 400 : 300,
  );
  assert.equal(g.run('JSON.stringify(globalThis.spawnTones)'), JSON.stringify(expected));
  g.run('updateLevelAssembly(1)');
  assert.equal(g.run('JSON.stringify(globalThis.spawnTones)'), JSON.stringify(expected));
});

class AssemblyTestAudio extends GameAudio.GameAudio {
  setEnabled(enabled) {
    this.enabled = enabled;
  }
  playUI(name, volume, delay, options) {
    this.played ??= [];
    const source = {
      stop() {
        this.stopped = true;
      },
    };
    this.played.push({ name, source, options });
    return source;
  }
  stopSource(source) {
    source?.stop();
  }
}

test('level assembly whooshes as its stones fly, from their side, and movement stops it', async () => {
  const g = await game({
    map: defaultViewLevel(),
    intro: true,
    audioClass: AssemblyTestAudio,
    storage: { getItem: () => 'true' },
  });
  // Twelve blocks in launch order; the shader hash sends each one in from a side.
  g.run(`sceneRenderer.assemblyCells=new Map(Array.from({length:48},(_,i)=>
    [String(i),[i%8,0,Math.floor(i/8),i/47]]))`);
  g.run('updateLevelAssembly(.4)');
  const first = g.run('gameAudio.played.map(({name,options})=>[name,options.pan,options.rate])');
  assert.ok(first.length >= 1, 'the first stones whoosh soon after they launch');
  assert.ok(first.every(([name]) => name === 'stoneWhoosh'));
  assert.ok(first.every(([, pan]) => pan >= -0.9 && pan <= 0.9));
  g.run('updateLevelAssembly(.4)');
  const all = g.run('gameAudio.played.map(({options})=>options.rate)');
  assert.ok(all.length > first.length, 'it repeats while more stones fly');
  assert.ok(new Set(all).size > 1, 'repeats vary in pitch');
  g.key('w');
  assert.ok(g.run('gameAudio.played.every(({source})=>source.stopped)'));
  assert.equal(g.run('level.assembly'), null);
});

test('movement skips level assembly and restart replays it only when enabled', async () => {
  const g = await game({ map: defaultViewLevel(), intro: true });
  g.key('w');
  assert.equal(g.run('level.assembly'), null);
  g.run('simulate(.05)');
  assert.ok(g.run('runSeconds') > 0);
  g.run('startCameraIntro();reset()');
  assert.equal(g.run('level.assembly'), null);
  g.run('document.querySelector("#restart-assembly").checked=true');
  g.key('r', 'KeyR');
  assert.equal(g.run('level.assembly.progress'), 0);
  const reduced = await game({ map: defaultViewLevel(), reducedMotion: true });
  reduced.run('document.querySelector("#restart-assembly").checked=true');
  reduced.key('r', 'KeyR');
  assert.equal(reduced.run('level.assembly'), null);
  const menu = await game({ menuOnly: true });
  assert.equal(menu.run('level.assembly'), null);
});

test('authored starting view sets gameplay pitch and the destination of the opening orbit', async () => {
  const map = Levels.level('01-first-steps');
  map.camera = { yaw: 135, pitch: 37 };
  const g = await game({ map, intro: true });
  assert.ok(Math.abs(g.run('angle') - (135 * Math.PI) / 180) < 1e-12);
  assert.equal(g.run('camera.pitch'), 37);
  assert.equal(g.run('targetPitch'), 37);
  g.run('updateCameraIntro(1.2)');
  assert.ok(Math.abs(g.run('angle') - Math.PI / 2) < 1e-12);
  assert.equal(g.run('cameraIntro'), null);
  const reduced = await game({ map, intro: true, reducedMotion: true });
  assert.equal(reduced.run('angle'), Math.PI / 2);
  assert.equal(reduced.run('camera.pitch'), 37);
});

class PreferenceTestAudio extends GameAudio.GameAudio {
  setEnabled(enabled) {
    this.enabled = enabled;
  }
}

test('audio preference survives reload, level reset and explicitly switching off', async () => {
  const saved = new Map();
  const options = {
    audioClass: PreferenceTestAudio,
    storage: {
      getItem: (key) => saved.get(key),
      setItem: (key, value) => saved.set(key, value),
    },
  };
  let g = await game(options);
  assert.equal(g.run('audioOn'), false);
  g.run('tone=()=>{};document.querySelector("#sound").onclick()');
  assert.equal(saved.get('jelly-dnd.audio.enabled'), 'true');
  g = await game(options);
  assert.equal(g.run('audioOn && gameAudio.enabled'), true);
  assert.equal(g.run('document.querySelector("#sound").attributes["aria-pressed"]'), 'true');
  g.run('reset()');
  assert.equal(g.run('audioOn && gameAudio.enabled'), true);
  g.run('tone=()=>{};document.querySelector("#sound").onclick()');
  assert.equal(saved.get('jelly-dnd.audio.enabled'), 'false');
  g = await game(options);
  assert.equal(g.run('audioOn || gameAudio.enabled'), false);
  assert.equal(g.run('document.querySelector("#sound").attributes["aria-pressed"]'), 'false');
});

test('invalid or unavailable audio storage keeps the switch usable', async () => {
  for (const storage of [
    { getItem: () => 'invalid', setItem() {} },
    {
      getItem() {
        throw Error('blocked');
      },
      setItem() {
        throw Error('blocked');
      },
    },
  ]) {
    const g = await game({ audioClass: PreferenceTestAudio, storage });
    assert.equal(g.run('audioOn'), false);
    g.run('tone=()=>{};document.querySelector("#sound").onclick()');
    assert.equal(g.run('audioOn && gameAudio.enabled'), true);
  }
});

test('restored sound resumes a suspended context on input without changing the preference', async () => {
  const g = await game({
    audioClass: PreferenceTestAudio,
    storage: { getItem: () => 'true' },
  });
  assert.equal(
    g.run(`
    audio={state:'suspended',calls:0,resume(){this.calls++;return Promise.resolve()}};
    resumeAudio();audio.calls
  `),
    1,
  );
  assert.equal(g.run('audioOn'), true);
  assert.equal(g.run('audioOn=false;resumeAudio();audio.calls'), 1);
});
test('each death cracks one of the three run skulls and a restart restores them', async () => {
  const g = await game({ map: Levels.level('01-first-steps') });
  assert.equal(
    g.run('JSON.stringify([0, 1, 2].map(i => winSkullCrackDelay(i, 3)))'),
    '[2.55,2.15,1.75]',
    'result skulls crack from right to left',
  );
  assert.equal(g.run('skullsLeft()'), 3);
  g.run('runDeaths[0]++');
  assert.equal(g.run('skullsLeft()'), 2);
  g.run('runDeaths[1]+=5');
  assert.equal(g.run('skullsLeft()'), 0, 'never below zero');
  g.run('reset()');
  assert.equal(g.run('skullsLeft()'), 3);
});

test('the closest manual zoom frames a lone jelly alike on small and long levels', async () => {
  const closest = async (file) => {
    const g = await game({ map: readLevelFile(file) });
    g.run('updateGameCamera(0,true);setCameraZoom(100);updateGameCamera(0,true)');
    return { scale: g.run('zoom*autoZoom'), zoom: g.run('zoom') };
  };
  const small = await closest('01-first-steps.json'),
    long = await closest('gpt-eye-of-storm.json');
  assert.ok(small.zoom < 1.82, 'small levels keep about the 180% ceiling');
  assert.ok(long.zoom > 1.8, 'a long level may zoom in further');
  assert.ok(Math.abs(long.scale / small.scale - 1) < 0.05, JSON.stringify({ small, long }));
});

test('lobby: a jelly takes the colour of a free pad; all on their pads start the campaign', async () => {
  const g = await game({ search: '?level=lobby&play=1' });
  assert.deepEqual(g.run('players.map((p)=>p.slot)'), [0, 1]);
  assert.equal(g.run('goals.length'), 5, 'a pad for every colour');
  const onto = (i, slot) =>
    g.run(`{
      const p=players[${i}], pad=goals.find((goal)=>goal.slot===${slot});
      soft.translate(p, pad.x-p.x, 0, pad.z-p.z, true);
      for (let t=0;t<12;t++) stepWorld(players.map(()=>({x:0,z:0})));
    }`);
  // Blue walks onto the red pad and turns red.
  onto(1, 2);
  assert.deepEqual(g.run('players.map((p)=>p.slot)'), [0, 2]);
  // A colour somebody wears is not up for grabs: green stays green on the red jelly's old spot.
  g.run('soft.translate(players[1], 0, 0, -2, true)');
  onto(0, 2);
  assert.deepEqual(g.run('players.map((p)=>p.slot)'), [0, 2]);
  // Both on pads of their own colours for a second: off to the campaign, no win screen.
  onto(0, 0);
  onto(1, 2);
  g.run('for (let t=0;t<140;t++) stepWorld(players.map(()=>({x:0,z:0})))');
  assert.equal(g.run('won'), true);
  assert.equal(
    g.run('location.href'),
    '?level=' + g.run('JellyLevels.campaignKeys[0]') + '&play=1',
  );
  g.run('updateUI()');
  assert.equal(g.run("document.querySelector('#win').hidden"), true);
});

test('lobby for four: idle jellies give up colours, and only the joined must stand on pads', async () => {
  const g = await game({ search: '?level=lobby-4&play=1' });
  assert.equal(g.run('players.length'), 4);
  // Only the first jelly has somebody: it walks onto blue, worn by a jelly nobody drives.
  g.run('netOwners=[0,-1,-1,-1]');
  const onto = (i, slot) =>
    g.run(`{
      const p=players[${i}], pad=goals.find((goal)=>goal.slot===${slot});
      soft.translate(p, pad.x-p.x, 0, pad.z-p.z, true);
      for (let t=0;t<12;t++) stepWorld(players.map(()=>({x:0,z:0})));
    }`);
  onto(0, 1);
  assert.deepEqual(g.run('players.map((p)=>p.slot)'), [1, 0, 2, 3], 'the idle jelly turns green');
  // Alone on a pad is not enough to start.
  g.run('for (let t=0;t<140;t++) stepWorld(players.map(()=>({x:0,z:0})))');
  assert.equal(g.run('won'), false);
  // A second player joins with the jelly now green and stands on green: off to the first level
  // for four, while the two jellies nobody drives wait aside.
  g.run('netOwners=[0,1,-1,-1]');
  onto(1, 0);
  g.run('for (let t=0;t<140;t++) stepWorld(players.map(()=>({x:0,z:0})))');
  assert.equal(g.run('won'), true);
  assert.equal(
    g.run('location.href'),
    '?level=' + g.run('JellyLevels.fourPlayerLevels()[0]') + '&play=1',
  );
});
