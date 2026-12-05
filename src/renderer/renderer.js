import Levels from '../world/levels.js';
import {
  PORTAL_LIMIT,
  PORTAL_FLOATS,
  GOALS_OFFSET,
  TORCHES_OFFSET,
  BODY3_OFFSET,
  BODY4_OFFSET,
  BODY_SLOTS_OFFSET,
  FINISH_OFFSET,
  GOAL_SLOTS_OFFSET,
  SCENE_FLOATS,
  DEPTH_GLOW_OFFSET,
  REVEAL_OFFSET,
  FOG_OFFSET,
  KEYS_OFFSET,
  KEY_LIMIT,
  KEY_GLYPHS,
  LAVA_LIGHTS_OFFSET,
  MOOD_OFFSET,
  LAVA_SPARK_LIMIT,
  DUST_MOTES,
} from './layout.js';
import { dot, normalize, viewMatrix, cameraFrame } from './math.js';
import { jellyScale, landingLayout } from './assembly.js';
import { portalRing } from './geometry/mechanisms.js';
import {
  colliderLines,
  customShapeBindings,
  dashedLines,
  surfaceBindings,
} from './geometry/surfaces.js';
import { createNumeralAtlas } from '../demo/numeral-atlas.js';
import { shared } from './shaders/shared.js';
import { skin } from './shaders/skin.js';
import { compute } from './shaders/compute.js';
import { post, BLOOM_LEVELS, bloomShader, mipmapShader } from './shaders/post.js';
import { latticeShader, colliderShader } from './shaders/debug.js';
import { sceneMethods } from './scene.js';
import { propsMethods, PROP_FLOATS } from './props.js';
import { effectsMethods } from './effects.js';
import { hiddenFraction } from './see-through.js';
import { requestAdapter } from './support.js';
// Developer choices for the light from the depths, in linear HDR.
const DEPTH_GLOW_COLORS = {
  warm: [1, 0.3, 0.06],
  cold: [0.22, 0.55, 1],
  arcane: [0.68, 0.28, 1],
};
// Shared material atlases; `name` is the loading-screen label key.
const MATERIALS = [
  { name: 'textureStone', file: 'dungeon-stone-atlas.png' },
  { name: 'textureWood', file: 'crate-oak.png' },
  { name: 'textureBarrel', file: 'barrel-atlas.png' },
  { name: 'textureCrate', file: 'crate-atlas.png' },
];
// How dark a level looks: 1 for a Dark World map (theme "dark"), 0 for the usual dungeon.
const levelMood = (level) => (level.definition?.theme === 'dark' ? 1 : 0);
const smoothstep = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
// Collider kinds that are level masonry: cubes, floor tiles (also under belts), walls.
// A dim glow on a finish once its jelly stands on a neighbouring cell (full on an orthogonal
// one, fading out towards the diagonal), before goalCharge takes over on the plate itself.
const GOAL_NEAR_GLOW = 0.3;
const goalNearGlow = (level, goal, player) => {
  if (!player || (player.state && player.state !== 'alive') || player.kind === 'crate') return 0;
  const y = goal.y ?? level.world.heightAt(goal.x, goal.z) ?? 0;
  if (Math.abs((player.y || 0) - y) >= 0.6) return 0;
  return (
    GOAL_NEAR_GLOW * (1 - smoothstep(1.1, 1.55, Math.hypot(player.x - goal.x, player.z - goal.z)))
  );
};
const STONE_COLLIDERS = new Set(['block', 'floor', 'conveyor', 'wall']);
const SKIN_MATERIALS = ['jelly', 'plastic', 'metal', 'wood', 'stone', 'cmyk'];
const SKIN_SHAPES = ['cube', 'd20', 'd4', 'lego', 'meeple', 'pawn'];
class Renderer {
  constructor(canvas, soft) {
    this.canvas = canvas;
    // Reading the canvas rectangle every frame forced a layout pass after each HUD update,
    // so the size is cached until the canvas is resized.
    if (typeof ResizeObserver !== 'undefined') {
      this.sizeObserver = new ResizeObserver(() => (this.cssSize = null));
      this.sizeObserver.observe(canvas);
    }
    this.soft = soft;
    this.ready = false;
    this.error = null;
    this.mesh = false;
    this.grain = true;
    this.dust = true;
    this.grainStrength = 1;
    this.grainSize = 1;
    this.dustDensity = 1;
    // Decorative stone pillars under the level and the warm light far below them.
    this.pillars = true;
    this.underglow = true;
    // Jellies hidden behind masonry: 'halo' dissolves the stone in front, 'silhouette'
    // draws their tinted shape over it, 'outline' only the cube's edges, 'off' hides them.
    this.seeThrough = 'halo';
    this.revealAmounts = [];
    this.depthGlowColor = 'warm';
    this.depthGlowStrength = 1;
    this.dustSpeed = 1;
    this.playerSkin = { material: 'jelly', shape: 'cube' };
    this.customShapes = new Map();
    this.filmData = new Float32Array(4);
    this.frames = 0;
    this.errors = [];
  }
  async init() {
    this.onProgress?.(0.05, 'loadingGraphics');
    const adapter = await requestAdapter();
    const d = (this.device = await adapter.requestDevice());
    this.adapterInfo = adapter.info;
    // Shaders and textures load in parallel; progress combines both so it never moves back.
    const load = { shaders: 0, textures: 0, files: [] },
      report = () =>
        this.onProgress?.(
          0.1 + 0.45 * load.shaders + 0.35 * load.textures,
          load.shaders < 1 ? 'loadingShaders' : 'loadingTextures',
          load.files,
        );
    const materials = Promise.all(
      MATERIALS.map((material) =>
        this.loadMaterialTexture(material, (file) => {
          if (!load.files.includes(file)) load.files.push(file);
          const total = load.files.reduce((sum, f) => sum + (f.total || 1), 0),
            loaded = load.files.reduce((sum, f) => sum + (f.total ? f.loaded : f.done ? 1 : 0), 0);
          load.textures = load.files.length < MATERIALS.length ? 0 : loaded / total;
          report();
        }),
      ),
    );
    // Without a handler a failed download would reject unobserved while shaders compile.
    materials.catch(() => {});
    report();
    d.addEventListener('uncapturederror', (e) => {
      this.errors.push(e.error.message);
      console.error(e.error.message);
    });
    d.lost.then((info) => {
      this.ready = false;
      this.error = info.message || 'The connection to the graphics device was lost.';
      this.onFailure?.(this.error);
    });
    this.context = this.canvas.getContext('webgpu');
    this.format = navigator.gpu.getPreferredCanvasFormat();
    this.context.configure({ device: d, format: this.format, alphaMode: 'opaque' });
    const module = async (label, code) => {
      const m = d.createShaderModule({ label, code });
      const info = await m.getCompilationInfo();
      const errors = info.messages.filter((x) => x.type === 'error');
      if (errors.length) throw Error(label + ': ' + errors.map((e) => e.message).join('\n'));
      return m;
    };
    const main = await module('Dungeon and candy', shared + skin),
      deform = await module('Cofactor deformation', compute),
      finish = await module('Khronos PBR Neutral', post),
      lattice = await module('XPBD lattice overlay', latticeShader),
      collider = await module('Level collision overlay', colliderShader),
      bloom = await module('Bloom', bloomShader);
    this.uniform = this.buffer(
      new Float32Array(SCENE_FLOATS),
      GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    );
    const bindings = surfaceBindings(this.soft);
    this.bindingCount = bindings.count;
    this.bindBuffer = this.buffer(bindings.vertices, GPUBufferUsage.STORAGE);
    this.indexBuffer = this.buffer(bindings.indices, GPUBufferUsage.INDEX);
    this.indexCount = bindings.indices.length;
    this.nodes = this.buffer(
      new Float32Array(320 * 4),
      GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    );
    this.restNodes = this.buffer(
      new Float32Array(this.soft.rest.flatMap((p) => [...p, 0])),
      GPUBufferUsage.STORAGE,
    );
    this.deformed = d.createBuffer({
      size: 6750 * 64,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.VERTEX,
    });
    this.compute = d.createComputePipelineAsync({
      layout: 'auto',
      compute: { module: deform, entryPoint: 'deform' },
    });
    this.customCompute = d.createComputePipelineAsync({
      layout: 'auto',
      compute: { module: deform, entryPoint: 'deformCustom' },
    });
    this.sceneLayout = d.createBindGroupLayout({
      entries: [
        {
          binding: 0,
          visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
          buffer: { type: 'uniform' },
        },
        { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'depth' } },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'comparison' } },
        { binding: 4, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 5, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 6, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
        { binding: 7, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 8, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 9, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
        { binding: 10, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 11, visibility: GPUShaderStage.FRAGMENT, texture: {} },
      ],
    });
    this.skinLayout = d.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
      ],
    });
    const layout = d.createPipelineLayout({
      bindGroupLayouts: [this.sceneLayout, this.skinLayout],
    });
    const vertexBuffers = [
      {
        arrayStride: 48,
        attributes: [
          { shaderLocation: 0, offset: 0, format: 'float32x3' },
          { shaderLocation: 1, offset: 12, format: 'float32x3' },
          { shaderLocation: 2, offset: 24, format: 'float32x3' },
          { shaderLocation: 3, offset: 36, format: 'float32x3' },
        ],
      },
    ];
    const pipeline = (
      vertexEntry,
      fragmentEntry,
      cullMode = 'back',
      samples = 4,
      depthCompare = 'less',
      depthWrite = true,
      blend = undefined,
      buffers = [
        'solidVS',
        'portalHaloVS',
        'portalRingVS',
        'goalBeamVS',
        'goalGlowVS',
        'goalSealVS',
        'mistVS',
      ].includes(vertexEntry)
        ? vertexBuffers
        : [],
    ) =>
      d.createRenderPipelineAsync({
        layout,
        vertex: { module: main, entryPoint: vertexEntry, buffers },
        fragment: {
          module: main,
          entryPoint: fragmentEntry,
          targets: [{ format: 'rgba16float', blend }],
        },
        primitive: { topology: 'triangle-list', cullMode, frontFace: 'ccw' },
        depthStencil: { format: 'depth32float', depthWriteEnabled: depthWrite, depthCompare },
        multisample: { count: samples },
      });
    this.opaque = pipeline('solidVS', 'solidFS');
    this.remainsPipeline = pipeline('solidVS', 'remainsFS');
    const propBuffers = [
      ...vertexBuffers,
      {
        arrayStride: PROP_FLOATS * 4,
        stepMode: 'instance',
        attributes: [4, 5, 6, 7, 8].map((shaderLocation, k) => ({
          shaderLocation,
          offset: k * 16,
          format: 'float32x4',
        })),
      },
    ];
    this.propPipeline = pipeline(
      'propVS',
      'solidFS',
      'back',
      4,
      'less',
      true,
      undefined,
      propBuffers,
    );
    const assemblyBuffers = [
      ...vertexBuffers,
      { arrayStride: 16, attributes: [{ shaderLocation: 4, offset: 0, format: 'float32x4' }] },
    ];
    this.stonePipeline = pipeline(
      'assemblyVS',
      'stoneFS',
      'back',
      4,
      'less',
      true,
      undefined,
      assemblyBuffers,
    );
    this.assemblyOpaque = pipeline(
      'assemblyVS',
      'solidFS',
      'back',
      4,
      'less',
      true,
      undefined,
      assemblyBuffers,
    );
    this.skin = pipeline('softVS', 'skinFS');
    this.customCubeSkinPipeline = pipeline('softVS', 'customSkinFS');
    this.customShapeSkinPipeline = pipeline('softCustomVS', 'customSkinFS');
    this.back = pipeline('softVS', 'backFS', 'front', 1, 'greater');
    this.customBackPipeline = pipeline('softCustomVS', 'customBackFS', 'front', 1, 'greater');
    // Only where the jelly is behind something already drawn; never writes depth.
    const overlay = {
      color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
      alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' },
    };
    this.silhouettePipeline = pipeline(
      'softVS',
      'silhouetteFS',
      'back',
      4,
      'greater',
      false,
      overlay,
    );
    this.customSilhouettePipeline = pipeline(
      'softCustomVS',
      'silhouetteFS',
      'back',
      4,
      'greater',
      false,
      overlay,
    );
    this.outlinePipeline = pipeline('softVS', 'outlineFS', 'back', 4, 'greater', false, overlay);
    this.customOutlinePipeline = pipeline(
      'softCustomVS',
      'outlineFS',
      'back',
      4,
      'greater',
      false,
      overlay,
    );
    this.mistPipeline = pipeline('mistVS', 'mistFS', 'none', 4, 'less', false, overlay);
    this.effectPipeline = pipeline('solidVS', 'effectFS', 'back', 4, 'less', false, {
      color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
      alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
    });
    // Debris of a rigid player skin: opaque, in the skin's own material.
    this.chunkSolidPipeline = pipeline('solidVS', 'chunkSolidFS');
    // Jelly chunks: multiply the scene behind by the gel's transmission, then add its light.
    this.chunkTintPipeline = pipeline('solidVS', 'chunkTintFS', 'back', 4, 'less', false, {
      color: { srcFactor: 'zero', dstFactor: 'src', operation: 'add' },
      alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' },
    });
    this.chunkGlowPipeline = pipeline('solidVS', 'chunkGlowFS', 'back', 4, 'less', false, {
      color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
      alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' },
    });
    this.phasePipeline = pipeline(
      'assemblyVS',
      'phaseFS',
      'back',
      4,
      'less',
      false,
      {
        color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
        alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
      },
      assemblyBuffers,
    );
    const crystalBlend = {
      color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
      alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
    };
    this.crystalBackPipeline = pipeline(
      'propVS',
      'crystalFS',
      'front',
      4,
      'less',
      false,
      crystalBlend,
      propBuffers,
    );
    this.crystalPipeline = pipeline(
      'propVS',
      'crystalFS',
      'back',
      4,
      'less',
      false,
      crystalBlend,
      propBuffers,
    );
    const additive = {
      color: { srcFactor: 'src-alpha', dstFactor: 'one', operation: 'add' },
      alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
    };
    this.floorKeyPipeline = pipeline(
      'floorKeyVS',
      'floorKeyFS',
      'none',
      4,
      'less',
      false,
      additive,
    );
    this.floorKeyHiddenPipeline = pipeline(
      'floorKeyVS',
      'floorKeyHiddenFS',
      'none',
      4,
      'greater',
      false,
      additive,
    );
    this.runePipeline = pipeline('runeVS', 'runeFS', 'none', 4, 'less', false, additive, [
      vertexBuffers[0],
      {
        arrayStride: 48,
        stepMode: 'instance',
        attributes: [
          { shaderLocation: 4, offset: 0, format: 'float32x4' },
          { shaderLocation: 5, offset: 16, format: 'float32x4' },
          { shaderLocation: 6, offset: 32, format: 'float32x4' },
        ],
      },
    ]);
    this.runeData = new Float32Array(32 * 12);
    this.runeBuffer = d.createBuffer({
      size: this.runeData.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    this.beamPipeline = pipeline('beamVS', 'beamFS', 'none', 4, 'less', false, additive, [
      {
        arrayStride: 48,
        stepMode: 'instance',
        attributes: [
          { shaderLocation: 4, offset: 0, format: 'float32x4' },
          { shaderLocation: 5, offset: 16, format: 'float32x4' },
          { shaderLocation: 6, offset: 32, format: 'float32x4' },
        ],
      },
    ]);
    this.beamData = new Float32Array(24 * 12);
    this.beamBuffer = d.createBuffer({
      size: this.beamData.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    this.dustPipeline = pipeline('dustVS', 'dustFS', 'none', 4, 'less', false, additive, [
      {
        arrayStride: 16,
        stepMode: 'instance',
        attributes: [{ shaderLocation: 4, offset: 0, format: 'float32x4' }],
      },
    ]);
    this.dustData = new Float32Array(DUST_MOTES * 3 * 4);
    this.dustBuffer = d.createBuffer({
      size: this.dustData.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    this.portalHaloPipeline = pipeline(
      'portalHaloVS',
      'portalFXFS',
      'none',
      4,
      'less',
      false,
      additive,
    );
    this.portalRingPipeline = pipeline(
      'portalRingVS',
      'portalFXFS',
      'back',
      4,
      'less',
      false,
      additive,
    );
    this.goalBeamPipeline = pipeline(
      'goalBeamVS',
      'goalBeamFS',
      'none',
      4,
      'less',
      false,
      additive,
    );
    this.goalGlowPipeline = pipeline(
      'goalGlowVS',
      'portalFXFS',
      'none',
      4,
      'less',
      false,
      additive,
    );
    this.goalSealPipeline = pipeline(
      'goalSealVS',
      'goalSealFS',
      'none',
      4,
      'less',
      false,
      additive,
    );
    const glow = {
      color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
      alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' },
    };
    this.flamePipeline = pipeline('flameVS', 'flameFS', 'none', 4, 'less', false, glow, [
      vertexBuffers[0],
    ]);
    // Sparks over lava: emitters are instances, the flight is worked out in sparkVS.
    this.sparkPipeline = pipeline('sparkVS', 'sparkFS', 'none', 4, 'less', false, glow, [
      {
        arrayStride: 32,
        stepMode: 'instance',
        attributes: [
          { shaderLocation: 4, offset: 0, format: 'float32x4' },
          { shaderLocation: 5, offset: 16, format: 'float32x4' },
        ],
      },
    ]);
    this.sparkBuffer = d.createBuffer({
      size: LAVA_SPARK_LIMIT * 32,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    const ring = [];
    portalRing(ring, 0, 0, 0, [1, 1, 1]);
    this.portalRingCount = ring.length / 12;
    this.portalRingBuffer = this.buffer(new Float32Array(ring), GPUBufferUsage.VERTEX);
    const halo = [];
    for (const p of [
      [-1, 0, -1],
      [1, 0, 1],
      [1, 0, -1],
      [-1, 0, -1],
      [-1, 0, 1],
      [1, 0, 1],
    ])
      halo.push(...p, 0, 1, 0, 1, 1, 1, 0, 0, 0);
    this.portalHaloBuffer = this.buffer(new Float32Array(halo), GPUBufferUsage.VERTEX);
    this.shadow = d.createRenderPipelineAsync({
      layout: d.createPipelineLayout({ bindGroupLayouts: [this.sceneLayout] }),
      vertex: { module: main, entryPoint: 'shadowVS', buffers: vertexBuffers },
      primitive: { topology: 'triangle-list', cullMode: 'back' },
      depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less' },
    });
    this.assemblyShadow = d.createRenderPipelineAsync({
      layout: d.createPipelineLayout({ bindGroupLayouts: [this.sceneLayout] }),
      vertex: { module: main, entryPoint: 'assemblyShadowVS', buffers: assemblyBuffers },
      primitive: { topology: 'triangle-list', cullMode: 'back' },
      depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less' },
    });
    this.post = d.createRenderPipelineAsync({
      layout: 'auto',
      vertex: { module: finish, entryPoint: 'postVS' },
      fragment: { module: finish, entryPoint: 'postFS', targets: [{ format: this.format }] },
      primitive: { topology: 'triangle-list' },
    });
    this.filmUniform = this.buffer(this.filmData, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
    this.bloomLayout = d.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
      ],
    });
    const bloomLayout = d.createPipelineLayout({ bindGroupLayouts: [this.bloomLayout] });
    const bloomPipeline = (entryPoint, blend) =>
      d.createRenderPipelineAsync({
        layout: bloomLayout,
        vertex: { module: bloom, entryPoint: 'bloomVS' },
        fragment: { module: bloom, entryPoint, targets: [{ format: 'rgba16float', blend }] },
        primitive: { topology: 'triangle-list' },
      });
    this.bloomPrefilter = bloomPipeline('bloomPrefilterFS');
    this.bloomDown = bloomPipeline('bloomDownFS');
    this.bloomUp = bloomPipeline('bloomUpFS', {
      color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
      alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
    });
    this.latticePipeline = d.createRenderPipelineAsync({
      layout: 'auto',
      vertex: { module: lattice, entryPoint: 'latticeVS' },
      fragment: {
        module: lattice,
        entryPoint: 'latticeFS',
        targets: [
          {
            format: 'rgba16float',
            blend: {
              color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' },
              alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
            },
          },
        ],
      },
      primitive: { topology: 'line-list' },
      multisample: { count: 4 },
    });
    const edgeData = new Uint32Array(this.soft.edges.flatMap((e) => [e.a, e.b]));
    this.edgeCount = edgeData.length;
    this.edgeBuffer = this.buffer(edgeData, GPUBufferUsage.STORAGE);
    // Collider edges test against the scene depth without writing it: the solid pass draws
    // what is in view, the dashed pass what is hidden (object colliders only).
    const colliderPipeline = (entryPoint, depthCompare) =>
      d.createRenderPipelineAsync({
        layout: 'auto',
        vertex: {
          module: collider,
          entryPoint: 'colliderVS',
          buffers: [
            {
              arrayStride: 28,
              attributes: [
                { shaderLocation: 0, offset: 0, format: 'float32x3' },
                { shaderLocation: 1, offset: 12, format: 'float32x3' },
                { shaderLocation: 2, offset: 24, format: 'float32' },
              ],
            },
          ],
        },
        fragment: {
          module: collider,
          entryPoint,
          targets: [
            {
              format: 'rgba16float',
              blend: {
                color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' },
                alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
              },
            },
          ],
        },
        primitive: { topology: 'line-list' },
        depthStencil: { format: 'depth32float', depthWriteEnabled: false, depthCompare },
        multisample: { count: 4 },
      });
    this.colliderPipeline = colliderPipeline('colliderFS', 'less-equal');
    this.colliderHiddenPipeline = colliderPipeline('colliderHiddenFS', 'greater');
    // Pipelines compile on background threads: a slow driver compiler no longer
    // stalls the GPU process that also presents the page and its loading spinner.
    const pending = Object.keys(this).filter((key) => this[key] instanceof Promise);
    let compiled = 0;
    await Promise.all(
      pending.map(async (key) => {
        this[key] = await this[key];
        load.shaders = ++compiled / pending.length;
        report();
      }),
    );
    this.computeGroup = d.createBindGroup({
      layout: this.compute.getBindGroupLayout(0),
      entries: [this.nodes, this.restNodes, this.bindBuffer, this.deformed].map(
        (buffer, binding) => ({ binding, resource: { buffer } }),
      ),
    });
    this.customComputeSceneGroup = d.createBindGroup({
      layout: this.customCompute.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: this.nodes } }],
    });
    this.latticeGroup = d.createBindGroup({
      layout: this.latticePipeline.getBindGroupLayout(0),
      entries: [this.uniform, this.nodes, this.edgeBuffer].map((buffer, binding) => ({
        binding,
        resource: { buffer },
      })),
    });
    this.colliderGroup = d.createBindGroup({
      layout: this.colliderPipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: this.uniform } }],
    });
    this.colliderHiddenGroup = d.createBindGroup({
      layout: this.colliderHiddenPipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: this.uniform } }],
    });
    this.colliderBuffer = d.createBuffer({
      size: 256000,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    this.shadowTexture = d.createTexture({
      size: [1024, 1024],
      format: 'depth32float',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    this.sampler = d.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    this.compareSampler = d.createSampler({
      compare: 'less',
      magFilter: 'linear',
      minFilter: 'linear',
    });
    report();
    [this.stoneTexture, this.woodTexture, this.barrelTexture, this.crateTexture] = await materials;
    this.materialSampler = d.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
      mipmapFilter: 'linear',
      maxAnisotropy: 4,
    });
    this.keyAtlas = this.keyGlyphAtlas();
    this.numeralAtlas = createNumeralAtlas(d);
    this.dummyCustomVertex = d.createBuffer({ size: 80, usage: GPUBufferUsage.STORAGE });
    const materialEntries = [
      { binding: 8, resource: this.keyAtlas.createView() },
      { binding: 4, resource: this.stoneTexture.createView() },
      { binding: 5, resource: this.woodTexture.createView() },
      { binding: 6, resource: this.materialSampler },
      { binding: 7, resource: this.barrelTexture.createView() },
      { binding: 10, resource: this.numeralAtlas },
      { binding: 11, resource: this.crateTexture.createView() },
    ];
    this.sceneBaseEntries = [
      { binding: 0, resource: { buffer: this.uniform } },
      { binding: 1, resource: { buffer: this.deformed } },
      { binding: 2, resource: this.shadowTexture.createView() },
      { binding: 3, resource: this.compareSampler },
      ...materialEntries,
    ];
    this.sceneGroup = d.createBindGroup({
      layout: this.sceneLayout,
      entries: [
        ...this.sceneBaseEntries,
        { binding: 9, resource: { buffer: this.dummyCustomVertex } },
      ],
    });
    // A distinct unsampled depth texture avoids attachment/sampling hazards in the shadow pass.
    this.dummyShadow = d.createTexture({
      size: [1, 1],
      format: 'depth32float',
      usage: GPUTextureUsage.TEXTURE_BINDING,
    });
    this.shadowGroup = d.createBindGroup({
      layout: this.sceneLayout,
      entries: [
        { binding: 0, resource: { buffer: this.uniform } },
        { binding: 1, resource: { buffer: this.deformed } },
        { binding: 2, resource: this.dummyShadow.createView() },
        { binding: 3, resource: this.compareSampler },
        ...materialEntries,
        { binding: 9, resource: { buffer: this.dummyCustomVertex } },
      ],
    });
    this.staticBuffer = d.createBuffer({
      size: 4e6,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    this.phaseBuffer = d.createBuffer({
      size: 65536,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    this.phaseFaces = [];
    this.propBuffer = d.createBuffer({
      size: 2e6,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    this.bridgeBuffer = d.createBuffer({
      size: 1e6,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    this.effectBuffer = d.createBuffer({
      size: 4e6,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    this.decorationBuffer = d.createBuffer({
      size: 2e6,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    this.ready = true;
    this.onProgress?.(0.92, 'loadingScene', []);
    return this;
  }
  buffer(data, usage) {
    const b = this.device.createBuffer({
      size: Math.max(4, data.byteLength),
      usage,
      mappedAtCreation: true,
    });
    new Uint8Array(b.getMappedRange()).set(
      new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
    );
    b.unmap();
    return b;
  }
  // Streams the download so the loading screen can show each texture's progress.
  async loadMaterialTexture({ name, file }, onProgress) {
    const url = 'assets/materials/' + file,
      response = await fetch(url);
    if (!response.ok) throw Error('Cannot load material: ' + url);
    const status = { name, loaded: 0, total: Number(response.headers.get('content-length')) || 0 },
      chunks = [];
    onProgress(status);
    const reader = response.body.getReader();
    for (let chunk; !(chunk = await reader.read()).done;) {
      chunks.push(chunk.value);
      status.loaded += chunk.value.byteLength;
      onProgress(status);
    }
    status.done = true;
    onProgress(status);
    const bitmap = await createImageBitmap(new Blob(chunks)),
      { width, height } = bitmap,
      mipLevelCount = 1 + Math.floor(Math.log2(Math.max(width, height)));
    const texture = this.device.createTexture({
      label: url,
      size: [width, height],
      mipLevelCount,
      format: 'rgba8unorm-srgb',
      usage:
        GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.COPY_DST |
        GPUTextureUsage.RENDER_ATTACHMENT,
    });
    this.device.queue.copyExternalImageToTexture({ source: bitmap }, { texture }, [width, height]);
    bitmap.close();
    await this.generateMipmaps(texture);
    return texture;
  }
  // White key labels on black, 64 px cells, 8 per row (see KEY_GLYPHS and floorKeys).
  keyGlyphAtlas() {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 256;
    const g = canvas.getContext('2d');
    g.fillStyle = '#000';
    g.fillRect(0, 0, 512, 256);
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '700 42px Arial, sans-serif';
    // A bold arrow pointing up (the font's arrow is too thin when projected).
    g.beginPath();
    for (const [x, y] of [
      [32, 10],
      [52, 32],
      [39, 32],
      [39, 54],
      [25, 54],
      [25, 32],
      [12, 32],
    ])
      g.lineTo(x, y);
    g.fill();
    KEY_GLYPHS.forEach((label, i) => {
      if (i) g.fillText(label, (i % 8) * 64 + 32, Math.floor(i / 8) * 64 + 34);
    });
    const texture = this.device.createTexture({
      label: 'Floor key labels',
      size: [512, 256],
      format: 'rgba8unorm',
      usage:
        GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.COPY_DST |
        GPUTextureUsage.RENDER_ATTACHMENT,
    });
    this.device.queue.copyExternalImageToTexture({ source: canvas }, { texture }, [512, 256]);
    return texture;
  }
  // Each mip level is a bilinear half-size draw of the previous one, entirely on the GPU:
  // resizing a large atlas on the CPU blocked the page for hundreds of milliseconds.
  async generateMipmaps(texture) {
    const d = this.device;
    if (!this.mipmapper) {
      const module = d.createShaderModule({ label: 'Mipmaps', code: mipmapShader });
      this.mipmapper = {
        sampler: d.createSampler({ magFilter: 'linear', minFilter: 'linear' }),
        pipeline: d.createRenderPipelineAsync({
          layout: 'auto',
          vertex: { module, entryPoint: 'mipVS' },
          fragment: { module, entryPoint: 'mipFS', targets: [{ format: texture.format }] },
          primitive: { topology: 'triangle-list' },
        }),
      };
    }
    const pipeline = await this.mipmapper.pipeline,
      encoder = d.createCommandEncoder({ label: 'Mipmaps' });
    for (let mip = 1; mip < texture.mipLevelCount; mip++) {
      const pass = encoder.beginRenderPass({
        colorAttachments: [
          {
            view: texture.createView({ baseMipLevel: mip, mipLevelCount: 1 }),
            loadOp: 'clear',
            storeOp: 'store',
          },
        ],
      });
      pass.setPipeline(pipeline);
      pass.setBindGroup(
        0,
        d.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: [
            {
              binding: 0,
              resource: texture.createView({ baseMipLevel: mip - 1, mipLevelCount: 1 }),
            },
            { binding: 1, resource: this.mipmapper.sampler },
          ],
        }),
      );
      pass.draw(3);
      pass.end();
    }
    d.queue.submit([encoder.finish()]);
  }
  canvasSize() {
    if (this.cssSize) return this.cssSize;
    const rect = this.canvas.getBoundingClientRect(),
      size = { width: rect.width, height: rect.height };
    if (this.sizeObserver) this.cssSize = size;
    return size;
  }
  resize() {
    const rect = this.canvasSize(),
      width = Math.max(1, rect.width),
      height = Math.max(1, rect.height);
    const ratio = Math.min(devicePixelRatio || 1, 1.25, Math.sqrt(2e6 / (width * height))),
      w = Math.max(1, Math.round(width * ratio)),
      h = Math.max(1, Math.round(height * ratio));
    if (this.canvas.width === w && this.canvas.height === h && this.hdr) return;
    this.canvas.width = w;
    this.canvas.height = h;
    const d = this.device;
    for (const t of [
      this.hdr,
      this.background,
      this.msaa,
      this.depth,
      this.exitDepth,
      ...(this.exits || []),
      ...(this.bloomTextures || []),
    ])
      t?.destroy();
    const create = (format, sampleCount = 1, extra = 0) =>
      d.createTexture({
        size: [w, h],
        format,
        sampleCount,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | extra,
      });
    this.hdr = create('rgba16float', 1, GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC);
    this.background = create(
      'rgba16float',
      1,
      GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    );
    this.msaa = create('rgba16float', 4);
    this.depth = create('depth32float', 4);
    this.exitDepth = create('depth32float');
    this.exits = Array.from({ length: 5 }, () =>
      create('rgba16float', 1, GPUTextureUsage.TEXTURE_BINDING),
    );
    this.skinGroups = this.exits.map((t) =>
      d.createBindGroup({
        layout: this.skinLayout,
        entries: [
          { binding: 0, resource: this.background.createView() },
          { binding: 1, resource: t.createView() },
          { binding: 2, resource: this.sampler },
        ],
      }),
    );
    this.bloomTextures = [];
    for (let i = 0, bw = w >> 1, bh = h >> 1; i < BLOOM_LEVELS; i++) {
      bw = Math.max(1, bw >> 1);
      bh = Math.max(1, bh >> 1);
      this.bloomTextures.push(
        d.createTexture({
          size: [bw, bh],
          format: 'rgba16float',
          usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
        }),
      );
    }
    this.bloomViews = this.bloomTextures.map((t) => t.createView());
    const bloomGroup = (view) =>
      d.createBindGroup({
        layout: this.bloomLayout,
        entries: [
          { binding: 0, resource: view },
          { binding: 1, resource: this.sampler },
        ],
      });
    // Down pass i reads the previous level (the HDR scene for i=0); up pass i reads level i.
    this.bloomDownGroups = [this.hdr.createView(), ...this.bloomViews.slice(0, -1)].map(bloomGroup);
    this.bloomUpGroups = this.bloomViews.map(bloomGroup);
    this.postGroup = d.createBindGroup({
      layout: this.post.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: this.hdr.createView() },
        { binding: 1, resource: this.sampler },
        { binding: 2, resource: this.bloomViews[0] },
        { binding: 3, resource: { buffer: this.filmUniform } },
      ],
    });
  }
  encodeBloom(encoder) {
    const pass = (view, loadOp) =>
      encoder.beginRenderPass({
        colorAttachments: [
          { view, loadOp, clearValue: { r: 0, g: 0, b: 0, a: 1 }, storeOp: 'store' },
        ],
      });
    this.bloomViews.forEach((view, i) => {
      const p = pass(view, 'clear');
      p.setPipeline(i ? this.bloomDown : this.bloomPrefilter);
      p.setBindGroup(0, this.bloomDownGroups[i]);
      p.draw(3);
      p.end();
    });
    for (let i = this.bloomViews.length - 1; i > 0; i--) {
      const p = pass(this.bloomViews[i - 1], 'load');
      p.setPipeline(this.bloomUp);
      p.setBindGroup(0, this.bloomUpGroups[i]);
      p.draw(3);
      p.end();
    }
  }
  // Halo strength per jelly: rises once nearly all of its lattice is hidden behind stone.
  updateReveal(level, players, frame, dt, uniforms) {
    const fade = level.reducedMotion ? 1 : 1 - Math.exp(-Math.min(dt, 0.1) * 8);
    players.slice(0, 5).forEach((p, i) => {
      let target = 0;
      const body = level.soft.get(p);
      if (this.seeThrough === 'halo' && p.state !== 'dead' && this.occluders && body) {
        // Every third node is enough to tell partly from fully hidden.
        const points = body.positions.filter((_, n) => n % 3 === 0);
        target = smoothstep(0.55, 0.95, hiddenFraction(this.occluders, points, frame));
      }
      const amount = (this.revealAmounts[i] || 0) + (target - (this.revealAmounts[i] || 0)) * fade;
      this.revealAmounts[i] = amount < 0.002 ? 0 : amount;
      if (body) uniforms.set([...body.center, this.revealAmounts[i]], REVEAL_OFFSET + i * 4);
    });
  }
  render(level, players, camera, angle, time, scale, dt = 1 / 60) {
    if (!this.ready) return;
    this.resize();
    const d = this.device,
      w = this.canvas.width,
      h = this.canvas.height;
    const rect = this.canvasSize(),
      frame = (this.cameraState = cameraFrame(camera, angle, rect.width, rect.height, scale)),
      { vp, view, eye } = frame;
    const extent = level.definition?.size ?? 12,
      lightVP = viewMatrix(
        [(extent - 1) * 0.5, 0, (extent - 1) * 0.5],
        normalize([-0.45, 1, 0.35]),
        Math.max(18, extent + 4),
        Math.max(18, extent + 4),
      );
    if (this.bridgeKey === undefined) {
      this.buildScene(level);
      this.bridgeKey = 'static';
    }
    if (this.sparkVersion !== this.sceneVersion) {
      const sparks = this.lavaSparkData || new Float32Array(0);
      if (sparks.length) d.queue.writeBuffer(this.sparkBuffer, 0, sparks);
      this.sparkCount = sparks.length / 8;
      this.sparkVersion = this.sceneVersion;
    }
    const uniforms = new Float32Array(SCENE_FLOATS);
    uniforms.set(vp);
    uniforms.set(lightVP, 16);
    uniforms.set([...eye, frame.perspective ? 1 : 0], 32);
    uniforms.set([-2, 12, 9, 1], 36);
    uniforms[FINISH_OFFSET] = Math.max(0, Math.min(1, level.finishProgress || 0));
    uniforms[FINISH_OFFSET + 1] = this.fogBase ?? 0;
    uniforms[FINISH_OFFSET + 2] = level.assembly?.progress ?? 1;
    this.goalSealVisibility ??= 0;
    const sealTarget = level.finishProgress > 0 ? 1 : 0,
      sealFade = level.reducedMotion ? 1 : 1 - Math.exp(-Math.min(dt, 0.1) * 8);
    this.goalSealVisibility += (sealTarget - this.goalSealVisibility) * sealFade;
    if (Math.abs(sealTarget - this.goalSealVisibility) < 0.001)
      this.goalSealVisibility = sealTarget;
    uniforms[FINISH_OFFSET + 3] = this.goalSealVisibility;
    const dark = levelMood(level);
    uniforms[MOOD_OFFSET] = dark;
    uniforms.set(
      [
        // The light from the depths of a Dark World level is always arcane violet.
        ...(DEPTH_GLOW_COLORS[dark ? 'arcane' : this.depthGlowColor] || DEPTH_GLOW_COLORS.warm),
        this.underglow ? this.depthGlowStrength : 0,
      ],
      DEPTH_GLOW_OFFSET,
    );
    uniforms.set(this.fogArea || [0, 0, 0, 0], FOG_OFFSET);
    const keys = (level.floorKeys || []).slice(0, KEY_LIMIT);
    uniforms[KEYS_OFFSET] = keys.length;
    this.keyCount = keys.length;
    keys.forEach((k, i) =>
      uniforms.set(
        [k.x, k.y, k.z, k.alpha, Math.max(0, KEY_GLYPHS.indexOf(k.label)), k.slot, k.dx, k.dz],
        KEYS_OFFSET + 4 + i * 8,
      ),
    );
    this.updateReveal(level, players, frame, dt, uniforms);
    // Lava glow rises with the pools as the level assembles.
    const lava = this.lavaLights || [],
      lavaFade = level.assembly ? (level.assembly.progress ?? 1) ** 2 : 1;
    uniforms[LAVA_LIGHTS_OFFSET] = lavaFade > 0 ? lava.length : 0;
    lava.forEach(([x0, z0, x1, z1, y, strength], i) =>
      uniforms.set([x0, z0, x1, z1, y, strength * lavaFade], LAVA_LIGHTS_OFFSET + 4 + i * 8),
    );
    (level.world.torches || [])
      .slice(0, 8)
      .forEach((p, i) =>
        uniforms.set(
          [...Levels.torchFrame(p).light, level.torchLight?.[i] ?? 1],
          TORCHES_OFFSET + i * 4,
        ),
      );
    players.forEach((p, i) =>
      uniforms.set(
        [
          p.x,
          (p.y || 0) + 0.42,
          p.z,
          level.assembly || p.state === 'dead'
            ? 0
            : 4 + (level.world.heightAt(p.x, p.z, (p.y || 0) + 0.2, p) || 0),
        ],
        i === 4 ? BODY4_OFFSET : i === 3 ? BODY3_OFFSET : 40 + i * 4,
      ),
    );
    uniforms.set([w, h, time, this.dustSpeed], 52);
    this.updatePortalVisuals(level, players, dt);
    level.world.portals.slice(0, PORTAL_LIMIT).forEach((p, i) => {
      const state = this.portalStates[i],
        offset = 56 + i * PORTAL_FLOATS;
      uniforms.set([p.x, p.y ?? level.world.heightAt(p.x, p.z) ?? 0, p.z, state.charge], offset);
      uniforms.set([...Levels.portalColor(p.color).glow, state.offset], offset + 4);
      uniforms.set([state.active, state.phase, 0, 0], offset + 8);
    });
    this.goalGlowStrength ??= [];
    this.goalWinGlow ??= 0;
    const fade = level.reducedMotion ? 1 : 1 - Math.exp(-Math.min(dt, 0.1) * 8),
      celebrate = level.reducedMotion ? 1 : 1 - Math.exp(-Math.min(dt, 0.1) * 4);
    this.goalWinGlow += ((level.won ? 1 : 0) - this.goalWinGlow) * celebrate;
    level.goals.slice(0, 5).forEach((g, i) => {
      if (!g) return;
      const player = players.find((p, j) => (p.slot ?? j) === (g.slot ?? i)),
        target = Math.max(level.world.goalCharge(g, player), goalNearGlow(level, g, player));
      this.goalGlowStrength[i] =
        (this.goalGlowStrength[i] || 0) + (target - (this.goalGlowStrength[i] || 0)) * fade;
      uniforms.set(
        [g.x, g.y ?? level.world.heightAt(g.x, g.z) ?? 0, g.z, this.goalGlowStrength[i]],
        GOALS_OFFSET + i * 8,
      );
      uniforms.set(
        [
          ...[
            [0.45, 1, 0.08],
            [0.035, 0.17, 1],
            [1, 0.055, 0.025],
            [0.68, 0.12, 1],
            [1, 0.65, 0.025],
          ][g.slot ?? i],
          this.goalWinGlow,
        ],
        GOALS_OFFSET + 4 + i * 8,
      );
      uniforms[GOAL_SLOTS_OFFSET + i] = player ? (g.slot ?? i) : -1;
    });
    players.forEach((p, i) => (uniforms[BODY_SLOTS_OFFSET + i] = p.slot ?? i));
    const materialId = Math.max(0, SKIN_MATERIALS.indexOf(this.playerSkin.material));
    const shapeId = Math.max(0, SKIN_SHAPES.indexOf(this.playerSkin.shape));
    const customShape = shapeId > 0;
    const customMaterial = materialId > 0;
    const shapeEntry = customShape ? this.ensureCustomShape(this.playerSkin.shape) : null;
    uniforms[BODY_SLOTS_OFFSET + 5] = materialId;
    uniforms[BODY_SLOTS_OFFSET + 6] = shapeId;
    d.queue.writeBuffer(this.uniform, 0, uniforms);
    this.filmData.set([
      time,
      this.grain ? 0.045 * this.grainStrength : 0,
      1.35 * this.grainSize,
      dark,
    ]);
    d.queue.writeBuffer(this.filmUniform, 0, this.filmData);
    const nodes = new Float32Array(320 * 4);
    for (let i = 0; i < 5; i++) nodes[i * 256 + 3] = -1;
    const layout = landingLayout(level, players.length),
      landingCount = layout.count;
    players.forEach((p, i) => {
      const scale = jellyScale(level, i, layout.jellies + i, landingCount),
        body = level.soft.get(p),
        core = body.core;
      // Scale the lattice about its centre for summoning and portal warps.
      body.positions.forEach((q, j) =>
        nodes.set(
          p.state === 'dead' || scale < 0.01
            ? [q[0], -100, q[2], p.slot ?? i]
            : [
                core[0] + (q[0] - core[0]) * scale,
                core[1] + (q[1] - core[1]) * scale,
                core[2] + (q[2] - core[2]) * scale,
                p.slot ?? i,
              ],
          (i * 64 + j) * 4,
        ),
      );
    });
    d.queue.writeBuffer(this.nodes, 0, nodes);
    const assembling = !!level.assembly,
      bridgeDraw = this.bridges(level, layout),
      propCount = this.props(level, players, angle, time, dt),
      effectCount = this.effects(level.effects, view);
    this.updateRunes(level.effects, level);
    this.updateBeams(level);
    const encoder = d.createCommandEncoder();
    const computePass = encoder.beginComputePass();
    computePass.setPipeline(this.compute);
    computePass.setBindGroup(0, this.computeGroup);
    computePass.dispatchWorkgroups(Math.ceil((players.length * 1350) / 64));
    if (shapeEntry && players.length) {
      computePass.setPipeline(this.customCompute);
      computePass.setBindGroup(0, this.customComputeSceneGroup);
      computePass.setBindGroup(1, shapeEntry.computeGroup);
      computePass.dispatchWorkgroups(Math.ceil(shapeEntry.count / 64));
    }
    computePass.end();
    const shadowPass = encoder.beginRenderPass({
      colorAttachments: [],
      depthStencilAttachment: {
        view: this.shadowTexture.createView(),
        depthClearValue: 1,
        depthLoadOp: 'clear',
        depthStoreOp: 'store',
      },
    });
    // Only masonry casts shadows: tiny decor shadows are invisible, and half-buried pebbles
    // made this depth-only pass about 6 ms slower on an integrated Radeon.
    shadowPass.setPipeline(this.assemblyShadow);
    shadowPass.setBindGroup(0, this.shadowGroup);
    shadowPass.setVertexBuffer(0, this.staticBuffer);
    shadowPass.setVertexBuffer(1, this.assemblyBuffer);
    shadowPass.draw(this.stoneCount);
    if (bridgeDraw.opaqueCount) {
      shadowPass.setPipeline(this.shadow);
      shadowPass.setVertexBuffer(0, this.bridgeBuffer);
      shadowPass.draw(bridgeDraw.opaqueCount);
    }
    shadowPass.end();
    const opaque = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: this.msaa.createView(),
          resolveTarget: this.hdr.createView(),
          clearValue: { r: 0, g: 0, b: 0, a: 0 },
          loadOp: 'clear',
          storeOp: 'store',
        },
      ],
      depthStencilAttachment: {
        view: this.depth.createView(),
        depthClearValue: 1,
        depthLoadOp: 'clear',
        depthStoreOp: 'store',
      },
    });
    opaque.setBindGroup(0, this.sceneGroup);
    opaque.setBindGroup(1, this.skinGroups[0]);
    opaque.setVertexBuffer(0, this.staticBuffer);
    if (this.stoneCount) {
      opaque.setPipeline(this.stonePipeline);
      opaque.setVertexBuffer(1, this.assemblyBuffer);
      opaque.draw(this.stoneCount);
    }
    opaque.setPipeline(assembling ? this.assemblyOpaque : this.opaque);
    if (this.staticCount > this.stoneCount)
      opaque.draw(this.staticCount - this.stoneCount, 1, this.stoneCount);
    opaque.setPipeline(this.opaque);
    if (bridgeDraw.opaqueCount) {
      opaque.setVertexBuffer(0, this.bridgeBuffer);
      opaque.draw(bridgeDraw.opaqueCount);
    }
    // Before props: what is drawn later in front of the wall still covers the silhouette.
    if ((this.seeThrough === 'silhouette' || this.seeThrough === 'outline') && !assembling) {
      const cubeSeeThrough =
        this.seeThrough === 'outline' ? this.outlinePipeline : this.silhouettePipeline;
      const customSeeThrough =
        this.seeThrough === 'outline' ? this.customOutlinePipeline : this.customSilhouettePipeline;
      opaque.setPipeline(cubeSeeThrough);
      opaque.setIndexBuffer(this.indexBuffer, 'uint32');
      players.forEach((p, i) => {
        if (p.state === 'dead' || jellyScale(level, i, layout.jellies + i, landingCount) < 0.01)
          return;
        if (i === 0 && shapeEntry) {
          opaque.setPipeline(customSeeThrough);
          opaque.setBindGroup(0, shapeEntry.sceneGroup);
          opaque.draw(shapeEntry.count);
          opaque.setBindGroup(0, this.sceneGroup);
          opaque.setPipeline(cubeSeeThrough);
        } else opaque.drawIndexed(this.indexCount, 1, 0, 0, i);
      });
      opaque.setPipeline(this.opaque);
    }
    if (propCount) {
      opaque.setPipeline(this.propPipeline);
      opaque.setVertexBuffer(0, this.propBuffer);
      opaque.setVertexBuffer(1, this.propInstanceBuffer);
      for (const piece of this.propDraws) opaque.draw(piece.count, 1, piece.first, piece.instance);
      opaque.setPipeline(this.opaque);
    }
    opaque.setVertexBuffer(0, this.decorationBuffer);
    if (assembling && this.decorationCount) {
      // Goal pads, spike and button sockets, pressed buttons, belts and portal bases fly in
      // with their cubes.
      opaque.setPipeline(this.assemblyOpaque);
      opaque.setVertexBuffer(1, this.decorationAssembly);
      opaque.draw(this.decorationCount);
      opaque.setPipeline(this.opaque);
    } else if (this.decorationSettled) opaque.draw(this.decorationSettled);
    if (this.remainsCount) {
      opaque.setPipeline(this.remainsPipeline);
      opaque.setVertexBuffer(0, this.effectBuffer);
      opaque.draw(this.remainsCount);
    }
    if (this.solidChunkCount) {
      opaque.setPipeline(this.chunkSolidPipeline);
      opaque.setVertexBuffer(0, this.effectBuffer);
      opaque.draw(this.solidChunkCount, 1, this.remainsCount);
    }
    const torchCount = assembling ? 0 : Math.min(8, (level.world.torches || []).length);
    if (torchCount) {
      opaque.setPipeline(this.flamePipeline);
      opaque.setVertexBuffer(0, this.portalHaloBuffer);
      opaque.draw(6, torchCount);
    }
    if (!assembling && this.sparkCount) {
      opaque.setPipeline(this.sparkPipeline);
      opaque.setVertexBuffer(0, this.sparkBuffer);
      opaque.draw(6, this.sparkCount);
    }
    opaque.end();
    const layerPass = () =>
      encoder.beginRenderPass({
        colorAttachments: [
          {
            view: this.msaa.createView(),
            resolveTarget: this.hdr.createView(),
            loadOp: 'load',
            storeOp: 'store',
          },
        ],
        depthStencilAttachment: {
          view: this.depth.createView(),
          depthLoadOp: 'load',
          depthStoreOp: 'store',
        },
      });
    if (bridgeDraw.spectralCount) {
      const spectral = encoder.beginRenderPass({
        colorAttachments: [
          {
            view: this.msaa.createView(),
            resolveTarget: this.hdr.createView(),
            loadOp: 'load',
            storeOp: 'store',
          },
        ],
        depthStencilAttachment: {
          view: this.depth.createView(),
          depthLoadOp: 'load',
          depthStoreOp: 'store',
        },
      });
      spectral.setPipeline(this.effectPipeline);
      spectral.setBindGroup(0, this.sceneGroup);
      spectral.setBindGroup(1, this.skinGroups[0]);
      spectral.setVertexBuffer(0, this.bridgeBuffer);
      spectral.draw(bridgeDraw.spectralCount, 1, bridgeDraw.opaqueCount);
      spectral.end();
    }
    if (this.fogArea) {
      const mist = layerPass();
      mist.setPipeline(this.mistPipeline);
      mist.setBindGroup(0, this.sceneGroup);
      mist.setBindGroup(1, this.skinGroups[0]);
      mist.setVertexBuffer(0, this.portalHaloBuffer);
      mist.draw(6, 5);
      mist.end();
    }
    const order = players.flatMap((p, i) => {
      const scale = jellyScale(level, i, layout.jellies + i, landingCount);
      return p.state === 'dead' || scale < 0.01
        ? []
        : [{ kind: 'jelly', i, center: [p.x, (p.y || 0) + 0.42, p.z] }];
    });
    order.push(...this.crystalPieces);
    for (const face of this.phaseFaces)
      if (
        dot(
          face.normal,
          eye.map((v, k) => v - face.center[k]),
        ) > 0
      )
        order.push(face);
    order.sort((a, b) => dot(a.center, view) - dot(b.center, view));
    for (let layer = 0; layer < order.length; layer++) {
      if (order[layer].kind === 'crystal') {
        const glass = layerPass(),
          crystal = order[layer];
        glass.setBindGroup(0, this.sceneGroup);
        glass.setBindGroup(1, this.skinGroups[0]);
        glass.setVertexBuffer(0, this.propBuffer);
        glass.setVertexBuffer(1, this.propInstanceBuffer);
        glass.setPipeline(this.crystalBackPipeline);
        glass.draw(crystal.count, 1, crystal.first, crystal.instance);
        glass.setPipeline(this.crystalPipeline);
        glass.draw(crystal.count, 1, crystal.first, crystal.instance);
        if (layer === order.length - 1) this.drawEffects(glass, level, effectCount);
        glass.end();
        continue;
      }
      if (order[layer].kind === 'phase') {
        const glass = layerPass();
        glass.setPipeline(this.phasePipeline);
        glass.setBindGroup(0, this.sceneGroup);
        glass.setBindGroup(1, this.skinGroups[0]);
        glass.setVertexBuffer(0, this.phaseBuffer);
        glass.setVertexBuffer(1, this.phaseAssemblyBuffer);
        do {
          const face = order[layer];
          glass.draw(face.count, 1, face.first);
          layer++;
        } while (layer < order.length && order[layer].kind === 'phase');
        if (layer === order.length) this.drawEffects(glass, level, effectCount);
        layer--;
        glass.end();
        continue;
      }
      const i = order[layer].i;
      const isCustomPlayer = i === 0 && (customShape || customMaterial);
      const customLayer = i === 0 && shapeEntry;
      const layerGroup = customLayer ? shapeEntry.sceneGroup : this.sceneGroup;
      const opaqueCustom = customMaterial && this.playerSkin.material !== 'cmyk';
      if (!(isCustomPlayer && opaqueCustom)) {
        const backPass = encoder.beginRenderPass({
          colorAttachments: [
            {
              view: this.exits[i].createView(),
              clearValue: { r: 0, g: 0, b: 0, a: 0 },
              loadOp: 'clear',
              storeOp: 'store',
            },
          ],
          depthStencilAttachment: {
            view: this.exitDepth.createView(),
            depthClearValue: 0,
            depthLoadOp: 'clear',
            depthStoreOp: 'store',
          },
        });
        backPass.setPipeline(customLayer ? this.customBackPipeline : this.back);
        backPass.setBindGroup(0, layerGroup);
        backPass.setBindGroup(1, this.skinGroups[(i + 1) % 5]);
        if (customLayer) backPass.draw(shapeEntry.count);
        else {
          backPass.setIndexBuffer(this.indexBuffer, 'uint32');
          backPass.drawIndexed(this.indexCount, 1, 0, 0, i);
        }
        backPass.end();
        encoder.copyTextureToTexture({ texture: this.hdr }, { texture: this.background }, [w, h]);
      }
      const skin = layerPass();
      skin.setPipeline(
        !isCustomPlayer
          ? this.skin
          : customLayer
            ? this.customShapeSkinPipeline
            : this.customCubeSkinPipeline,
      );
      skin.setBindGroup(0, layerGroup);
      skin.setBindGroup(1, this.skinGroups[i]);
      if (customLayer) skin.draw(shapeEntry.count);
      else {
        skin.setIndexBuffer(this.indexBuffer, 'uint32');
        skin.drawIndexed(this.indexCount, 1, 0, 0, i);
      }
      if (layer === order.length - 1) this.drawEffects(skin, level, effectCount);
      skin.end();
    }
    if (
      !order.length &&
      (effectCount > this.remainsCount + (this.solidChunkCount || 0) ||
        this.beamCount ||
        (this.dust && this.dustCount) ||
        level.world.portals.length ||
        level.goals.length)
    ) {
      const effects = encoder.beginRenderPass({
        colorAttachments: [
          {
            view: this.msaa.createView(),
            resolveTarget: this.hdr.createView(),
            loadOp: 'load',
            storeOp: 'store',
          },
        ],
        depthStencilAttachment: {
          view: this.depth.createView(),
          depthLoadOp: 'load',
          depthStoreOp: 'store',
        },
      });
      this.drawEffects(effects, level, effectCount);
      effects.end();
    }
    if (this.mesh) {
      const lattice = encoder.beginRenderPass({
        colorAttachments: [
          {
            view: this.msaa.createView(),
            resolveTarget: this.hdr.createView(),
            loadOp: 'load',
            storeOp: 'store',
          },
        ],
      });
      lattice.setPipeline(this.latticePipeline);
      if (shapeEntry && players.length) {
        lattice.setBindGroup(0, shapeEntry.latticeGroup);
        lattice.draw(shapeEntry.edgeCount, 1, 0, 0);
        if (players.length > 1) {
          lattice.setBindGroup(0, this.latticeGroup);
          lattice.draw(this.edgeCount, players.length - 1, 0, 1);
        }
      } else {
        lattice.setBindGroup(0, this.latticeGroup);
        lattice.draw(this.edgeCount, players.length);
      }
      lattice.end();
    }
    if (this.colliders || this.objectColliders) {
      // Level colliders are the masonry only; everything else is the object overlay. The
      // masonry hides behind whatever stands in front of it; objects stay visible through
      // the walls, dashed where hidden, so their depth still reads.
      const stone = (box) => STONE_COLLIDERS.has(box.kind),
        boxes = level.world.debugBoxes(),
        levelLines = colliderLines(this.colliders ? boxes.filter(stone) : []),
        objectLines = colliderLines(
          this.objectColliders
            ? [...boxes.filter((box) => !stone(box)), ...level.world.interactiveDebugBoxes()]
            : [],
        ),
        levelCount = levelLines.length / 6,
        objectCount = objectLines.length / 6,
        lines = new Float32Array(levelLines.length + objectLines.length);
      lines.set(levelLines);
      lines.set(objectLines, levelLines.length);
      const data = dashedLines(lines);
      if (data.byteLength > this.colliderBuffer.size) {
        this.colliderBuffer.destroy();
        this.colliderBuffer = d.createBuffer({
          size: Math.ceil(data.byteLength / 65536) * 65536,
          usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
        });
      }
      d.queue.writeBuffer(this.colliderBuffer, 0, data);
      const debug = encoder.beginRenderPass({
        colorAttachments: [
          {
            view: this.msaa.createView(),
            resolveTarget: this.hdr.createView(),
            loadOp: 'load',
            storeOp: 'store',
          },
        ],
        depthStencilAttachment: {
          view: this.depth.createView(),
          depthLoadOp: 'load',
          depthStoreOp: 'store',
        },
      });
      debug.setVertexBuffer(0, this.colliderBuffer);
      if (objectCount) {
        debug.setPipeline(this.colliderHiddenPipeline);
        debug.setBindGroup(0, this.colliderHiddenGroup);
        debug.draw(objectCount, 1, levelCount);
      }
      debug.setPipeline(this.colliderPipeline);
      debug.setBindGroup(0, this.colliderGroup);
      debug.draw(levelCount + objectCount);
      debug.end();
    }
    this.encodeBloom(encoder);
    const finish = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: this.context.getCurrentTexture().createView(),
          loadOp: 'clear',
          storeOp: 'store',
          clearValue: { r: 0, g: 0, b: 0, a: 1 },
        },
      ],
    });
    finish.setPipeline(this.post);
    finish.setBindGroup(0, this.postGroup);
    finish.draw(3);
    finish.end();
    d.queue.submit([encoder.finish()]);
    this.frames++;
  }
  // Developer panel: picks one of MODEL_STYLES[model]; props rebuild on the next frame.
  setModelStyle(model, style) {
    this.modelStyles = { ...this.modelStyles, [model]: style };
  }
  setPlayerSkin({ material, shape } = {}) {
    if (material) this.playerSkin.material = SKIN_MATERIALS.includes(material) ? material : 'jelly';
    if (shape) this.playerSkin.shape = SKIN_SHAPES.includes(shape) ? shape : 'cube';
  }
  ensureCustomShape(shape) {
    if (this.customShapes.has(shape)) return this.customShapes.get(shape);
    const { vertices, restNodes, count } = customShapeBindings(shape);
    const spec = this.soft.shapeSpec(shape);
    const binds = this.buffer(vertices, GPUBufferUsage.STORAGE);
    const restBuffer = this.buffer(restNodes, GPUBufferUsage.STORAGE);
    const deformed = this.device.createBuffer({
      size: Math.max(80, count * 80),
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.VERTEX,
    });
    const computeGroup = this.device.createBindGroup({
      layout: this.customCompute.getBindGroupLayout(1),
      entries: [
        { binding: 0, resource: { buffer: binds } },
        { binding: 1, resource: { buffer: deformed } },
        { binding: 2, resource: { buffer: restBuffer } },
      ],
    });
    const edgeData = new Uint32Array(spec.edges.flatMap((e) => [e.a, e.b]));
    const edgeCount = edgeData.length;
    const edgeBuffer = this.buffer(edgeData, GPUBufferUsage.STORAGE);
    const latticeGroup = this.device.createBindGroup({
      layout: this.latticePipeline.getBindGroupLayout(0),
      entries: [this.uniform, this.nodes, edgeBuffer].map((buffer, binding) => ({
        binding,
        resource: { buffer },
      })),
    });
    const sceneGroup = this.device.createBindGroup({
      layout: this.sceneLayout,
      entries: [...this.sceneBaseEntries, { binding: 9, resource: { buffer: deformed } }],
    });
    const entry = {
      count,
      binds,
      restBuffer,
      deformed,
      computeGroup,
      sceneGroup,
      edgeBuffer,
      edgeCount,
      latticeGroup,
    };
    this.customShapes.set(shape, entry);
    return entry;
  }
}
Object.assign(Renderer.prototype, sceneMethods, propsMethods, effectsMethods);
export { Renderer };
