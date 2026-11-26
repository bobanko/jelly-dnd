import { box } from '../renderer/mesh.js';

const shader = /* wgsl */ `
struct Scene { vp: mat4x4f, floor: vec4f };
@group(0) @binding(0) var<uniform> scene: Scene;
@group(0) @binding(1) var atlas: texture_2d<f32>;
@group(0) @binding(2) var linear: sampler;
struct Surface {
  @builtin(position) clip: vec4f,
  @location(0) point: vec3f,
  @location(1) normal: vec3f,
  @location(2) uv: vec2f,
};
@vertex fn vs(@location(0) point: vec3f, @location(1) normal: vec3f,
              @location(2) uv: vec2f) -> Surface {
  return Surface(scene.vp * vec4f(point + vec3f(0.,scene.floor.x,0.),1.),point,normal,uv);
}
@fragment fn fs(o: Surface) -> @location(0) vec4f {
  let rock = textureSample(atlas,linear,o.uv).rgb;
  let n = normalize(o.normal);
  let key = max(0.,dot(n,normalize(vec3f(-.6,1.,.45))));
  let fill = max(0.,dot(n,normalize(vec3f(.8,.5,-.4))));
  let contact = length(max(abs(o.point.xz)-vec2f(.25),vec2f(0.)));
  let shadow = 1.-.68*exp(-contact*9.)*max(n.y,0.);
  let light = vec3f(.29,.32,.38)+key*vec3f(.92,.78,.59)+fill*.22;
  return vec4f(rock*light*shadow,1.);
}
`;

export async function createStoneStage(device, format, depthFormat, samples, existingAtlas) {
  const mesh = [];
  for (const x of [-0.5, 0.5]) {
    for (const z of [-0.5, 0.5]) {
      box(mesh, [x, -0.14, z], [0.97, 0.28, 0.97], [1, 1, 1], 0.04, 0, 3, { crisp: true });
    }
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
  const pipelines = new Map(
    await Promise.all(
      samples.map(async (count) => [
        count,
        await device.createRenderPipelineAsync({
          layout: 'auto',
          vertex: {
            module,
            entryPoint: 'vs',
            buffers: [
              {
                arrayStride: 48,
                attributes: [
                  { shaderLocation: 0, offset: 0, format: 'float32x3' },
                  { shaderLocation: 1, offset: 12, format: 'float32x3' },
                  { shaderLocation: 2, offset: 40, format: 'float32x2' },
                ],
              },
            ],
          },
          fragment: { module, entryPoint: 'fs', targets: [{ format }] },
          primitive: { cullMode: 'back' },
          depthStencil: { format: depthFormat, depthWriteEnabled: true, depthCompare: 'less' },
          multisample: { count },
        }),
      ]),
    ),
  );
  return {
    createView() {
      const buffer = device.createBuffer({
        size: 80,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      });
      const groups = new Map();
      for (const [count, pipeline] of pipelines) {
        groups.set(
          count,
          device.createBindGroup({
            layout: pipeline.getBindGroupLayout(0),
            entries: [
              { binding: 0, resource: { buffer } },
              { binding: 1, resource: atlas },
              { binding: 2, resource: sampler },
            ],
          }),
        );
      }
      return { buffer, groups };
    },
    update(view, vp, floorY) {
      device.queue.writeBuffer(view.buffer, 0, new Float32Array([...vp, floorY, 0, 0, 0]));
    },
    draw(pass, view, count) {
      pass.setPipeline(pipelines.get(count));
      pass.setBindGroup(0, view.groups.get(count));
      pass.setVertexBuffer(0, vertices);
      pass.draw(mesh.length / 12);
    },
  };
}
