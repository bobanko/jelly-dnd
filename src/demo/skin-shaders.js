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
@group(1) @binding(2) var surfaceSampler: sampler;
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

@fragment fn solidFS(o: Surface) -> @location(0) vec4f {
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
    let paint = select(s.tint.rgb,vec3f(.94,.92,.82),s.tint.w>.5);
    return vec4f(paint*(.12+diffuse(bowl)*.94)*rim + reflectance*.025 + WARM*glint(bowl,68.)*.29,1.);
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
  return vec4f(color*o.color,1.);
}

@vertex fn studioVS(@builtin(vertex_index) index: u32) -> @builtin(position) vec4f {
  let p = array<vec2f,3>(vec2f(-1.,-1.),vec2f(3.,-1.),vec2f(-1.,3.));
  return vec4f(p[index],.999,1.);
}

@fragment fn studioFS(@builtin(position) clip: vec4f) -> @location(0) vec4f {
  let ndc = (clip.xy/s.tile.xy * 2. - 1.) * vec2f(1.,-1.);
  let origin = s.right.xyz*ndc.x*s.right.w + s.up.xyz*ndc.y*s.up.w;
  let hit = origin.xz + (s.motion.w-origin.y)*s.view.xz/s.view.y;
  let vignette = exp(-.58*dot(ndc,ndc));
  let light = exp(-.83*dot(hit,hit));
  let backdrop = mix(vec3f(.018,.021,.025),vec3f(.061,.059,.054),vignette);
  let stoneDust = fract(sin(dot(floor(hit*290.),vec2f(17.12,71.58)))*2123.91);
  let castOffset = (hit - vec2f(.24,-.06))*vec2f(.94,1.32);
  let contact = length(max(abs(hit)-vec2f(.24),vec2f(0.)));
  let shadow = .50*exp(-dot(castOffset,castOffset)*4.9) + .44*exp(-contact*7.);

  let color = (backdrop + vec3f(.058,.054,.042)*light)*(1.-shadow)*(.985+.03*stoneDust);
  return vec4f(color,1.);
}
`;
