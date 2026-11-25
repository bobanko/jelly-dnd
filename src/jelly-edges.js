// Demo page: the same jelly rendered side by side with different treatments of its rounded
// edges. Every tile uses the production skin shader (src/renderer/shaders/skin.js); only the
// block that lights the edges is swapped, so a variant that wins can move into skin.js as is.
import { shared } from './renderer/shaders/shared.js';
import { skin } from './renderer/shaders/skin.js';
import { compute } from './renderer/shaders/compute.js';
import { post } from './renderer/shaders/post.js';
import { surfaceBindings } from './renderer/geometry/surfaces.js';
import { cross, dot, normalize } from './renderer/math.js';
import { SCENE_FLOATS, FINISH_OFFSET } from './renderer/layout.js';
import * as soft from './world/soft-body.js';

// The block of skinFS that the variants replace: from the edge comment to the base glow.
const EDGE_START = '// Glassy rounded edges',
  EDGE_END = '// Light scattered inside the gel';

// Each snippet runs inside skinFS in its own scope, after the pips, glints and Fresnel terms,
// and adds to `color`. Besides skinFS's own values (n, ray, l, h, pigment, transmission, thick)
// it gets: edge, the distance along the face to the crest of the rounded edge (0 on the crest,
// R where the flat face begins); R, the edge radius; view, the cosine between n and the eye.
const VARIANTS = [
  {
    id: 'current',
    title: 'Сейчас',
    text: 'Белёсая полоса вдоль всех рёбер, как в игре.',
    code: null,
  },
  {
    id: 'none',
    title: 'Без рёбер',
    text: 'Только материал: преломление, френель и блик. Точка отсчёта.',
    code: '',
  },
  {
    id: 'subtle',
    title: 'Тоньше и тише',
    text: 'Та же идея, но узкая полоса по гребню скругления и вдвое слабее.',
    code: `
      let band=1.-smoothstep(R*.15,R*.6,edge);
      color+=(vec3f(1.,.98,.93)*(.04+.4*smoothstep(-.1,.9,n.y))+pigment*.18)*band*(.3+.35*pow(1.-view,1.4)+.3*max(0.,dot(n,l)));`,
  },
  {
    id: 'glint',
    title: 'Блик на скруглении',
    text: 'Скругление отражает комнату и свет: блики бегут по рёбрам при повороте.',
    code: `
      let bevel=1.-smoothstep(R*.45,R*1.1,edge);
      let spec=pow(max(0.,dot(n,h)),40.);
      color+=(environment(reflect(ray,n))*.22+vec3f(1.25,1.15,.95)*spec*1.1)*bevel;`,
  },
  {
    id: 'glow',
    title: 'Светящаяся кромка',
    text: 'Тонкий край пропускает больше света: рёбра светятся цветом желе, без белого.',
    code: `
      let bevel=1.-smoothstep(R*.3,R*1.15,edge);
      color+=pigment*bevel*(.5+.5*max(0.,dot(n,l)))*(.35+.45*(1.-view));`,
  },
  {
    id: 'glass',
    title: 'Стеклянный кант',
    text: 'Скругление темнеет, как у толстого стекла, по гребню идёт тонкая светлая линия.',
    code: `
      let bevel=1.-smoothstep(R*.25,R*1.05,edge);
      color=mix(color,color*.5+pigment*.04,bevel*.65);
      let w=max(fwidth(edge),.002);let line=1.-smoothstep(R*.12,R*.12+w*1.5,edge);
      color+=(vec3f(1.,.97,.9)*.55*smoothstep(-.2,.8,n.y)+pigment*.25)*line;`,
  },
  {
    id: 'rim',
    title: 'Френель-ободок',
    text: 'Подсветка зависит от угла взгляда, а не от граней: светится силуэт.',
    code: `
      color+=(pigment*.5+vec3f(.18,.18,.17))*pow(1.-view,2.2)*.9;`,
  },
  {
    id: 'toon',
    title: 'Мультяшный контур',
    text: 'Чёткий тёмный кант цвета желе и белый блик по верхним рёбрам.',
    code: `
      let w=max(fwidth(edge),.002);
      let outline=1.-smoothstep(R*.35-w,R*.35+w,edge);
      color=mix(color,pigment*.18,outline*.85);
      let shine=1.-smoothstep(R*.12-w,R*.12+w,edge);
      color+=vec3f(1.,.98,.92)*shine*smoothstep(.55,.75,n.y)*.9;`,
  },
  {
    id: 'top',
    title: 'Кант сверху',
    text: 'Светлая линия только по верхним рёбрам, будто свет сверху; боковые чуть тонируются.',
    code: `
      let crest=1.-smoothstep(0.,R*.7,edge);let up=smoothstep(.35,.85,n.y);
      let spec=pow(max(0.,dot(n,h)),24.);
      color+=vec3f(1.,.97,.9)*(.28+.9*spec)*crest*crest*up+pigment*.12*crest*(1.-up);`,
  },
  {
    id: 'soft',
    title: 'Мягкий градиент',
    text: 'Широкий плавный переход к краю без чёткой границы, как у мармелада.',
    code: `
      let wide=1.-smoothstep(0.,R*2.2,edge);
      color+=(pigment*.2+vec3f(.05,.05,.045))*wide*wide*(.6+.4*max(0.,dot(n,l)));`,
  },
];

const COLORS = [
  [0, 'Мох', '#2fbf4a'],
  [1, 'Иней', '#2f6cf0'],
  [2, 'Уголёк', '#ee4027'],
  [3, 'Аметист', '#a64bea'],
  [4, 'Янтарь', '#f0b322'],
];
const RADII = [
  [0.085, '0,085 — сейчас'],
  [0.12, '0,12'],
  [0.16, '0,16'],
];
const MESHES = [
  [0, 'Равномерная — сейчас'],
  [3, 'Гуще на скруглениях'],
];
// Camera distance: close up, and the size of a jelly in the game's default view.
const ZOOMS = [
  [2.5, 'Крупно'],
  [4.5, 'Средне'],
  [7, 'Как в игре'],
];
const FLOOR = -0.38;

const state = {
  slot: 0,
  radius: 0.085,
  edgeSteps: 0,
  distance: 2.5,
  wobble: true,
  spin: true,
  azimuth: Math.PI / 4,
  pitch: 0.62,
};

// Splices a variant into skinFS, replacing the production edge block.
function skinVariant(variant, radius) {
  const start = skin.lastIndexOf('\n', skin.indexOf(EDGE_START)),
    end = skin.lastIndexOf('\n', skin.indexOf(EDGE_END));
  if (start < 0 || end <= start) throw Error('Блок рёбер в skin.js не найден.');
  const original = skin.slice(start, end),
    body =
      variant.code === null
        ? original
        : `
  let edgeA=abs(o.local);
  let edge=.38-(edgeA.x+edgeA.y+edgeA.z-max(edgeA.x,max(edgeA.y,edgeA.z))-min(edgeA.x,min(edgeA.y,edgeA.z)));
  let R=${radius.toFixed(4)};let view=max(0.,dot(n,-ray));${variant.code}`;
  return skin.slice(0, start) + '\n  {' + body + '\n  }' + skin.slice(end);
}

// A warm stone floor under the jelly, lit like the dungeon, with a tinted contact shadow.
const backdrop = `
 struct Backdrop { eye:vec4f, right:vec4f, up:vec4f, forward:vec4f, lens:vec4f, tint:vec4f };
 @group(0) @binding(0) var<uniform> b:Backdrop;
 fn hash2(p:vec2f)->f32{var q=fract(vec3f(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
 fn noise(p:vec2f)->f32{
  let i=floor(p);let f=fract(p);let u=f*f*(3.-2.*f);
  return mix(mix(hash2(i),hash2(i+vec2f(1,0)),u.x),mix(hash2(i+vec2f(0,1)),hash2(i+vec2f(1,1)),u.x),u.y);
 }
 @vertex fn backdropVS(@builtin(vertex_index) i:u32)->@builtin(position) vec4f{
  let p=array<vec2f,3>(vec2f(-1,-1),vec2f(3,-1),vec2f(-1,3));return vec4f(p[i],0,1);
 }
 @fragment fn backdropFS(@builtin(position) p:vec4f)->@location(0) vec4f{
  let ndc=vec2f(p.x/b.lens.z*2.-1.,1.-p.y/b.lens.w*2.);
  let dir=normalize(b.forward.xyz+b.right.xyz*ndc.x*b.lens.x+b.up.xyz*ndc.y*b.lens.y);
  let sky=vec3f(.004,.005,.009);let down=min(dir.y,-.001);
  let hit=b.eye.xyz+dir*((${FLOOR}-b.eye.y)/down);let q=hit.xz+.5;let cell=floor(q);let f=fract(q);
  let border=min(min(f.x,f.y),min(1.-f.x,1.-f.y));
  let grain=noise(hit.xz*9.)*.45+noise(hit.xz*23.)*.25+noise(hit.xz*3.)*.4;
  var albedo=vec3f(.3,.27,.23)*(.72+.5*hash2(cell*1.7+3.))*(.7+.4*grain);
  albedo*=mix(.1,1.,smoothstep(.012,.04,border))*(1.+.22*smoothstep(.04,.06,border)*(1.-smoothstep(.06,.13,border)));
  let torch=vec3f(-2.2,1.3,1.4)-hit;let warm=vec3f(1.9,1.25,.7)*2.4/(1.+dot(torch,torch)*.55);
  let shadow=length(max(abs(hit.xz-vec2f(.05,-.07))-vec2f(.3),vec2f(0.)));let open=smoothstep(0.,.42,shadow);
  var color=albedo*(warm+vec3f(.26,.28,.34))*mix(.3,1.,open)+b.tint.rgb*.05*(1.-smoothstep(0.,.45,shadow));
  color=mix(sky,color,(1.-smoothstep(2.4,6.,length(hit.xz)))*step(dir.y,-.001));
  return vec4f(color,1.);
 }
`;

const status = document.querySelector('#edge-status'),
  grid = document.querySelector('#edge-grid');

function buildControls() {
  const radios = (container, name, choices, value, onChange, swatch = false) => {
    for (const [v, label, color] of choices) {
      const wrap = document.createElement('label'),
        input = document.createElement('input');
      wrap.className = swatch ? 'edge-swatch' : 'edge-choice';
      input.type = 'radio';
      input.name = name;
      input.value = String(v);
      input.checked = v === value;
      input.onchange = () => onChange(v);
      if (swatch) {
        wrap.style.setProperty('--swatch', color);
        wrap.title = label;
        input.setAttribute('aria-label', label);
        wrap.append(input);
      } else {
        const text = document.createElement('span');
        text.textContent = label;
        wrap.append(input, text);
      }
      container.append(wrap);
    }
  };
  radios(
    document.querySelector('#edge-colors'),
    'jelly-color',
    COLORS,
    state.slot,
    (v) => {
      state.slot = v;
    },
    true,
  );
  radios(document.querySelector('#edge-radius'), 'edge-radius', RADII, state.radius, (v) => {
    state.radius = v;
    rebuild();
  });
  radios(document.querySelector('#edge-mesh'), 'edge-mesh', MESHES, state.edgeSteps, (v) => {
    state.edgeSteps = v;
    rebuild();
  });
  radios(document.querySelector('#edge-zoom'), 'edge-zoom', ZOOMS, state.distance, (v) => {
    state.distance = v;
  });
  for (const key of ['wobble', 'spin']) {
    const input = document.querySelector('#edge-' + key);
    input.checked = state[key];
    input.onchange = () => (state[key] = input.checked);
  }
}

function buildCards() {
  return VARIANTS.map((variant, i) => {
    const card = document.createElement('figure'),
      canvas = document.createElement('canvas'),
      caption = document.createElement('figcaption');
    card.className = 'edge-card';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', variant.title + ': ' + variant.text);
    caption.innerHTML = `<span class="edge-number">${i + 1}</span><h2></h2><p></p>`;
    caption.querySelector('h2').textContent = variant.title;
    caption.querySelector('p').textContent = variant.text;
    card.append(canvas, caption);
    grid.append(card);
    return canvas;
  });
}

// Perspective camera orbiting the jelly; column-major matrix with WebGPU's 0..1 depth.
function camera(aspect) {
  const fov = (30 * Math.PI) / 180,
    distance = state.distance,
    target = [0, -0.06, 0],
    view = [
      Math.sin(state.azimuth) * Math.cos(state.pitch),
      Math.sin(state.pitch),
      Math.cos(state.azimuth) * Math.cos(state.pitch),
    ],
    eye = target.map((v, k) => v + view[k] * distance),
    forward = view.map((v) => -v),
    right = normalize(cross(forward, [0, 1, 0])),
    up = cross(right, forward),
    fy = 1 / Math.tan(fov / 2),
    near = 0.05,
    far = 40,
    a = far / (far - near),
    vp = new Float32Array(16);
  for (let k = 0; k < 3; k++) {
    vp[k * 4] = (right[k] * fy) / aspect;
    vp[k * 4 + 1] = up[k] * fy;
    vp[k * 4 + 2] = forward[k] * a;
    vp[k * 4 + 3] = forward[k];
  }
  vp[12] = (-dot(right, eye) * fy) / aspect;
  vp[13] = -dot(up, eye) * fy;
  vp[14] = -dot(forward, eye) * a - near * a;
  vp[15] = -dot(forward, eye);
  return { vp, eye, right, up, forward, lens: [aspect / fy, 1 / fy] };
}

// The lattice's rest nodes, swaying and squashing about the bottom face like a settling jelly.
function nodes(time) {
  const data = new Float32Array(320 * 4),
    sway = state.wobble ? 0.07 * Math.sin(time * 2.1) : 0,
    swayZ = state.wobble ? 0.045 * Math.sin(time * 1.7 + 1) : 0,
    squash = state.wobble ? 0.05 * Math.sin(time * 3.3) : 0;
  soft.rest.forEach(([x, y, z], i) => {
    const s = (y - FLOOR) / soft.WIDTH;
    data.set(
      [
        x * (1 + squash * 0.6) + sway * s * s,
        FLOOR + (y - FLOOR) * (1 - squash),
        z * (1 + squash * 0.6) + swayZ * s * s,
        state.slot,
      ],
      i * 4,
    );
  });
  return data;
}

let device, rebuild;
async function start() {
  if (!navigator.gpu) throw Error('Этот браузер не поддерживает WebGPU.');
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw Error('WebGPU недоступен: адаптер не найден.');
  device = await adapter.requestDevice();
  device.addEventListener('uncapturederror', (e) => console.error(e.error.message));
  const d = device,
    format = navigator.gpu.getPreferredCanvasFormat(),
    canvases = buildCards(),
    contexts = canvases.map((canvas) => {
      const context = canvas.getContext('webgpu');
      context.configure({ device: d, format, alphaMode: 'opaque' });
      return context;
    });
  const module = async (label, code) => {
    const m = d.createShaderModule({ label, code });
    const errors = (await m.getCompilationInfo()).messages.filter((x) => x.type === 'error');
    if (errors.length) throw Error(label + ': ' + errors.map((e) => e.message).join('\n'));
    return m;
  };
  const buffer = (size, usage) => d.createBuffer({ size, usage });
  const { STORAGE, UNIFORM, VERTEX, INDEX, COPY_DST } = GPUBufferUsage;
  const sceneBuffer = buffer(SCENE_FLOATS * 4, UNIFORM | COPY_DST),
    backdropBuffer = buffer(96, UNIFORM | COPY_DST),
    filmBuffer = buffer(16, UNIFORM | COPY_DST),
    nodeBuffer = buffer(320 * 16, STORAGE | COPY_DST),
    restBuffer = buffer(64 * 16, STORAGE | COPY_DST),
    bindBuffer = buffer(1350 * 48, STORAGE | COPY_DST),
    indexBuffer = buffer(6 * 14 * 14 * 6 * 4, INDEX | COPY_DST),
    deformed = buffer(6750 * 48, STORAGE | VERTEX);
  d.queue.writeBuffer(restBuffer, 0, new Float32Array(soft.rest.flatMap((p) => [...p, 0])));
  d.queue.writeBuffer(filmBuffer, 0, new Float32Array([0, 0, 1, 0]));
  const sampler = d.createSampler({ magFilter: 'linear', minFilter: 'linear' }),
    black = d.createTexture({
      size: [1, 1],
      format: 'rgba16float',
      usage: GPUTextureUsage.TEXTURE_BINDING,
    });
  const sceneLayout = d.createBindGroupLayout({
      entries: [
        {
          binding: 0,
          visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
          buffer: { type: 'uniform' },
        },
        { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
      ],
    }),
    skinLayout = d.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
      ],
    }),
    layout = d.createPipelineLayout({ bindGroupLayouts: [sceneLayout, skinLayout] }),
    sceneGroup = d.createBindGroup({
      layout: sceneLayout,
      entries: [
        { binding: 0, resource: { buffer: sceneBuffer } },
        { binding: 1, resource: { buffer: deformed } },
      ],
    });
  const [deform, finish, floor, base] = await Promise.all([
    module('Cofactor deformation', compute),
    module('Khronos PBR Neutral', post),
    module('Stone floor', backdrop),
    module('Jelly back faces', shared + skin),
  ]);
  const computePipeline = await d.createComputePipelineAsync({
      layout: 'auto',
      compute: { module: deform, entryPoint: 'deform' },
    }),
    computeGroup = d.createBindGroup({
      layout: computePipeline.getBindGroupLayout(0),
      entries: [nodeBuffer, restBuffer, bindBuffer, deformed].map((b, binding) => ({
        binding,
        resource: { buffer: b },
      })),
    });
  const depthStencil = (depthCompare, depthWriteEnabled) => ({
    format: 'depth32float',
    depthCompare,
    depthWriteEnabled,
  });
  const backPipeline = await d.createRenderPipelineAsync({
      layout,
      vertex: { module: base, entryPoint: 'softVS' },
      fragment: { module: base, entryPoint: 'backFS', targets: [{ format: 'rgba16float' }] },
      primitive: { cullMode: 'front' },
      depthStencil: depthStencil('greater', true),
    }),
    floorPipeline = (samples) =>
      d.createRenderPipelineAsync({
        layout: 'auto',
        vertex: { module: floor, entryPoint: 'backdropVS' },
        fragment: { module: floor, entryPoint: 'backdropFS', targets: [{ format: 'rgba16float' }] },
        depthStencil: depthStencil('always', false),
        multisample: { count: samples },
      }),
    [floorSingle, floorMulti] = await Promise.all([floorPipeline(1), floorPipeline(4)]),
    floorGroups = [floorSingle, floorMulti].map((p) =>
      d.createBindGroup({
        layout: p.getBindGroupLayout(0),
        entries: [{ binding: 0, resource: { buffer: backdropBuffer } }],
      }),
    ),
    postPipeline = await d.createRenderPipelineAsync({
      layout: 'auto',
      vertex: { module: finish, entryPoint: 'postVS' },
      fragment: { module: finish, entryPoint: 'postFS', targets: [{ format }] },
    });

  // Variant pipelines depend on the edge radius; the mesh on radius and grid spacing.
  let skins = [],
    generation = 0;
  rebuild = async () => {
    const current = ++generation,
      bindings = surfaceBindings(soft, { radius: state.radius, edgeSteps: state.edgeSteps });
    d.queue.writeBuffer(bindBuffer, 0, bindings.vertices);
    d.queue.writeBuffer(indexBuffer, 0, bindings.indices);
    const built = await Promise.all(
      VARIANTS.map(async (variant) => {
        const m = await module(variant.title, shared + skinVariant(variant, state.radius));
        return d.createRenderPipelineAsync({
          layout,
          vertex: { module: m, entryPoint: 'softVS' },
          fragment: { module: m, entryPoint: 'skinFS', targets: [{ format: 'rgba16float' }] },
          primitive: { cullMode: 'back' },
          depthStencil: depthStencil('less', true),
          multisample: { count: 4 },
        });
      }),
    );
    if (current === generation) skins = built;
  };
  await rebuild();

  let size = [0, 0],
    targets = null;
  const resize = () => {
    const ratio = Math.min(devicePixelRatio || 1, 2),
      w = Math.max(1, Math.round(canvases[0].clientWidth * ratio)),
      h = Math.max(1, Math.round(canvases[0].clientHeight * ratio));
    if (w === size[0] && h === size[1]) return;
    size = [w, h];
    for (const c of canvases) [c.width, c.height] = size;
    if (targets) for (const t of Object.values(targets)) t.destroy?.();
    const create = (format, samples = 1, extra = 0) =>
      d.createTexture({
        size,
        format,
        sampleCount: samples,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | extra,
      });
    targets = {
      behind: create('rgba16float', 1, GPUTextureUsage.TEXTURE_BINDING),
      exits: create('rgba16float', 1, GPUTextureUsage.TEXTURE_BINDING),
      hdr: create('rgba16float', 1, GPUTextureUsage.TEXTURE_BINDING),
      msaa: create('rgba16float', 4),
      depth: create('depth32float', 4),
      exitDepth: create('depth32float'),
    };
    targets.skinGroup = d.createBindGroup({
      layout: skinLayout,
      entries: [
        { binding: 0, resource: targets.behind.createView() },
        { binding: 1, resource: targets.exits.createView() },
        { binding: 2, resource: sampler },
      ],
    });
    // The back-face pass writes the exits texture, so it binds a stand-in there.
    targets.backGroup = d.createBindGroup({
      layout: skinLayout,
      entries: [
        { binding: 0, resource: targets.behind.createView() },
        { binding: 1, resource: black.createView() },
        { binding: 2, resource: sampler },
      ],
    });
    targets.postGroup = d.createBindGroup({
      layout: postPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: targets.hdr.createView() },
        { binding: 1, resource: sampler },
        { binding: 2, resource: black.createView() },
        { binding: 3, resource: { buffer: filmBuffer } },
      ],
    });
  };

  let last = performance.now(),
    time = 0;
  const frame = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    time += dt;
    if (state.spin && !dragging) state.azimuth += dt * 0.35;
    resize();
    const [w, h] = size,
      cam = camera(w / h),
      scene = new Float32Array(SCENE_FLOATS);
    scene.set(cam.vp);
    scene.set([...cam.eye, 1], 32);
    scene.set([-2, 12, 9, 1], 36);
    scene.set([w, h, time, 1], 52);
    // Keep the void fog far below the floor.
    scene[FINISH_OFFSET + 1] = -50;
    d.queue.writeBuffer(sceneBuffer, 0, scene);
    const tint = COLORS[state.slot][2].match(/\w\w/g).map((x) => (parseInt(x, 16) / 255) ** 2.2);
    d.queue.writeBuffer(
      backdropBuffer,
      0,
      new Float32Array([
        ...cam.eye,
        0,
        ...cam.right,
        0,
        ...cam.up,
        0,
        ...cam.forward,
        0,
        ...cam.lens,
        w,
        h,
        ...tint,
        0,
      ]),
    );
    d.queue.writeBuffer(nodeBuffer, 0, nodes(time));
    const encoder = d.createCommandEncoder(),
      computePass = encoder.beginComputePass();
    computePass.setPipeline(computePipeline);
    computePass.setBindGroup(0, computeGroup);
    computePass.dispatchWorkgroups(Math.ceil(1350 / 64));
    computePass.end();
    // What lies behind the jelly, for its refraction.
    const floorPass = encoder.beginRenderPass({
      colorAttachments: [{ view: targets.behind.createView(), loadOp: 'clear', storeOp: 'store' }],
      depthStencilAttachment: {
        view: targets.exitDepth.createView(),
        depthClearValue: 1,
        depthLoadOp: 'clear',
        depthStoreOp: 'discard',
      },
    });
    floorPass.setPipeline(floorSingle);
    floorPass.setBindGroup(0, floorGroups[0]);
    floorPass.draw(3);
    floorPass.end();
    // The farthest back faces: where a refracted ray leaves the gel.
    const backPass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: targets.exits.createView(),
          clearValue: { r: 0, g: 0, b: 0, a: 0 },
          loadOp: 'clear',
          storeOp: 'store',
        },
      ],
      depthStencilAttachment: {
        view: targets.exitDepth.createView(),
        depthClearValue: 0,
        depthLoadOp: 'clear',
        depthStoreOp: 'store',
      },
    });
    backPass.setPipeline(backPipeline);
    backPass.setBindGroup(0, sceneGroup);
    backPass.setBindGroup(1, targets.backGroup);
    backPass.setIndexBuffer(indexBuffer, 'uint32');
    backPass.drawIndexed(14 * 14 * 6 * 6);
    backPass.end();
    skins.forEach((pipeline, i) => {
      const pass = encoder.beginRenderPass({
        colorAttachments: [
          {
            view: targets.msaa.createView(),
            resolveTarget: targets.hdr.createView(),
            loadOp: 'clear',
            storeOp: 'discard',
          },
        ],
        depthStencilAttachment: {
          view: targets.depth.createView(),
          depthClearValue: 1,
          depthLoadOp: 'clear',
          depthStoreOp: 'discard',
        },
      });
      pass.setPipeline(floorMulti);
      pass.setBindGroup(0, floorGroups[1]);
      pass.draw(3);
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, sceneGroup);
      pass.setBindGroup(1, targets.skinGroup);
      pass.setIndexBuffer(indexBuffer, 'uint32');
      pass.drawIndexed(14 * 14 * 6 * 6);
      pass.end();
      const finishPass = encoder.beginRenderPass({
        colorAttachments: [
          {
            view: contexts[i].getCurrentTexture().createView(),
            loadOp: 'clear',
            storeOp: 'store',
          },
        ],
      });
      finishPass.setPipeline(postPipeline);
      finishPass.setBindGroup(0, targets.postGroup);
      finishPass.draw(3);
      finishPass.end();
    });
    d.queue.submit([encoder.finish()]);
    requestAnimationFrame(frame);
  };

  // Dragging any tile turns the camera in all of them.
  let dragging = null;
  grid.addEventListener('pointerdown', (e) => {
    if (e.target.tagName !== 'CANVAS') return;
    dragging = { x: e.clientX, y: e.clientY };
    e.target.setPointerCapture(e.pointerId);
  });
  grid.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    state.azimuth -= (e.clientX - dragging.x) * 0.01;
    state.pitch = Math.max(0.12, Math.min(1.35, state.pitch + (e.clientY - dragging.y) * 0.006));
    dragging = { x: e.clientX, y: e.clientY };
  });
  for (const type of ['pointerup', 'pointercancel'])
    grid.addEventListener(type, () => (dragging = null));

  status.textContent = '';
  status.hidden = true;
  requestAnimationFrame(frame);
}

buildControls();
start().catch((error) => {
  status.hidden = false;
  status.textContent = error.message;
  console.error(error);
});
