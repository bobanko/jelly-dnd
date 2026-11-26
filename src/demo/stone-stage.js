import { normalize, viewMatrix } from '../renderer/math.js';
import { box, mossAt } from '../renderer/mesh.js';
import { torchDecor } from '../renderer/geometry/decor.js';
import { SCENE_FLOATS, FINISH_OFFSET, TORCHES_OFFSET } from '../renderer/layout.js';
import { shared } from '../renderer/shaders/shared.js';
import { torchFrame } from '../world/levels.js';

const torch = { x: -0.5, y: 1.5, z: -0.5, face: 'south' };
const modelTile = [0.5, 0.5];
const flame = torchFrame(torch).light;
const shader =
  shared +
  /* wgsl */ `
@vertex fn stageVS(@location(0) p:vec3f,@location(1) n:vec3f,
                   @location(2) color:vec3f,@location(3) material:vec3f)->Out {
  return solid(p,n,color,material);
}
@fragment fn fixtureFS(o:Out)->@location(0) vec4f {
  let lit = dungeonLight(o.world,normalize(o.normal),o.normal.y,1.);
  return vec4f(select(o.color*lit.light,o.color,o.material>31.5),1.);
}
`;

export async function createStoneStage(device, format, depthFormat, samples, existingAtlas) {
  const mesh = [];
  for (const x of [-0.5, 0.5]) {
    for (const z of [-0.5, 0.5]) {
      box(mesh, [x, -0.14, z], [0.97, 0.28, 0.97], [0.285, 0.242, 0.195], 0.06, 0, 3, {
        crisp: true,
        detail: mossAt,
      });
    }
  }
  for (const y of [0.375, 1.125]) {
    box(mesh, [-0.5, y, -0.5], [0.84, 0.75, 0.84], [0.22, 0.19, 0.16], 0.06, 0, 3, {
      crisp: true,
      detail: mossAt,
    });
  }
  const stoneCount = mesh.length / 12;
  torchDecor(mesh, torch);
  const fixtureCount = mesh.length / 12 - stoneCount;
  const flameStart = mesh.length / 12;
  for (const [x, z] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, -1],
    [1, 1],
    [-1, 1],
  ]) {
    mesh.push(x, 0, z, 0, 0, 0, 0, 0, 0, 0, 0, 0);
  }
  const vertices = device.createBuffer({
    size: mesh.length * 4,
    usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(vertices, 0, new Float32Array(mesh));
  let atlas = existingAtlas;
  if (!atlas) {
    const response = await fetch(
      new URL('../../assets/materials/dungeon-stone-atlas.png', import.meta.url),
    );
    if (!response.ok) throw Error('Не удалось загрузить текстуру камня.');
    const bitmap = await createImageBitmap(await response.blob());
    const size = [bitmap.width, bitmap.height];
    const texture = device.createTexture({
      size,
      format: 'rgba8unorm-srgb',
      usage:
        GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.COPY_DST |
        GPUTextureUsage.RENDER_ATTACHMENT,
    });
    device.queue.copyExternalImageToTexture({ source: bitmap }, { texture }, size);
    bitmap.close();
    atlas = texture.createView();
  }
  const sampler = device.createSampler({ minFilter: 'linear', magFilter: 'linear' });
  const module = device.createShaderModule({ code: shader });
  const lightVP = viewMatrix([0, 0, 0], normalize([-0.45, 1, 0.35]), 18, 18);
  const shadowTexture = device.createTexture({
    size: [1024, 1024],
    format: 'depth32float',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT,
  });
  const shadow = shadowTexture.createView();
  const shadowPipeline = await device.createRenderPipelineAsync({
    layout: 'auto',
    vertex: {
      module,
      entryPoint: 'shadowVS',
      buffers: [
        { arrayStride: 48, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] },
      ],
    },
    depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less' },
  });
  const shadowUniform = device.createBuffer({
    size: SCENE_FLOATS * 4,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(shadowUniform, 64, lightVP);
  const shadowGroup = device.createBindGroup({
    layout: shadowPipeline.getBindGroupLayout(0),
    entries: [{ binding: 0, resource: { buffer: shadowUniform } }],
  });
  const encoder = device.createCommandEncoder();
  const pass = encoder.beginRenderPass({
    colorAttachments: [],
    depthStencilAttachment: {
      view: shadow,
      depthClearValue: 1,
      depthLoadOp: 'clear',
      depthStoreOp: 'store',
    },
  });
  pass.setPipeline(shadowPipeline);
  pass.setBindGroup(0, shadowGroup);
  pass.setVertexBuffer(0, vertices);
  pass.draw(stoneCount + fixtureCount);
  pass.end();
  device.queue.submit([encoder.finish()]);
  const comparison = device.createSampler({ compare: 'less-equal' });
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
  const pipelines = new Map(
    await Promise.all(
      samples.map(async (count) => {
        const parts = await Promise.all(
          ['stoneFS', 'fixtureFS', 'flameFS'].map((entryPoint) => {
            const fire = entryPoint === 'flameFS';
            const target = { format };
            if (fire)
              target.blend = {
                color: { srcFactor: 'one', dstFactor: 'one' },
                alpha: { srcFactor: 'zero', dstFactor: 'one' },
              };
            return device.createRenderPipelineAsync({
              layout: 'auto',
              vertex: {
                module,
                entryPoint: fire ? 'flameVS' : 'stageVS',
                buffers: fire
                  ? [{ ...vertexBuffers[0], attributes: vertexBuffers[0].attributes.slice(0, 1) }]
                  : vertexBuffers,
              },
              fragment: { module, entryPoint, targets: [target] },
              primitive: { cullMode: fire ? 'none' : 'back' },
              depthStencil: { format: depthFormat, depthWriteEnabled: !fire, depthCompare: 'less' },
              multisample: { count },
            });
          }),
        );
        return [count, parts];
      }),
    ),
  );
  return {
    createView() {
      const buffer = device.createBuffer({
        size: SCENE_FLOATS * 4,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      });
      const groups = new Map();
      for (const [count, parts] of pipelines) {
        groups.set(
          count,
          parts.map((pipeline, i) => {
            const entries = [{ binding: 0, resource: { buffer } }];
            if (i < 2)
              entries.push({ binding: 2, resource: shadow }, { binding: 3, resource: comparison });
            if (i === 0)
              entries.push({ binding: 4, resource: atlas }, { binding: 6, resource: sampler });
            return device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries });
          }),
        );
      }
      return { buffer, groups, uniforms: new Float32Array(SCENE_FLOATS) };
    },
    update(view, vp, floorY, eye, time) {
      const data = view.uniforms;
      data.set(vp);
      data.set(lightVP, 16);
      // Both demos render the model around their local origin. Place the stage
      // relative to the free corner tile diagonally opposite the column.
      const [x, z] = modelTile;
      for (let i = 0; i < 4; i++) {
        data[12 + i] += vp[4 + i] * floorY - vp[i] * x - vp[8 + i] * z;
      }
      data.set([eye[0] + x, eye[1] - floorY, eye[2] + z, 1], 32);
      data.set([-2, 12, 9, 1], 36);
      data[54] = time;
      data[FINISH_OFFSET + 2] = 1;
      data.set([...flame, 1], TORCHES_OFFSET);
      device.queue.writeBuffer(view.buffer, 0, data);
    },
    draw(pass, view, count) {
      pass.setVertexBuffer(0, vertices);
      const ranges = [
        [stoneCount, 0],
        [fixtureCount, stoneCount],
        [6, flameStart],
      ];
      for (const [i, pipeline] of pipelines.get(count).entries()) {
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, view.groups.get(count)[i]);
        pass.draw(ranges[i][0], 1, ranges[i][1]);
      }
    },
  };
}
