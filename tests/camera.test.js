import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CameraShake } from '../src/camera/camera-shake.js';
import { cameraFrame, projectPoint } from '../src/renderer/index.js';
const frame = (mode = 'perspective', extra = {}, angle = 0, w = 1440, h = 1000) =>
  cameraFrame(
    { x: 5, z: 6, mode, pitch: 55, fov: 45, ...extra },
    angle,
    w,
    h,
    Math.min(w / 16, h / 12),
  );
const project = (f, p, w = 1440, h = 1000) => projectPoint(f, ...p, w, h);

test('both cameras keep their follow anchor at all rotations, tilts, FOVs and aspect ratios', () => {
  for (const mode of ['ortho', 'perspective'])
    for (const pitch of [25, 55, 80])
      for (const fov of [25, 45, 85])
        for (const [w, h] of [
          [1440, 1000],
          [390, 844],
        ])
          for (let q = 0; q < 4; q++) {
            const f = frame(mode, { pitch, fov }, (q * Math.PI) / 2, w, h),
              p = project(f, [5, 0, 6], w, h);
            assert.ok(Math.abs(p.x - w * 0.5) < 0.002);
            assert.ok(Math.abs(p.y - h * 0.56) < 0.002);
            assert.equal(p.visible, true);
            assert.ok(f.vp.every(Number.isFinite));
          }
});

test('perspective makes near objects larger; orthographic scale stays constant with depth', () => {
  for (const mode of ['ortho', 'perspective']) {
    const f = frame(mode),
      near = [5, 0, 6].map((v, k) => v + f.view[k] * 3),
      far = [5, 0, 6].map((v, k) => v - f.view[k] * 3);
    const a = project(f, near),
      b = project(f, far);
    assert.ok(a.depth < b.depth);
    if (mode === 'perspective') assert.ok(a.scale > b.scale * 1.4);
    else assert.ok(Math.abs(a.scale - b.scale) < 1e-8);
  }
});
test('both projections follow elevated and below-zero anchors without changing their framing', () => {
  for (const mode of ['ortho', 'perspective'])
    for (const y of [-2, 0, 1, 6, 12])
      for (const fov of [25, 45, 85])
        for (let q = 0; q < 4; q++) {
          const f = frame(mode, { targetY: y, focusHeight: y + 0.42, fov }, (q * Math.PI) / 2),
            p = project(f, [5, y, 6]);
          assert.ok(Math.abs(p.x - 720) < 0.002);
          assert.ok(Math.abs(p.y - 560) < 0.002);
          assert.equal(p.visible, true);
          assert.ok(f.vp.every(Number.isFinite));
        }
});

test('FOV compensates camera distance to preserve the followed cube size at either height', () => {
  for (const focusHeight of [0.42, 1.42])
    for (const pitch of [25, 55, 80])
      for (const scale of [55, 150]) {
        const make = (fov) =>
          cameraFrame(
            { x: 5, z: 6, mode: 'perspective', pitch, fov, focusHeight },
            0,
            1440,
            1000,
            scale,
          );
        const narrow = make(25),
          normal = make(45),
          wide = make(85),
          focus = [5, focusHeight, 6];
        assert.ok(narrow.distance > normal.distance && normal.distance > wide.distance);
        assert.ok(Math.abs(project(narrow, focus).scale - project(wide, focus).scale) < 0.001);
        assert.ok(Math.abs(project(normal, focus).scale - project(wide, focus).scale) < 0.001);
        const near = focus.map((v, k) => v + wide.view[k] * 1.5);
        assert.ok(
          project(wide, near).scale / project(wide, focus).scale >
            project(narrow, near).scale / project(narrow, focus).scale,
          'wide FOV increases perspective depth scaling',
        );
      }
});

test('wheel zoom still controls apparent size independently of the FOV setting', () => {
  const wide = frame('perspective', { fov: 45 });
  const zoomed = cameraFrame(
    { x: 5, z: 6, mode: 'perspective', pitch: 55, fov: 45 },
    0,
    1440,
    1000,
    150,
  );
  assert.ok(zoomed.distance < wide.distance);
  assert.ok(project(zoomed, [5, 0, 6]).scale > project(frame(), [5, 0, 6]).scale);
});

test('perspective clips the eye and points behind it, with WebGPU zero-to-one depth', () => {
  const f = frame(),
    at = (t) => f.eye.map((v, k) => v - f.view[k] * t);
  assert.equal(project(f, at(-1)).visible, false);
  assert.equal(project(f, at(0.02)).visible, false);
  assert.ok(Math.abs(project(f, at(0.1)).depth) < 0.0001);
  assert.ok(Math.abs(project(f, at(120)).depth - 1) < 0.0001);
  assert.equal(project(f, at(130)).visible, false);
});

test('narrow FOV remains visible at the furthest portrait zoom', () => {
  const f = cameraFrame(
    { x: 5, z: 6, mode: 'perspective', pitch: 55, fov: 25 },
    0,
    320,
    844,
    (320 / 16) * 0.65,
  );
  assert.ok(f.distance > 120);
  assert.equal(project(f, [5, 0.42, 6], 320, 844).visible, true);
});

test('gameplay framing moves the party upwards in both projections without changing its size', () => {
  for (const mode of ['ortho', 'perspective'])
    for (const [w, h] of [
      [1280, 800],
      [390, 844],
    ]) {
      const normal = frame(mode, {}, 0, w, h),
        raised = frame(mode, { frameY: 0.48 }, 0, w, h);
      for (const point of [
        [5, 0, 6],
        [5, 1, 6],
        [2, 0, 4],
      ]) {
        const a = project(normal, point, w, h),
          b = project(raised, point, w, h);
        assert.ok(Math.abs(a.y - b.y - h * 0.08) < 0.002);
        assert.ok(Math.abs(a.x - b.x) < 0.002);
        assert.ok(Math.abs(a.scale - b.scale) < 0.002);
        assert.equal(b.visible, true);
      }
    }
});

test('camera shake accumulates within its cap and decays to the base camera', () => {
  const shake = new CameraShake(),
    camera = Object.freeze({ x: 5, z: 6, pitch: 55, fov: 45 });
  assert.equal(shake.camera(camera), camera);
  shake.trigger();
  assert.deepEqual(shake.camera(camera), { ...camera, screenOffset: [8, 0] });
  for (let i = 0; i < 5; i++) shake.trigger();
  assert.deepEqual(shake.offset(), [12, 0]);
  shake.step(0.001);
  assert.ok(shake.amplitude > 11.999, 'the amplitude eases into its decay');
  shake.step(0.039);
  const [x, y] = shake.offset();
  assert.ok(x < 0 && y > 0, 'the offset oscillates along both axes');
  assert.ok(Math.hypot(x, y) < 12);
  shake.step(0.185);
  assert.equal(shake.amplitude, 6);
  shake.step(0.215);
  assert.ok(shake.amplitude > 0 && shake.amplitude < 0.02, 'the amplitude eases to zero');
  shake.step(0.011);
  assert.deepEqual(shake.offset(), [0, 0]);
  assert.equal(shake.camera(camera), camera);

  shake.trigger();
  shake.clear();
  assert.equal(shake.camera(camera), camera);
  shake.trigger();
  assert.deepEqual(shake.offset(), [8, 0]);
});

test('reduced motion keeps the base camera when a shake is triggered', () => {
  const shake = new CameraShake({ reducedMotion: true }),
    camera = { x: 5, z: 6 };
  shake.trigger();
  assert.equal(shake.camera(camera), camera);
});

test('camera shake translates projections in CSS pixels across depths and viewport sizes', () => {
  const screenOffset = [4.5, -3];
  for (const mode of ['ortho', 'perspective'])
    for (const [w, h] of [
      [1280, 800],
      [390, 844],
    ]) {
      const base = frame(mode, {}, 0.2, w, h),
        shaken = frame(mode, { screenOffset }, 0.2, w, h);
      assert.deepEqual(shaken.eye, base.eye);
      assert.deepEqual(shaken.view, base.view);
      for (const point of [
        [5, 0, 6],
        [5, 1, 6],
        [2, 0, 4],
      ]) {
        const a = project(base, point, w, h),
          b = project(shaken, point, w, h);
        assert.ok(Math.abs(b.x - a.x - screenOffset[0]) < 0.001);
        assert.ok(Math.abs(b.y - a.y - screenOffset[1]) < 0.001);
        assert.equal(b.depth, a.depth);
        assert.equal(b.scale, a.scale);
        assert.equal(b.visible, a.visible);
      }
    }
});
