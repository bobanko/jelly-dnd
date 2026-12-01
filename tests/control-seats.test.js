import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as LevelCamera from '../src/camera/level-camera.js';
import { seatsBySide, screenSides } from '../src/game/control-seats.js';

const WASD = 0,
  ARROWS = 1,
  IJKL = 2,
  TFGH = 3,
  NUMPAD = 4;
const angleFor = (yaw) => LevelCamera.angle({ camera: { yaw, pitch: 55 } });

test('the default view has +x on the right of the screen', () => {
  const [left, right] = screenSides(
    [
      { x: -1, z: 0 },
      { x: 1, z: 0 },
    ],
    angleFor(0),
  );
  assert.ok(left < 0 && right > 0);
});

test('of two jellies in one screen column, the nearer one is further from the middle', () => {
  // The Sunken Sanctum's start: one jelly on the left, two one behind the other on the right.
  const points = [
    { x: 2, z: 8 },
    { x: 9, z: 8 },
    { x: 9, z: 7 },
  ];
  const owners = seatsBySide(points, angleFor(0), 55);
  assert.deepEqual([owners[WASD], owners[IJKL], owners[ARROWS]], [0, 2, 1]);
});

test('one jelly takes every key set', () => {
  assert.deepEqual(seatsBySide([{ x: 3, z: 1 }], angleFor(0)), [0, 0, 0, 0, 0]);
});

test('two jellies: WASD for the left one, arrows for the right one', () => {
  const owners = seatsBySide(
    [
      { x: 4, z: 0 },
      { x: 1, z: 0 },
    ],
    angleFor(0),
  );
  assert.equal(owners[WASD], 1);
  assert.equal(owners[TFGH], 1);
  assert.equal(owners[ARROWS], 0);
  assert.equal(owners[IJKL], 0);
  assert.equal(owners[NUMPAD], 0);
});

test('a turned camera swaps sides', () => {
  const points = [
    { x: 4, z: 0 },
    { x: 1, z: 0 },
  ];
  // Seen from the opposite side the jelly at x = 4 is on the left.
  assert.equal(seatsBySide(points, angleFor(180))[WASD], 0);
  // Seen from the side, depth along z decides instead.
  const side = [
    { x: 0, z: 0 },
    { x: 0, z: 3 },
  ];
  assert.notEqual(seatsBySide(side, angleFor(90))[WASD], seatsBySide(side, angleFor(270))[WASD]);
});

test('four jellies: WASD, TFGH, IJKL, arrows from left to right', () => {
  const owners = seatsBySide(
    [
      { x: 2, z: 0 },
      { x: 6, z: 0 },
      { x: 0, z: 0 },
      { x: 4, z: 0 },
    ],
    angleFor(0),
  );
  assert.deepEqual(
    [owners[WASD], owners[TFGH], owners[IJKL], owners[ARROWS], owners[NUMPAD]],
    [2, 0, 3, 1, -1],
  );
});

test('three jellies: the middle one takes the inner set on its side', () => {
  const left = seatsBySide(
    [
      { x: 0, z: 0 },
      { x: 1, z: 0 },
      { x: 6, z: 0 },
    ],
    angleFor(0),
  );
  assert.deepEqual([left[WASD], left[TFGH], left[IJKL], left[ARROWS]], [0, 1, -1, 2]);
  const right = seatsBySide(
    [
      { x: 0, z: 0 },
      { x: 5, z: 0 },
      { x: 6, z: 0 },
    ],
    angleFor(0),
  );
  assert.deepEqual([right[WASD], right[TFGH], right[IJKL], right[ARROWS]], [0, -1, 1, 2]);
});

test('five jellies: the middle one takes the numpad', () => {
  const owners = seatsBySide(
    [0, 1, 2, 3, 4].map((x) => ({ x, z: 0 })),
    angleFor(0),
  );
  assert.deepEqual(
    [owners[WASD], owners[TFGH], owners[NUMPAD], owners[IJKL], owners[ARROWS]],
    [0, 1, 2, 3, 4],
  );
});
