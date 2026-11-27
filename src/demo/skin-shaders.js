// The gallery shares one orthographic studio and one material shader across all eight views.
export const skinStudio = /* wgsl */ `
struct Studio {
  vp: mat4x4f,
  view: vec4f,    // object to camera, material index
  right: vec4f,   // camera axes and half extents of the viewport
  up: vec4f,
  tint: vec4f,    // linear character colour, reference die flag
  motion: vec4f,  // sway X/Z, squash, height of the contact plane
  tile: vec4f,    // pixel width/height, skull scale, skull height
};
@group(0) @binding(0) var<uniform> s: Studio;
@group(1) @binding(0) var oak: texture_2d<f32>;
@group(1) @binding(1) var stone: texture_2d<f32>;
@group(1) @binding(2) var numerals: texture_2d<f32>;
@group(1) @binding(3) var surfaceSampler: sampler;
@group(2) @binding(0) var interior: texture_2d<f32>;
@group(2) @binding(1) var interiorSampler: sampler;

struct Surface {
  @builtin(position) clip: vec4f,
  @location(0) local: vec3f,
  @location(1) normal: vec3f,
  @location(2) color: vec3f,
  @location(3) @interpolate(flat) region: u32,
  @location(4) disk: vec2f,
};

@vertex fn surfaceVS(@location(0) point: vec3f, @location(1) normal: vec3f,
                      @location(2) color: vec3f, @location(3) region: f32,
                      @location(4) disk: vec2f) -> Surface {
  var local = point;
  if (region == 2.) {
    local = local * s.tile.z + vec3f(0., s.tile.w, 0.);
  }
  let height = local.y - s.motion.w;
  let swell = 1. + s.motion.z * .55;
  let shear = s.motion.xy * height * height;
  let world = vec3f(local.x * swell + shear.x, s.motion.w + height * (1. - s.motion.z),
                    local.z * swell + shear.y);
  let nxz = normal.xz / swell;
  let ny = (normal.y - dot(nxz, s.motion.xy * 2. * height)) / (1. - s.motion.z);
  var o: Surface;
  o.clip = s.vp * vec4f(world, 1.);
  o.normal = vec3f(nxz.x, ny, nxz.y);
  o.local = local;
  o.color = color;
  o.disk = disk;
  o.region = u32(region + .5);
  return o;
}

const KEY = vec3f(-.48,.77,.42);
const FILL = vec3f(.79,.35,-.5);
const WARM = vec3f(1.,.88,.71);
const COOL = vec3f(.68,.82,1.);
fn diffuse(n: vec3f) -> vec3f {
  return vec3f(.22 + .12 * n.y) + .82 * WARM * max(dot(n,KEY),0.)
         + .48 * COOL * max(dot(n,FILL),0.);
}

// Broad light panels and the dark studio between them are visible in the polished surfaces.
fn environment(r: vec3f) -> vec3f {
  let sky = mix(vec3f(.059,.064,.074), vec3f(.28,.38,.50), smoothstep(-.35,.8,r.y));
  let softbox = smoothstep(.06,.23,r.x + .76*r.y) * (1.-smoothstep(.55,.73,r.x + .76*r.y))
                * smoothstep(-.4,.42,r.z);
  let strip = exp(-18.*abs(r.z - .49*r.y + .30))*smoothstep(-.62,.2,r.x);
  return sky + softbox*vec3f(.96,.80,.65) + strip*vec3f(.82,1.04,1.35);
}

fn glint(n: vec3f, power: f32) -> f32 {
  return pow(max(dot(n,normalize(KEY+s.view.xyz)),0.),power);
}

fn woodGrain(p: vec3f, weight: vec3f) -> vec3f {
  let a = textureSampleLevel(oak,surfaceSampler,p.zy*vec2f(.61,.74)+vec2f(.46,.49),0.).rgb;
  let b = textureSampleLevel(oak,surfaceSampler,p.zx*vec2f(.6,.79)+vec2f(.52,.49),0.).rgb;
  let c = textureSampleLevel(oak,surfaceSampler,p.yx*vec2f(.65,.8)+vec2f(.45,.47),0.).rgb;
  return a*weight.x + b*weight.y + c*weight.z;
}
fn stoneGrain(p: vec3f, weight: vec3f) -> vec3f {
  // Three slabs from the game's 4x4 atlas. Keep the chipped margin around each cube face.
  let uv = clamp(p + .5, vec3f(.012), vec3f(.988));
  let a = textureSampleLevel(stone,surfaceSampler,(vec2f(0.,2.)+uv.zy)*.25,0.).rgb;
  let b = textureSampleLevel(stone,surfaceSampler,(vec2f(2.,1.)+uv.xz)*.25,0.).rgb;
  let c = textureSampleLevel(stone,surfaceSampler,(vec2f(1.,0.)+uv.xy)*.25,0.).rgb;
  return a*weight.x + b*weight.y + c*weight.z;
}

fn pipShade(bowl: vec3f, rim: f32, reflectance: vec3f) -> vec3f {
  let paint = select(select(s.tint.rgb, mix(vec3f(.03,.03,.04), s.tint.rgb, .6), s.view.w > 4.5), vec3f(.94,.92,.82), s.tint.w > .5);
  return paint*(.12+diffuse(bowl)*.94)*rim + reflectance*.025 + WARM*glint(bowl,68.)*.29;
}

fn numeralAtlasUV(index: u32, cellUV: vec2f) -> vec2f {
  let col = f32(index % 5u);
  let row = f32(index / 5u);
  let clamped = clamp(cellUV, vec2f(.005), vec2f(.995));
  return (vec2f(col, row) + clamped) / vec2f(5., 4.);
}

@fragment fn solidFS(o: Surface) -> @location(0) vec4f {
  let diskDeriv = max(length(dpdx(o.disk)), length(dpdy(o.disk)));
  let n = normalize(o.normal);
  let lighting = diffuse(n);
  if (o.region == 2u) { return vec4f(o.color * lighting,1.); }
  let reflectance = environment(normalize(reflect(-s.view.xyz,n) + o.local*.41));
  let grazing = pow(1.-clamp(dot(n,s.view.xyz),0.,1.),3.);
  if (o.region == 1u) {
    // A shallow concave well with a narrow rim makes the coloured inlay catch the light.
    let axis = select(vec3f(0.,1.,0.),vec3f(0.,0.,1.),abs(n.y)>.9);
    let right = normalize(cross(axis,n));
    let up = cross(n,right);
    let radius = length(o.disk);
    let bowl = normalize(n - (o.disk.x*right + o.disk.y*up)*2.3*(1.-radius*radius));
    let rim = .60+.4*smoothstep(.005,.14,1.-radius);
    return vec4f(pipShade(bowl, rim, reflectance),1.);
  }
  let mat = s.view.w;
  var color: vec3f;
  if (mat < .5) {
    // Refract the second render of the skull and the floor through the front face.
    let inside = refract(-s.view.xyz,n,1./1.38);
    let rayOffset = vec2f(dot(inside,s.right.xyz)/s.right.w,-dot(inside,s.up.xyz)/s.up.w);
    let uv = clamp(o.clip.xy/s.tile.xy + rayOffset*.064,vec2f(.001),vec2f(.999));
    let background = textureSampleLevel(interior,interiorSampler,uv,0.).rgb;
    let tint = pow(s.tint.rgb / max(max(s.tint.r,s.tint.g),s.tint.b),vec3f(1.65));
    let transmission = (.38+.56*tint)*(1.-.48*grazing);
    color = background*transmission + tint*(.058+.115*lighting+.24*grazing);
    color = mix(color,reflectance,.045+.43*grazing) + WARM*glint(n,155.)*.76;
  } else if (mat < 1.5) {
    // White dielectric with a broad plastic lobe and a narrow clear surface reflection.
    color = vec3f(.88,.89,.86)*lighting + reflectance*(.025+.13*grazing)
            + WARM*glint(n,68.)*.38;
  } else if (mat < 2.5) {
    // Fine brushing modulates a broad environment reflection along the long grain.
    let axis = o.local.y + .29*o.local.z + .08*o.local.x;
    let brush = sin(1120.*axis + 1.6*sin(axis*139.)) + .5*sin(823.*axis);
    color = vec3f(.83,.88,.96)*reflectance*(.76+.038*brush) + lighting*.082
            + COOL*glint(n,23.)*.31;
  } else if (mat > 4.5) {
    let baseUV = o.clip.xy / s.tile.xy;
    let inR = refract(-s.view.xyz, n, 1. / 1.22);
    let inG = refract(-s.view.xyz, n, 1. / 1.48);
    let inB = refract(-s.view.xyz, n, 1. / 1.78);
    let twist = cross(n, o.local) * .16;
    let offR = vec2f(dot(inR + twist, s.right.xyz) / s.right.w, -dot(inR + twist, s.up.xyz) / s.up.w);
    let offG = vec2f(dot(inG, s.right.xyz) / s.right.w, -dot(inG, s.up.xyz) / s.up.w);
    let offB = vec2f(dot(inB - twist, s.right.xyz) / s.right.w, -dot(inB - twist, s.up.xyz) / s.up.w);
    let bgR = textureSampleLevel(interior, interiorSampler, clamp(baseUV + offR * .078, vec2f(.002), vec2f(.998)), 0.).r;
    let bgG = textureSampleLevel(interior, interiorSampler, clamp(baseUV + offG * .078, vec2f(.002), vec2f(.998)), 0.).g;
    let bgB = textureSampleLevel(interior, interiorSampler, clamp(baseUV + offB * .078, vec2f(.002), vec2f(.998)), 0.).b;
    let background = vec3f(bgR, bgG, bgB);
    let dir = abs(normalize(o.local + inG * .42));
    let w = pow(dir, vec3f(1.4));
    let axisW = w / max(dot(w, vec3f(1.)), .001);
    let phase = dot(o.local, -s.view.xyz) * 5.2 + dot(n, s.view.xyz) * 3.1;
    let cFilter = mix(vec3f(1.), vec3f(.05, .96, 1.), clamp(axisW.x * 1.15 + .24 * sin(phase), 0., 1.));
    let mFilter = mix(vec3f(1.), vec3f(1., .06, .92), clamp(axisW.y * 1.15 + .24 * sin(phase + 2.094), 0., 1.));
    let yFilter = mix(vec3f(1.), vec3f(1., .95, .06), clamp(axisW.z * 1.15 + .24 * sin(phase + 4.188), 0., 1.));
    let prismFilter = cFilter * mFilter * yFilter;
    let kDepth = (1. - max(prismFilter.r, max(prismFilter.g, prismFilter.b)) * .45) * (.35 + .65 * grazing);
    let spectrum = .5 + .5 * cos(phase * 1.35 + vec3f(0., 2.094, 4.188));
    color = background * prismFilter * (1. - kDepth * .32) + prismFilter * (.08 + .1 * lighting) + spectrum * (.12 + .36 * grazing);
    color = mix(color, reflectance + spectrum * .18, .05 + .48 * grazing) + (WARM + spectrum * .4) * glint(n, 175.) * .8;
  } else {
    let blend = pow(abs(n),vec3f(7.));
    let weight = blend / max(dot(blend,vec3f(1.)),.001);
    if (mat < 3.5) {
      color = woodGrain(o.local,weight)*lighting*1.42 + WARM*glint(n,30.)*.065;
    } else {
      let slab = stoneGrain(o.local*1.16,weight);
      color = slab*lighting*1.65 + vec3f(.014,.018,.024)*(1.+grazing);
    }
  }
  color *= o.color;
  if (o.region >= 10u) {
    let idx = o.region - 10u;
    let sd = textureSampleLevel(numerals, surfaceSampler, numeralAtlasUV(idx, o.disk), 0.).r;
    let inBounds = step(.015, o.disk.x) * step(o.disk.x, .985) * step(.015, o.disk.y) * step(o.disk.y, .985);
    let aa = max(diskDeriv * 6.5, .012);
    let mask = smoothstep(.5 - aa, .5 + aa, sd) * inBounds;
    if (mask > .001) {
      let stepUV = vec2f(1.5 / 128., 1.5 / 128.);
      let sdL = textureSampleLevel(numerals, surfaceSampler, numeralAtlasUV(idx, o.disk - vec2f(stepUV.x, 0.)), 0.).r;
      let sdR = textureSampleLevel(numerals, surfaceSampler, numeralAtlasUV(idx, o.disk + vec2f(stepUV.x, 0.)), 0.).r;
      let sdU = textureSampleLevel(numerals, surfaceSampler, numeralAtlasUV(idx, o.disk - vec2f(0., stepUV.y)), 0.).r;
      let sdD = textureSampleLevel(numerals, surfaceSampler, numeralAtlasUV(idx, o.disk + vec2f(0., stepUV.y)), 0.).r;
      let out2 = vec2f(sdL - sdR, sdD - sdU);
      let gLen = length(out2);
      let grad = select(vec2f(0.), out2 / gLen, gLen > 1e-4);
      let refAxis = select(vec3f(0., 1., 0.), select(vec3f(0., 0., 1.), vec3f(0., 0., -1.), n.y > 0.), abs(n.y) >= .99);
      let up = normalize(refAxis - n * dot(refAxis, n));
      let right = normalize(cross(up, n));
      let depth = clamp((sd - .5) / .24, 0., 1.);
      let slope = 1.65 * (1. - depth) * smoothstep(0., .18, depth);
      let bowl = normalize(n - (grad.x * right + grad.y * up) * slope);
      let rim = .60 + .4 * smoothstep(.005, .22, depth);
      color = mix(color, pipShade(bowl, rim, reflectance), mask);
    }
  }
  return vec4f(color,1.);
}
`;
