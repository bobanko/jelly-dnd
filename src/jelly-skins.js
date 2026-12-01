import { initPageI18n } from './i18n/page-i18n.js';
import { devMessages } from './i18n/locales/dev/index.js';
import { createStoneStage } from './demo/stone-stage.js';
import { characters } from './world/levels.js';
import { cross, normalize, viewMatrix } from './renderer/math.js';
import { jellySkullMesh } from './renderer/geometry/skull.js';
import { createSkinGeometry, SKIN_VERTEX_STRIDE } from './demo/skin-geometry.js';
import { createNumeralAtlas } from './demo/numeral-atlas.js';
import { skinStudio } from './demo/skin-shaders.js';

// The page's text is English; Russian comes from the dev pages' dictionary.
initPageI18n({
  dictionaries: devMessages,
  place: (switcher) => {
    const back = document.querySelector('.skin-back'),
      actions = document.createElement('div');
    actions.className = 'page-actions';
    back.replaceWith(actions);
    actions.append(switcher, back);
  },
});

const materials = [
  ['jelly', 'Jelly', 'A clear shell, light pips and a skull inside.'],
  ['plastic', 'White plastic', 'Smooth white faces with coloured pips.'],
  ['metal', 'Metal', 'A brushed matte finish and cold reflections on the rounded edges.'],
  ['wood', 'Wood', 'Oak grain and knots run under the coloured pips.'],
  ['stone', 'Stone', 'Rough faces with chips and veins.'],
  [
    'cmyk',
    'CMYK prism',
    'Refracting C, M and Y faces and a black K split and bend the colours in odd ways.',
  ],
];
const shapes = [
  ['d20', 'Icosahedron · D20', 'Twenty triangular faces numbered 1–20.'],
  ['d4', 'Tetrahedron · D4', 'Four triangular faces numbered 1–4.'],
  ['lego', 'LEGO bricks', 'Two 2 × 2 bricks with four studs on top.'],
  ['meeple', 'Meeple', 'The board-game token: a head, arms out and wide legs.'],
  ['pawn', 'Pawn', 'A chess pawn: a wide base, a bell, a collar and a ball for a head.'],
];
const pipSizes = [
  [0.7, 'Small'],
  [1, 'Regular'],
  [1.35, 'Large'],
];
const initialView = { azimuth: 0.55, pitch: 0.4, zoom: 1 };
const state = {
  ...initialView,
  slot: 0,
  pipScale: 1,
  material: 'jelly',
  spin: !matchMedia('(prefers-reduced-motion: reduce)').matches,
  wobble: false,
};
const status = document.querySelector('#skin-status');
const diagnostics = { state, frames: 0, errors: [] };
window.__skinDemo = diagnostics;
let requestFrame = () => {};
let drag;

function radios(id, name, choices, selected, change) {
  const container = document.getElementById(id);
  for (const [value, title, swatch] of choices) {
    const label = document.createElement('label');
    const input = document.createElement('input');
    label.className = swatch ? 'skin-swatch' : 'skin-choice';
    input.type = 'radio';
    input.name = name;
    input.value = String(value);
    input.checked = value === selected;
    label.append(input);
    if (swatch) {
      label.style.setProperty('--swatch', swatch);
      label.title = title;
      input.setAttribute('aria-label', title);
    } else {
      const span = document.createElement('span');
      span.textContent = title;
      label.append(span);
    }
    input.onchange = () => {
      change(value);
      requestFrame();
    };
    container.append(label);
  }
}
function resetView() {
  Object.assign(state, initialView);
  requestFrame();
}
function buildControls() {
  radios(
    'skin-colors',
    'skin-character',
    characters.map(({ name, color }, i) => [i, name, color]),
    state.slot,
    (v) => {
      state.slot = v;
    },
  );
  radios('skin-pip-size', 'skin-pip-size', pipSizes, state.pipScale, (v) => {
    state.pipScale = v;
  });
  radios(
    'skin-shape-material',
    'skin-shape-material',
    materials.map(([id, title]) => [id, title]),
    state.material,
    (v) => {
      state.material = v;
    },
  );
  for (const key of ['spin', 'wobble']) {
    const input = document.querySelector('#skin-' + key);
    input.checked = state[key];
    input.onchange = () => {
      state[key] = input.checked;
      requestFrame();
    };
  }
  document.querySelector('#skin-reset').onclick = resetView;
  document.addEventListener('keydown', (e) => {
    if (e.code === 'KeyR' && !e.altKey && !e.ctrlKey && !e.metaKey) resetView();
  });
}

function addCards(id, entries, isShape) {
  const grid = document.getElementById(id);
  return entries.map(([key, title, text]) => {
    const card = document.createElement('figure');
    const canvas = document.createElement('canvas');
    const caption = document.createElement('figcaption');
    const h3 = document.createElement('h3');
    const p = document.createElement('p');
    card.className = 'skin-card';
    card.dataset.skin = key;
    canvas.dataset.skin = key;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', title + '. ' + text);
    h3.textContent = title;
    p.textContent = text;
    caption.append(h3, p);
    card.append(canvas, caption);
    grid.append(card);

    canvas.addEventListener('pointerdown', (e) => {
      if (drag || e.button !== 0) return;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (drag?.id !== e.pointerId) return;
      state.azimuth -= (e.clientX - drag.x) * 0.012;
      state.pitch = Math.max(0.12, Math.min(1.4, state.pitch + (e.clientY - drag.y) * 0.009));
      drag.x = e.clientX;
      drag.y = e.clientY;
      requestFrame();
    });
    canvas.addEventListener('lostpointercapture', (e) => {
      if (drag?.id === e.pointerId) drag = null;
    });
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const pixels =
          e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? canvas.clientHeight : 1);
        state.zoom = Math.max(0.66, Math.min(2, state.zoom * Math.exp(-pixels * 0.0014)));
        requestFrame();
      },
      { passive: false },
    );
    return { id: key, canvas, shape: isShape ? key : 'cube', visible: false };
  });
}

// One immutable upload of each game texture. Coordinate projections live in the object's frame.
async function loadTexture(device, file) {
  const response = await fetch(new URL('../assets/materials/' + file, import.meta.url));
  if (!response.ok) throw Error(file + ' — HTTP ' + response.status);
  const bitmap = await createImageBitmap(await response.blob());
  try {
    const texture = device.createTexture({
      label: file,
      size: [bitmap.width, bitmap.height],
      format: 'rgba8unorm-srgb',
      usage:
        GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.COPY_DST |
        GPUTextureUsage.RENDER_ATTACHMENT,
    });
    device.queue.copyExternalImageToTexture({ source: bitmap }, { texture }, [
      bitmap.width,
      bitmap.height,
    ]);
    return texture.createView();
  } finally {
    bitmap.close();
  }
}

const vertexLayout = {
  arrayStride: SKIN_VERTEX_STRIDE * 4,
  attributes: [
    { shaderLocation: 0, offset: 0, format: 'float32x3' },
    { shaderLocation: 1, offset: 12, format: 'float32x3' },
    { shaderLocation: 2, offset: 24, format: 'float32x3' },
    { shaderLocation: 3, offset: 36, format: 'float32' },
    { shaderLocation: 4, offset: 40, format: 'float32x2' },
  ],
};

async function createStudio(device, format) {
  const { FRAGMENT, VERTEX } = GPUShaderStage;
  const layout = (entries) => device.createBindGroupLayout({ entries });
  const uniforms = layout([
    { binding: 0, visibility: VERTEX | FRAGMENT, buffer: { type: 'uniform' } },
  ]);
  const tex = (binding) => ({ binding, visibility: FRAGMENT, texture: {} });
  const sampler = (binding) => ({ binding, visibility: FRAGMENT, sampler: {} });
  const materialsLayout = layout([tex(0), tex(1), tex(2), sampler(3)]);
  const interiorLayout = layout([tex(0), sampler(1)]);
  const module = device.createShaderModule({ label: 'Jelly material studio', code: skinStudio });
  const messages = (await module.getCompilationInfo()).messages.filter((m) => m.type === 'error');
  if (messages.length)
    throw Error(messages.map((m) => 'WGSL ' + m.lineNum + ' · ' + m.message).join('\n'));
  const [solid, oak, stone] = await Promise.all([
    device.createRenderPipelineAsync({
      layout: device.createPipelineLayout({
        bindGroupLayouts: [uniforms, materialsLayout, interiorLayout],
      }),
      vertex: { module, entryPoint: 'surfaceVS', buffers: [vertexLayout] },
      fragment: { module, entryPoint: 'solidFS', targets: [{ format }] },
      primitive: { cullMode: 'back' },
      depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' },
      multisample: { count: 4 },
    }),
    loadTexture(device, 'crate-oak.png'),
    loadTexture(device, 'dungeon-stone-atlas.png'),
  ]);
  const numerals = createNumeralAtlas(device);
  const stage = await createStoneStage(device, format, 'depth24plus', [4], stone);
  const linear = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  const group = (layout, resources) =>
    device.createBindGroup({
      layout,
      entries: resources.map((resource, binding) => ({ binding, resource })),
    });
  const surfaces = group(materialsLayout, [oak, stone, numerals, linear]);
  const interior = (view) => group(interiorLayout, [view, linear]);
  const dummy = device.createTexture({
    size: [1, 1],
    format: 'rgba8unorm',
    usage: GPUTextureUsage.TEXTURE_BINDING,
  });
  const empty = interior(dummy.createView());
  const upload = (data) => {
    const gpu = device.createBuffer({
      size: data.byteLength,
      usage: GPUBufferUsage.VERTEX,
      mappedAtCreation: true,
    });
    new Float32Array(gpu.getMappedRange()).set(data);
    gpu.unmap();
    return { buffer: gpu, count: data.length / SKIN_VERTEX_STRIDE };
  };
  const skullVertices = Float32Array.from(jellySkullMesh());
  for (let i = 9; i < skullVertices.length; i += SKIN_VERTEX_STRIDE) skullVertices[i] = 2;
  const skull = upload(skullVertices);
  const meshes = new Map();
  function getMesh(shape, pipScale = 1) {
    const key = shape === 'cube' ? `${shape}:${pipScale}` : shape;
    if (!meshes.has(key)) {
      const geometry = createSkinGeometry(shape, { pipScale });
      meshes.set(key, { ...upload(geometry.vertices), minY: geometry.minY });
    }
    return meshes.get(key);
  }
  for (const [scale] of pipSizes) getMesh('cube', scale);
  for (const [shape] of shapes) getMesh(shape);
  function uniformGroup() {
    const buffer = device.createBuffer({
      size: 160,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    return { buffer, group: group(uniforms, [{ buffer }]) };
  }
  function targets(width, height) {
    const texture = (format, sampleCount, usage) =>
      device.createTexture({
        size: [width, height],
        sampleCount,
        format,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | usage,
      });
    const msaa = texture(format, 4, 0);
    const depth = texture('depth24plus', 4, 0);
    const behind = texture(format, 1, GPUTextureUsage.TEXTURE_BINDING);
    const behindView = behind.createView();
    return {
      color: msaa.createView(),
      depth: depth.createView(),
      behind: behindView,
      interior: interior(behindView),
      destroy() {
        msaa.destroy();
        depth.destroy();
        behind.destroy();
      },
    };
  }
  function draw(encoder, target, resolveTarget, tile, mesh, background) {
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: target.color,
          resolveTarget,
          clearValue: [0.018, 0.021, 0.028, 1],
          loadOp: 'clear',
          storeOp: 'discard',
        },
      ],
      depthStencilAttachment: {
        view: target.depth,
        depthClearValue: 1,
        depthLoadOp: 'clear',
        depthStoreOp: 'discard',
      },
    });
    stage.draw(pass, tile.stage, 4);
    if (mesh) {
      pass.setPipeline(solid);
      pass.setBindGroup(0, tile.uniform.group);
      pass.setBindGroup(1, surfaces);
      pass.setBindGroup(2, background);
      pass.setVertexBuffer(0, mesh.buffer);
      pass.draw(mesh.count);
    }
    pass.end();
  }
  return { getMesh, skull, empty, uniformGroup, targets, draw, stage };
}

const tints = characters.map(({ color }) =>
  color
    .slice(1)
    .match(/../g)
    .map((v) => (parseInt(v, 16) / 255) ** 2.2),
);
function frameData(tile, mat, minY, time) {
  const { width, height } = tile.canvas;
  const { azimuth, pitch, zoom } = state;
  const view = [
    Math.sin(azimuth) * Math.cos(pitch),
    Math.sin(pitch),
    Math.cos(azimuth) * Math.cos(pitch),
  ];
  const right = normalize(cross([0, 1, 0], view));
  const up = cross(view, right);
  // Fit the same object scale in portrait and landscape tiles.
  const halfY = (1.18 / zoom) * Math.max(1, (1.28 * height) / width),
    halfX = (halfY * width) / height;
  const vp = viewMatrix([0, minY + 0.61, 0], view, 2 * halfX, 2 * halfY);
  const sway = state.wobble ? Math.sin(time * 2.55) * 0.084 : 0;
  const squash = state.wobble ? Math.sin(time * 3.2) * 0.048 : 0;
  const tetra = tile.shape === 'd4';
  return new Float32Array([
    ...vp,
    ...view,
    mat,
    ...right,
    halfX,
    ...up,
    halfY,
    ...tints[state.slot],
    Number(mat === 0),
    sway,
    -sway * 0.65,
    squash,
    minY,
    width,
    height,
    tetra ? 1.05 : 1.24,
    tetra ? -0.17 : -0.025,
  ]);
}

function showError(error) {
  diagnostics.errors.push(error.message);
  document.body.dataset.ready = 'false';
  status.hidden = false;
  status.dataset.error = 'true';
  status.textContent = error.message;
  console.error(error);
}

async function start(tiles) {
  if (!navigator.gpu) throw Error('Viewing the models needs a browser with WebGPU.');
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw Error('WebGPU found no graphics adapter to show the models.');
  const device = await adapter.requestDevice();
  let failed = false;
  function fail(error) {
    if (failed) return;
    failed = true;
    showError(error);
  }
  device.addEventListener('uncapturederror', (e) => fail(e.error));
  device.lost.then((info) =>
    fail(Error('The connection to the graphics device was lost. ' + info.message)),
  );
  const baseFormat = navigator.gpu.getPreferredCanvasFormat(),
    format = baseFormat + '-srgb';
  const studio = await createStudio(device, format);
  const targetCache = new Map();
  let last = 0,
    time = 0,
    scheduled = false;
  function frame(now) {
    scheduled = false;
    if (failed || document.hidden) return;
    try {
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
      last = now;
      time += dt;
      if (state.spin && !drag) state.azimuth += dt * 0.24;
      const encoder = device.createCommandEncoder();
      const used = new Set();
      const ratio = Math.min(devicePixelRatio || 1, 1.75);
      for (const tile of tiles) {
        if (!tile.visible) continue;
        const { canvas, context } = tile;
        const width = Math.max(1, Math.round(canvas.clientWidth * ratio));
        const height = Math.max(1, Math.round(canvas.clientHeight * ratio));
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width;
          canvas.height = height;
        }
        const key = width + 'x' + height;
        used.add(key);
        if (!targetCache.has(key)) targetCache.set(key, studio.targets(width, height));
        const target = targetCache.get(key);
        const mesh = studio.getMesh(tile.shape, state.pipScale);
        const material = tile.shape === 'cube' ? tile.id : state.material;
        const mat = materials.findIndex(([id]) => id === material);
        const data = frameData(tile, mat, mesh.minY, time);
        device.queue.writeBuffer(tile.uniform.buffer, 0, data);
        studio.stage.update(
          tile.stage,
          data.subarray(0, 16),
          mesh.minY,
          Array.from(data.subarray(16, 19), (axis) => axis * 20),
          state.spin || state.wobble ? time : 0,
        );
        const refractive = mat === 0 || mat === 5;
        if (refractive)
          studio.draw(
            encoder,
            target,
            target.behind,
            tile,
            mat === 0 ? studio.skull : null,
            studio.empty,
          );
        const display = context.getCurrentTexture().createView({ format });
        studio.draw(
          encoder,
          target,
          display,
          tile,
          mesh,
          refractive ? target.interior : studio.empty,
        );
        canvas.dataset.material = material;
        canvas.dataset.pipScale = tile.shape === 'cube' ? String(state.pipScale) : 'none';
        canvas.dataset.slot = String(state.slot);
        canvas.dataset.ready = 'true';
      }
      for (const [key, target] of targetCache)
        if (!used.has(key)) {
          target.destroy();
          targetCache.delete(key);
        }
      if (!used.size) {
        last = 0;
        return;
      }
      device.queue.submit([encoder.finish()]);
      diagnostics.frames++;
      document.body.dataset.ready = 'true';
      status.hidden = true;
      if ((state.spin && !drag) || state.wobble) requestFrame();
    } catch (error) {
      fail(error);
    }
  }
  requestFrame = () => {
    if (!scheduled && !failed && !document.hidden) {
      scheduled = true;
      requestAnimationFrame(frame);
    }
  };
  const visibility = new IntersectionObserver((entries) => {
    for (const entry of entries) byCanvas.get(entry.target).visible = entry.isIntersecting;
    requestFrame();
  });
  const byCanvas = new Map(tiles.map((tile) => [tile.canvas, tile]));
  const resize = new ResizeObserver(requestFrame);
  for (const tile of tiles) {
    tile.uniform = studio.uniformGroup();
    tile.stage = studio.stage.createView();
    tile.context = tile.canvas.getContext('webgpu');
    if (!tile.context) throw Error('Could not create a WebGPU canvas.');
    tile.context.configure({
      device,
      format: baseFormat,
      viewFormats: [format],
      alphaMode: 'opaque',
    });
    visibility.observe(tile.canvas);
    resize.observe(tile.canvas);
    tile.canvas.addEventListener('lostpointercapture', requestFrame);
  }
  document.addEventListener('visibilitychange', () => {
    last = 0;
    requestFrame();
  });
  // The user can reveal the lower gallery first on a restored or anchored page.
  status.textContent = 'Models ready.';
  status.hidden = true;
  requestFrame();
}

buildControls();
const tiles = [
  ...addCards('skin-material-grid', materials, false),
  ...addCards('skin-shape-grid', shapes, true),
];
start(tiles).catch(showError);
