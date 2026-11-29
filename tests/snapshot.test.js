import './setup.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import L from '../src/world/levels.js';
import * as Physics from '../src/world/physics.js';
import * as Soft from '../src/world/soft-body.js';
import * as catalog from '../levels/catalog.js';
import { captureState, restoreState } from '../src/net/snapshot.js';
import { hashState } from '../src/net/state-hash.js';
import { scriptedInputs } from '../src/net/input-script.js';

const load = (key) =>
    L.instantiate(
      L.read(
        key === 'lobby' || key === 'lobby-4'
          ? L.lobbyLevel(key)
          : String(key).startsWith('extra-')
            ? L.extraLevel(Number(key.slice(6)))
            : L.standardLevel(key),
      ),
      Physics,
      Soft,
    ),
  // The campaign, the lobby and the first level for four.
  keys = [
    ...catalog.standard.map((_, i) => i + 1),
    ...(catalog.lobby ? ['lobby'] : []),
    ...(catalog.lobby4 ? ['lobby-4'] : []),
    'extra-' + (L.extraFiles.indexOf('collateral-damage.json') + 1),
  ];

// A machine that restores the picture of another one's world, sent as JSON, steps on exactly
// like it: the same full-state hash on every later tick.
for (const key of keys)
  test('a restored world runs on bit for bit: level ' + key, () => {
    const a = load(key),
      b = load(key),
      input = scriptedInputs(5, a.players.length);
    for (let t = 0; t < 900; t++) a.world.step(a.bodies, input(t >> 1));
    const sent = JSON.stringify(captureState(a.world, a.bodies)),
      players = b.players,
      first = b.bodies[0];
    restoreState(b.world, b.bodies, JSON.parse(sent));
    assert.equal(b.players, players, 'the game keeps its own objects');
    assert.equal(b.bodies[0], first);
    assert.equal(hashState(b.world, b.bodies), hashState(a.world, a.bodies));
    for (let t = 900; t < 1500; t++) {
      a.world.step(a.bodies, input(t >> 1));
      b.world.step(b.bodies, input(t >> 1));
      if (t % 100 === 0)
        assert.equal(hashState(b.world, b.bodies), hashState(a.world, a.bodies), 'tick ' + t);
    }
    assert.ok(sent.length < 600_000, `picture of ${sent.length} characters`);
  });

test('numbers JSON cannot carry survive the picture', () => {
  const a = load(1),
    b = load(1);
  Object.assign(a.players[0], { odd: [-0, NaN, Infinity, -Infinity], gone: undefined });
  b.players[0].extra = 1;
  restoreState(b.world, b.bodies, JSON.parse(JSON.stringify(captureState(a.world, a.bodies))));
  assert.ok(Object.is(b.players[0].odd[0], -0));
  assert.ok(Number.isNaN(b.players[0].odd[1]));
  assert.deepEqual(b.players[0].odd.slice(2), [Infinity, -Infinity]);
  assert.ok('gone' in b.players[0] && b.players[0].gone === undefined);
  assert.ok(!('extra' in b.players[0]), 'what the sender lacks is dropped');
});
