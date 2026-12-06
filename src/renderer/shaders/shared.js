import { PORTAL_LIMIT, KEY_LIMIT, LAVA_LIGHT_LIMIT } from '../layout.js';
import { STONE_DETAIL } from '../mesh.js';
import { ASSEMBLY_BLOCK_END } from '../assembly.js';
import { runeGlyphShader } from '../geometry/runes.js';
import { CURB } from '../geometry/lava.js';
import { LEVEL_BEAM_FADE } from '../../world/beam-reach.js';
import { BELT_SPEEDS } from '../../world/belt-speeds.js';
import { BELT_DRUM, BELT_RELIEF } from '../geometry/mechanisms.js';
// Linear HDR colour of the void at the bottom of the screen, shared by fog and sky.
export const VOID_COLOR = '.0026,.0034,.0068';
// The void of a Dark World level: the same depth, gone violet.
export const DARK_VOID_COLOR = '.0036,.0016,.0074';
export const shared = `
 struct Portal { position:vec4f, color:vec4f, animation:vec4f };
 struct Goal { position:vec4f, color:vec4f };
 struct Scene { vp:mat4x4f, lightVP:mat4x4f, eye:vec4f, light:vec4f, body0:vec4f, body1:vec4f, body2:vec4f, options:vec4f, portals:array<Portal,${PORTAL_LIMIT}>, goals:array<Goal,5>, torches:array<vec4f,8>, body3:vec4f, body4:vec4f, bodySlots:array<vec4f,2>, finish:vec4f, goalSlots:array<vec4f,2>, depthGlow:vec4f, reveal:array<vec4f,5>, fog:vec4f, keyCount:vec4f, keys:array<vec4f,${KEY_LIMIT * 2}>, lavaCount:vec4f, lava:array<vec4f,${LAVA_LIGHT_LIMIT * 2}>, mood:vec4f };
 @group(0) @binding(0) var<uniform> scene:Scene;
 struct Out { @builtin(position) clip:vec4f, @location(0) world:vec3f, @location(1) normal:vec3f, @location(2) color:vec3f, @location(3) material:f32, @location(4) local:vec3f, @location(5) skinUV:vec2f, @location(6) skinInfo:vec2f, @location(7) restNormal:vec3f };
 struct Vertex { position:vec4f, normal:vec4f, info:vec4f, restNormal:vec4f };
 struct CustomVertex { position:vec4f, normal:vec4f, info:vec4f, extra:vec4f, restNormal:vec4f };
 @group(0) @binding(1) var<storage,read> vertices:array<Vertex>;
 @group(0) @binding(4) var stoneAtlas:texture_2d<f32>;
 @group(0) @binding(5) var oakTexture:texture_2d<f32>;
 @group(0) @binding(7) var barrelTexture:texture_2d<f32>;
 @group(0) @binding(8) var keyAtlas:texture_2d<f32>;
 @group(0) @binding(9) var<storage,read> customVertices:array<CustomVertex>;
 @group(0) @binding(10) var numeralAtlas:texture_2d<f32>;
 @group(0) @binding(11) var crateAtlas:texture_2d<f32>;
 @group(0) @binding(6) var materialSampler:sampler;
 ${runeGlyphShader}
 fn assemblyPosition(p:vec3f,block:vec4f)->vec3f{
  if(scene.finish.z>=1.){return p;}
  // Decorative pillars (order offset by 2) rise out of the fog once the level has formed.
  if(block.w>1.5){let t=clamp((scene.finish.z-.62-(block.w-2.)*.22)/.16,0.,1.);return p-vec3f(0,9.*pow(1.-t,3.),0);}
  let blockProgress=clamp(scene.finish.z/${ASSEMBLY_BLOCK_END},0.,1.);
  let t=clamp((blockProgress-block.w*.6)/.4,0.,1.);let remaining=pow(1.-t,3.);
  let right=normalize(vec3f(scene.vp[0].x,scene.vp[1].x,scene.vp[2].x));let up=normalize(vec3f(scene.vp[0].y,scene.vp[1].y,scene.vp[2].y));
  let seed=hash(block.xyz+vec3f(17,3,41));let side=u32(floor(seed*6.));var direction=right;
  switch(side){case 0u:{direction=-right;}case 1u:{direction=right;}case 2u:{direction=up;}case 3u:{direction=-up;}case 4u:{direction=vec3f(0,1,0);}default:{direction=vec3f(0,-1,0);}}
  let distance=max(12.,length(scene.eye.xyz-block.xyz)*1.25);
  return block.xyz+(p-block.xyz)*mix(1.,.7,remaining)+direction*distance*remaining;
 }
 @vertex fn assemblyVS(@location(0) p:vec3f,@location(1) n:vec3f,@location(2) color:vec3f,@location(3) material:vec3f,@location(4) block:vec4f)->Out{
  let position=assemblyPosition(p,block);var o:Out;o.clip=scene.vp*vec4f(position,1);o.world=position;o.normal=n;o.color=color;o.material=material.x;o.local=vec3f(material.y,0,material.z);return o;
 }
 @vertex fn assemblyShadowVS(@location(0) p:vec3f,@location(4) block:vec4f)->@builtin(position) vec4f{return scene.lightVP*vec4f(assemblyPosition(p,block),1);}
 @vertex fn solidVS(@location(0) p:vec3f,@location(1) n:vec3f,@location(2) color:vec3f,@location(3) material:vec3f)->Out{return solid(p,n,color,material);}
 // Props keep local meshes; the per-piece instance places them: sword swing about the grip,
 // archer rocking and bowstring pull in local space, then scale, rotation rows and offset.
 @vertex fn propVS(@location(0) p:vec3f,@location(1) n:vec3f,@location(2) color:vec3f,@location(3) material:vec3f,@location(4) place:vec4f,@location(5) row0:vec4f,@location(6) row1:vec4f,@location(7) row2:vec4f,@location(8) extra:vec4f)->Out{
  var q=p;var m=n;
  if(extra.w>.5){
   // Beholder lids (sleep or a blink): eye parts flatten vertically towards their own eye
   // centre: the main eye at the origin, each stalk eye at its tip 0.51 out at a 45° step.
   let lid=clamp(-extra.y,0.,1.);
   if(lid>0.&&((material.x>32.5&&material.x<33.5)||(material.x>.5&&material.x<1.5))){
    var centre=0.;
    if(length(q.xy)>.3){let a=round(atan2(q.y,q.x)/.7853982)*.7853982;centre=sin(a)*.51;}
    q.y=centre+(q.y-centre)*mix(1.,.1,lid);
   }
  }
  if(extra.w>1.5){
   // extra.y: above zero how alerted the beholder is, below zero how far its lids are shut.
   let t=extra.z;let awake=max(extra.y,0.);let drowse=1.-.7*max(-extra.y,0.);let radius=length(q.xy);let stalk=smoothstep(.28,.5,radius);
   let phase=atan2(q.y,q.x)*2.;
   let sway=(sin(t*.9+phase)*.035*(1.-awake)*drowse+sin(t*15.+phase)*.12*awake)*stalk;
   let c=cos(sway);let s=sin(sway);
   q=vec3f(q.x*c-q.y*s,q.x*s+q.y*c,q.z);m=vec3f(m.x*c-m.y*s,m.x*s+m.y*c,m.z);
   let breath=1.+sin(t*.8)*.012+awake*.07;
   let spread=1.+(breath-1.)*stalk;q=vec3f(q.xy*spread,q.z);m=normalize(vec3f(m.xy/spread,m.z));
  }
  if(row0.w!=0.){let c=cos(row0.w);let s=sin(row0.w);let b=q.y+.13;q=vec3f(q.x*c-b*s,q.x*s+b*c-.13,q.z);m=vec3f(m.x*c-m.y*s,m.x*s+m.y*c,m.z);}
  if(row1.w!=0.){let c=cos(row1.w);let s=sin(row1.w);q=vec3f(q.x*c-q.y*s,q.x*s+q.y*c,q.z);m=vec3f(m.x*c-m.y*s,m.x*s+m.y*c,m.z);}
  q.z-=row2.w*max(0.,1.-abs(q.y-.57)/.38);
  let position=place.xyz+vec3f(dot(row0.xyz,q),dot(row1.xyz,q),dot(row2.xyz,q))*place.w;
  var tint=color;var surface=material;
  if(extra.w>.5&&material.x>32.5&&material.x<33.5){tint*=1.+max(extra.y,0.)*(.65+select(0.,.1*sin(extra.z*12.),extra.w>1.5));}
  // Number runes and sigils (extra.w < 0): the inlays glow softly while idle, warm to white-gold
  // as a jelly stands on them (extra.y), and blaze and pulse as the group's condition holds
  // (-extra.w-1, past 1 while it flashes on). Their threads (36) keep the group's colour.
  let runeThread=material.x>35.5&&material.x<36.5;
  if(extra.w<-.5&&((material.x>32.5&&material.x<33.5)||runeThread)){
   let warm=clamp(extra.y,0.,1.);let lit=max(-extra.w-1.,0.);
   let idle=tint*select(.5,.3,runeThread);
   let gold=select(vec3f(1.,.74,.36)*(.85+.08*sin(extra.z*5.)),tint*.75,runeThread);
   let blaze=tint*(2.4+.6*sin(extra.z*3.));
   tint=mix(mix(idle,gold,warm),blaze,min(lit,1.))+mix(tint,vec3f(1.),.35)*max(lit-1.,0.)*3.;
  }
  // A sleeping beholder's eyes (glowing 33, dark 1) dim into hide-coloured lids, then become hide.
  let sleep=select(0.,max(-extra.y,0.),extra.w>.5);
  if(sleep>0.&&((material.x>32.5&&material.x<33.5)||(material.x>.5&&material.x<1.5))){
   tint=mix(tint,vec3f(.3,.18,.15),smoothstep(0.,.6,sleep));if(sleep>.6){surface.x=14.;}
  }
  var o=solid(position,vec3f(dot(row0.xyz,m),dot(row1.xyz,m),dot(row2.xyz,m)),tint,surface);
  // local.y is free for props: what is left of a materialisation (see solidFS).
  o.local.y=extra.x;
  // A thread's local.x is its pulse phase: distance along it (uv.x) less time, so the energy
  // runs from the rune to the sigil.
  if(runeThread){o.local.x=material.y*2.6-extra.z;}
  return o;
 }
 fn solid(p:vec3f,n:vec3f,color:vec3f,material:vec3f)->Out{
  var position=p;let torchEmber=material.x>31.5&&material.x<32.5;var emberStrength=1.;
  if(torchEmber){emberStrength=scene.torches[min(u32(material.y),7u)].w;}
  if((material.x>3.5&&material.x<4.5)||torchEmber){
   let flicker=scene.options.z;
   position.x+=sin(flicker*9.+p.y*8.)*.018*emberStrength;
   position.y+=sin(flicker*13.+p.y*11.)*.025*emberStrength;
   position.z+=cos(flicker*8.+p.y*9.)*.012*emberStrength;
  }
  var o:Out;o.clip=scene.vp*vec4f(position,1);o.world=position;o.normal=n;o.color=color;o.material=material.x;o.local=vec3f(material.y,0,material.z);return o;
 }
 @vertex fn softVS(@builtin(vertex_index) id:u32,@builtin(instance_index) instance:u32)->Out{
  let v=vertices[id+instance*1350u];var o:Out;o.clip=scene.vp*v.position;o.world=v.position.xyz;o.normal=v.normal.xyz;
  o.color=gelPigment(v.info.w);o.material=2.+v.info.w;o.local=v.info.xyz;o.restNormal=v.restNormal.xyz;
  o.skinInfo=vec2f(0.,select(0.,scene.bodySlots[1].y,instance==0u));return o;
 }
 @vertex fn softCustomVS(@builtin(vertex_index) id:u32)->Out{
  let v=customVertices[id];var o:Out;o.clip=scene.vp*v.position;o.world=v.position.xyz;o.normal=v.normal.xyz;
  o.color=gelPigment(v.info.w);o.material=2.+v.info.w;o.local=v.info.xyz;o.restNormal=v.restNormal.xyz;
  o.skinUV=v.extra.xy;o.skinInfo=vec2f(v.extra.z,scene.bodySlots[1].y);return o;
 }
 fn gelPigment(slot:f32)->vec3f{
  let colors=array<vec3f,5>(vec3f(.045,.72,.095),vec3f(.025,.15,.95),vec3f(.95,.055,.025),vec3f(.58,.045,.92),vec3f(.95,.61,.025));
  return colors[min(u32(slot),4u)];
 }
 @vertex fn portalHaloVS(@location(0) p:vec3f,@builtin(instance_index) instance:u32)->Out{
  let portal=scene.portals[instance];var o:Out;o.world=portal.position.xyz+vec3f(p.x*.78,.033,p.z*.78);o.clip=scene.vp*vec4f(o.world,1.);
  let activation=portal.animation.x;o.normal=vec3f(0,1,0);o.color=mix(mix(vec3f(.2,.22,.25),portal.color.rgb,.16),portal.color.rgb,activation);o.material=9.;o.local=vec3f(p.x,mix(.035,.065+portal.position.w*.3,activation),p.z);return o;
 }
 @vertex fn portalRingVS(@location(0) p:vec3f,@location(1) n:vec3f,@builtin(instance_index) instance:u32)->Out{
  let portal=scene.portals[instance/3u];let phase=fract(scene.options.z*.42+f32(instance%3u)/3.+portal.color.w);let radius=.85+phase*.8;
  var o:Out;o.world=portal.position.xyz+vec3f(p.x*radius,.065+phase*.92+p.y*(1.-phase*.6),p.z*radius);o.clip=scene.vp*vec4f(o.world,1.);
  let charge=portal.position.w;let activation=portal.animation.x;
  if(activation<.001){o.clip=vec4f(2,2,2,1);}
  o.normal=normalize(vec3f(n.x/radius,n.y/(1.-phase*.6),n.z/radius));o.color=portal.color.rgb*(1.+charge*1.15);o.material=10.;
  o.local=vec3f(0.,smoothstep(0.,.1,phase)*pow(1.-phase,1.6)*(.22+charge*.38)*activation,0.);return o;
 }
 @fragment fn portalFXFS(o:Out)->@location(0) vec4f{
  var alpha=o.local.y;var color=o.color*1.8;
  if(o.material<9.5){let radius=length(o.local.xz);alpha*=exp(-radius*radius*4.)*(1.-smoothstep(.7,1.,radius));color=o.color*1.2;}
  return vec4f(color,alpha);
 }
 @vertex fn goalBeamVS(@location(0) p:vec3f,@builtin(instance_index) instance:u32)->Out{
  let goal=scene.goals[instance];let victory=goal.color.w;let uv=vec2f(p.x,(p.z+1.)*.5);
  let right=normalize(vec3f(scene.vp[0].x,scene.vp[1].x,scene.vp[2].x));let width=mix(.2,.4,victory);let height=3.3;
  var o:Out;o.world=goal.position.xyz+right*uv.x*width+vec3f(0,.04+uv.y*height,0);o.clip=scene.vp*vec4f(o.world,1.);
  if(victory<.001){o.clip=vec4f(2,2,2,1);}
  o.normal=vec3f(0,1,0);o.color=goal.color.rgb*2.4;o.material=victory;o.local=vec3f(uv,goal.position.w*victory);return o;
 }
 @fragment fn goalBeamFS(o:Out)->@location(0) vec4f{
  let edge=exp(-o.local.x*o.local.x*5.);let tip=1.-smoothstep(.5,1.,o.local.y);let base=smoothstep(0.,.035,o.local.y);
  let breath=.97+.03*sin(scene.options.z*2.+o.local.y*8.);let core=exp(-o.local.x*o.local.x*45.)*o.material*.1;
  let alpha=o.local.z*(edge*.34+core)*tip*base*breath;
  return vec4f(o.color,alpha);
 }
 @vertex fn runeVS(@location(0) p:vec3f,@location(4) positionSize:vec4f,@location(5) colorOpacity:vec4f,@location(6) info:vec4f)->Out{
  let right=normalize(vec3f(scene.vp[0].x,scene.vp[1].x,scene.vp[2].x));let view=normalize(-vec3f(scene.vp[0].z,scene.vp[1].z,scene.vp[2].z));let up=normalize(cross(view,right));
  let c=cos(info.y);let s=sin(info.y);let uv=vec2f(p.x*c-p.z*s,p.x*s+p.z*c);var o:Out;
  o.world=positionSize.xyz+(right*uv.x+up*uv.y)*positionSize.w;o.clip=scene.vp*vec4f(o.world,1.);
  o.normal=view;o.color=colorOpacity.rgb*2.5;o.material=info.x;o.local=vec3f(p.x*.3,-p.z*.3,colorOpacity.w);return o;
 }
 @vertex fn dustVS(@builtin(vertex_index) vertex:u32,@location(4) mote:vec4f)->Out{
  let corners=array<vec2f,6>(vec2f(-1,-1),vec2f(1,-1),vec2f(1,1),vec2f(-1,-1),vec2f(1,1),vec2f(-1,1));let uv=corners[vertex];
  let phase=mote.w;let t=scene.options.z*.24*scene.options.w+phase;
  let drift=vec3f(sin(t)*.28,sin(t*.73+phase)*.16,cos(t*.85)*.28);
  // Every mote lives 4-7 seconds: it fades in, drifts up a little and fades out, then
  // reappears somewhere else, so the air keeps renewing instead of showing the same specks.
  let rate=mix(.14,.25,fract(phase*5.31));let cycle=scene.options.z*scene.options.w*rate+fract(phase*.37);
  let life=fract(cycle);let respawn=floor(cycle)+phase*17.;
  let jump=(fract(sin(vec3f(respawn,respawn*1.37,respawn*2.11))*43758.55)-.5)*vec3f(6.,2.4,6.)+vec3f(0.,life*.45,0.);
  let fade=smoothstep(0.,.25,life)*(1.-smoothstep(.55,1.,life));
  let right=normalize(vec3f(scene.vp[0].x,scene.vp[1].x,scene.vp[2].x));let up=normalize(vec3f(scene.vp[0].y,scene.vp[1].y,scene.vp[2].y));
  let size=.028+.022*fract(phase*13.71);var o:Out;
  o.world=mote.xyz+jump+drift+(right*uv.x+up*uv.y)*size;o.clip=scene.vp*vec4f(o.world,1.);
  o.normal=vec3f(0,1,0);o.color=mix(mix(vec3f(.8,.56,.25),vec3f(1.,.85,.53),fract(phase*7.13)),mix(vec3f(.55,.22,1.),vec3f(.85,.6,1.),fract(phase*7.13)),scene.mood.x);
  o.material=0.;o.local=vec3f(uv,(.28+.16*(.5+.5*sin(t*.8+phase)))*fade);return o;
 }
 @fragment fn dustFS(o:Out)->@location(0) vec4f{
  let radius=dot(o.local.xy,o.local.xy);let core=exp(-radius*18.);let halo=exp(-radius*4.)*(1.-smoothstep(.5,1.,sqrt(radius)));
  return vec4f(o.color*2.,(core+halo*.2)*o.local.z);
 }
 @fragment fn runeFS(o:Out)->@location(0) vec4f{
  let distance=runeDistance(o.local.xy,u32(o.material));let aa=max(.001,fwidth(distance));
  let stroke=1.-smoothstep(.022-aa,.022+aa,distance);let glow=exp(-distance*35.)*.22;
  return vec4f(o.color,(stroke*.85+glow)*o.local.z);
 }
 struct BeamOut { @builtin(position) clip:vec4f, @location(0) uv:vec2f, @location(1) tint:vec4f, @location(2) @interpolate(flat) beamLength:f32, @location(3) @interpolate(flat) impact:f32, @location(4) @interpolate(flat) tip:f32, @location(5) @interpolate(flat) dashed:f32 };
 @vertex fn beamVS(@builtin(vertex_index) vertex:u32,@location(4) start:vec4f,@location(5) end:vec4f,@location(6) tint:vec4f)->BeamOut{
  let corners=array<vec2f,6>(vec2f(-1,-1),vec2f(1,-1),vec2f(1,1),vec2f(-1,-1),vec2f(1,1),vec2f(-1,1));let p=corners[vertex%6u];
  let direction=normalize(end.xyz-start.xyz);let view=normalize(scene.eye.xyz-(start.xyz+end.xyz)*.5);let side=cross(direction,view);
  let fallback=cross(direction,select(vec3f(0,1,0),vec3f(1,0,0),abs(direction.y)>.9));
  let right=normalize(select(fallback,side,dot(side,side)>.0001));let beamLength=length(end.xyz-start.xyz);
  // Leave room for rounded glow caps instead of cutting the quad at the raycast hit.
  let uv=vec2f(p.x,mix(-.22,beamLength+.22,(p.y+1.)*.5));var o:BeamOut;
  var world=start.xyz+direction*uv.y+right*uv.x*.24;o.uv=uv;o.tip=0.;
  if(vertex>=6u){
   // Face the contact halo toward the camera so it stays round at every beam angle.
   let cameraRight=normalize(vec3f(scene.vp[0].x,scene.vp[1].x,scene.vp[2].x));let cameraUp=normalize(vec3f(scene.vp[0].y,scene.vp[1].y,scene.vp[2].y));
   let towardEye=normalize(scene.eye.xyz-end.xyz);
   world=end.xyz-direction*.025+towardEye*.045+(cameraRight*p.x+cameraUp*p.y)*.2;o.uv=p;o.tip=1.;
  }
  o.clip=scene.vp*vec4f(world,1.);o.tint=tint;o.beamLength=beamLength;o.impact=end.w;o.dashed=start.w;return o;
 }
 fn arcNoise(x:f32,seed:f32)->f32{
  let cell=floor(x);let a=fract(sin(cell*127.1+seed*311.7)*43758.5453)*2.-1.;let b=fract(sin((cell+1.)*127.1+seed*311.7)*43758.5453)*2.-1.;
  return mix(a,b,fract(x));
 }
 fn levelBeamFade(reach:f32,along:f32)->f32{
  if(reach<=0.){return 1.;}
  return 1.-smoothstep(max(0.,reach-${LEVEL_BEAM_FADE}.),reach,along);
 }
 @fragment fn beamFS(o:BeamOut)->@location(0) vec4f{
  let uv=o.uv;let time=scene.options.z;let beamAA=fwidth(uv.x);let dashAA=clamp(fwidth(uv.y)/.56,.002,.04);
  if(o.dashed>.5){
   let along=uv.y;let awake=clamp(o.impact,0.,1.);
   // Idle: .28-unit strokes and .28-unit gaps. Detection closes most of each gap.
   let halfDuty=mix(.25,.46,awake);let distance=abs(fract((along-time*.32)/.56)-.5);
   let dash=1.-smoothstep(halfDuty-dashAA,halfDuty+dashAA,distance);
   let core=exp(-pow(uv.x/mix(.035,.065,awake),2.));let glow=exp(-pow(uv.x/mix(.1,.16,awake),2.));
   let ends=smoothstep(0.,.025,along)*(1.-smoothstep(o.beamLength-.025,o.beamLength,along));
   // Crystal beams and gazes share the same fade distance beyond the level edge.
   let fade=levelBeamFade(o.dashed-1.,along);
   return vec4f(o.tint.rgb*mix(1.8,2.2,awake),(core*.85+glow*.1)*dash*ends*fade*o.tint.w*(1.-o.tip));
  }
  let along=uv.y;let progress=clamp(along/o.beamLength,0.,1.);let envelope=sin(progress*3.14159265);
  // Piecewise linear noise forms travelling lightning kinks. Both endpoints
  // stay attached to the emitter and the raycast hit, even on short beams.
  let epoch=floor(time*11.);let blend=smoothstep(0.,1.,fract(time*11.));
  let arc=mix(arcNoise(along*5.5,epoch),arcNoise(along*5.5,epoch+1.),blend)*.34*envelope;
  let branch=arc+arcNoise(along*9.-time*3.,19.)*.42*envelope;
  let distance=abs(uv.x-arc);let width=max(.08,beamAA*.7);let core=exp(-pow(distance/width,2.));
  let glow=exp(-pow(distance/.36,2.));let filament=exp(-pow((uv.x-branch)/max(.018,beamAA*.5),2.));
  let flow=.88+.12*sin(along*24.-time*17.);
  let endFade=1.-smoothstep(o.beamLength-min(.1,o.beamLength*.35),o.beamLength+.005,along);
  let startFade=smoothstep(-.025,min(.045,o.beamLength*.35),along);
  let outside=max(0.,max(-along,along-o.beamLength));let glowCap=exp(-pow(outside/.075,2.));
  let sourceFlare=exp(-uv.x*uv.x*15.-pow(along/.065,2.))*.35;
  var alpha=((core*.95+filament*.3)*startFade*endFade+glow*.23*glowCap+sourceFlare)*o.tint.w*flow;
  var color=mix(o.tint.rgb*2.3,vec3f(3.),core*.7);
  if(o.tip>.5){
   let radius=length(o.uv);let hot=exp(-radius*radius*25.);let halo=exp(-radius*radius*4.8)*(1.-smoothstep(.7,1.,radius));
   color=mix(o.tint.rgb*2.3,vec3f(3.),hot*.85);alpha=(hot*1.2+halo*.5)*o.tint.w*o.impact;
  }
  let fadeAlong=select(along,o.beamLength,o.tip>.5);
  return vec4f(color,alpha*levelBeamFade(-o.dashed,fadeAlong));
 }
 @vertex fn goalGlowVS(@location(0) p:vec3f,@builtin(instance_index) instance:u32)->Out{
  let goal=scene.goals[instance];var o:Out;
  o.world=goal.position.xyz+vec3f(p.x*.68,.061,p.z*.68);o.clip=scene.vp*vec4f(o.world,1.);
  o.normal=vec3f(0,1,0);o.color=goal.color.rgb;o.material=9.;o.local=vec3f(p.x,.13+goal.position.w*.45,p.z);return o;
 }
 // The seal sits outside the jelly's footprint, so its charge remains readable.
 @vertex fn goalSealVS(@location(0) p:vec3f,@builtin(instance_index) instance:u32)->Out{
  let goal=scene.goals[instance];var o:Out;
  o.world=goal.position.xyz+vec3f(p.x*.86,.064,p.z*.86);o.clip=scene.vp*vec4f(o.world,1.);
  if(scene.goalSlots[instance/4u][instance%4u]<0.){o.clip=vec4f(2,2,2,1);}
  o.normal=vec3f(0,1,0);o.color=goal.color.rgb;o.material=scene.goalSlots[instance/4u][instance%4u];o.local=vec3f(p.x*.86,scene.finish.x,p.z*.86);return o;
 }
 @fragment fn goalSealFS(o:Out)->@location(0) vec4f{
  let uv=o.local.xz;let radius=length(uv);let progress=o.local.y;
  let phase=fract(atan2(uv.x,-uv.y)/6.2831853+1.);
  let filled=1.-smoothstep(progress-.006,progress+.006,phase);
  let node=select(vec2f(0.,sign(uv.y)*.73),vec2f(sign(uv.x)*.73,0.),abs(uv.x)>abs(uv.y));
  let distance=runeDistance((uv-node)/.25,u32(o.material))*.25;
  let aa=max(.001,fwidth(radius));
  let ring=1.-smoothstep(.009-aa,.009+aa,abs(radius-.59));
  let glyph=1.-smoothstep(.006-aa,.006+aa,distance);
  let halo=exp(-abs(radius-.59)*80.)*.12+exp(-distance*110.)*.13;
  let head=exp(-pow((phase-progress)*100.,2.))*(1.-step(1.,progress));
  let alpha=(ring*.7+glyph+halo)*(.12+filled*.75)+ring*head*.35;
  return vec4f(o.color*(2.+progress),alpha*scene.finish.w);
 }
 @vertex fn shadowVS(@location(0) p:vec3f)->@builtin(position) vec4f{return scene.lightVP*vec4f(p,1);}
 @group(0) @binding(2) var shadowMap:texture_depth_2d;
 @group(0) @binding(3) var shadowSampler:sampler_comparison;
 fn shadow(p:vec3f,n:vec3f)->f32{
  let clip=scene.lightVP*vec4f(p+n*.012,1);let uv=vec2f(clip.x*.5+.5,.5-clip.y*.5);var lit=0.;
  for(var y=-1;y<=1;y++){for(var x=-1;x<=1;x++){lit+=textureSampleCompareLevel(shadowMap,shadowSampler,uv+vec2f(f32(x),f32(y))/.1024e4,clip.z-.001);}}
  return lit/9.;
 }
 // Arithmetic hash (no transcendental functions), cheap enough for per-pixel noise.
 fn hash(p:vec3f)->f32{var q=fract(p*.1031);q+=dot(q,q.zyx+31.32);return fract((q.x+q.y)*q.z);}
 // Value noise and its local gradient, used as a height field for the crust and the melt.
 fn lavaNoise(p:vec2f)->vec3f{
  let cell=floor(p);let f=fract(p);let w=f*f*(3.-2.*f);
  let a=hash(vec3f(cell,23.));let b=hash(vec3f(cell+vec2f(1,0),23.));
  let c=hash(vec3f(cell+vec2f(0,1),23.));let d=hash(vec3f(cell+vec2f(1,1),23.));
  let lo=mix(a,b,w.x);let hi=mix(c,d,w.x);
  let gradient=6.*f*(1.-f)*vec2f(mix(b-a,d-c,w.y),hi-lo);
  return vec3f(mix(lo,hi,w.y),gradient);
 }
 // Lava crust: Voronoi plates whose centres drift slowly. Returns the distance to the nearest
 // plate centre, the gap to the second nearest and the slope of the nearest plate's dome.
 fn lavaCells(p:vec2f)->vec4f{
  let cell=floor(p);let f=fract(p);var d1=8.;var d2=8.;
  var nearest=vec2f(0.);
  for(var j=-1;j<=1;j++){for(var i=-1;i<=1;i++){
   let g=vec2f(f32(i),f32(j));let seed=vec2f(hash(vec3f(cell+g,7.)),hash(vec3f(cell+g,13.)));
   let center=g+.15+seed*.7+.1*sin(scene.options.z*.35+seed*6.28)-f;let d=dot(center,center);
   if(d<d1){d2=d1;d1=d;nearest=center;}else if(d<d2){d2=d;}
  }}
  return vec4f(sqrt(d1),sqrt(d2)-sqrt(d1),nearest);
 }
 // The void fog below the lowest floor fades into the sky colour painted by the post pass.
 const VOID_COLOR=vec3f(${VOID_COLOR});
 fn voidColor()->vec3f{return mix(VOID_COLOR,vec3f(${DARK_VOID_COLOR}),scene.mood.x);}
 fn voidFog(p:vec3f,color:vec3f)->vec3f{return mix(color,voidColor(),smoothstep(.05,1.2,scene.finish.y-p.y)*.96);}
 // Sparks over lava: each emitter flicks one up every few seconds from a random spot on its
 // melt. It leaves fast, drag stops it within a fraction of a second and it drops back,
 // cooling from yellow to red: y(t) = (v+g/k)(1-e^(-kt))/k - g t/k. Drawn as a short streak
 // along its velocity.
 @vertex fn sparkVS(@builtin(vertex_index) vertex:u32,@location(4) emitter:vec4f,@location(5) extent:vec4f)->Out{
  let corners=array<vec2f,6>(vec2f(-1,-1),vec2f(1,-1),vec2f(1,1),vec2f(-1,-1),vec2f(1,1),vec2f(-1,1));let c=corners[vertex];
  let seed=emitter.w;let period=1.8+hash(vec3f(seed,1.,.5))*3.2;
  let cycle=scene.options.z/period+hash(vec3f(seed,2.,.5));let wave=floor(cycle);let age=fract(cycle)*period;
  let r=vec4f(hash(vec3f(seed,wave,3.)),hash(vec3f(seed,wave,5.)),hash(vec3f(seed,wave,7.)),hash(vec3f(seed,wave,11.)));
  let start=vec3f(emitter.x+(r.x*2.-1.)*extent.x,emitter.y,emitter.z+(r.y*2.-1.)*extent.y);
  let k=6.;let g=7.;let launch=2.6+r.z*2.6;let fall=g/k;let slow=exp(-k*age);
  let sideways=(vec2f(r.w,fract(r.w*7.31))-.5)*1.6;
  let rise=(launch+fall)*(1.-slow)/k-fall*age;
  let position=start+vec3f(sideways.x*(1.-slow)/k,rise,sideways.y*(1.-slow)/k);
  let velocity=vec3f(sideways.x*slow,(launch+fall)*slow-fall,sideways.y*slow);
  let right=normalize(vec3f(scene.vp[0].x,scene.vp[1].x,scene.vp[2].x));let up=normalize(vec3f(scene.vp[0].y,scene.vp[1].y,scene.vp[2].y));
  // Screen-plane direction of flight; nearly still sparks become round dots.
  let screen=right*dot(velocity,right)+up*dot(velocity,up);let speed=length(screen);
  let along=select(up,screen/max(speed,1e-4),speed>.05);let across=normalize(cross(along,cross(right,up)));
  let cool=clamp(age/.9,0.,1.);
  var o:Out;o.world=position+along*c.y*(.024+speed*.045)+across*c.x*.022;o.clip=scene.vp*vec4f(o.world,1.);
  // Gone once it falls back into the melt; now and then an emitter skips a round.
  if(rise<0.||r.z>.82){o.clip=vec4f(2,2,2,1);}
  o.normal=up;o.color=mix(vec3f(4.,2.2,.6),vec3f(1.6,.25,.02),cool)*(1.-cool*.5);o.material=0.;o.local=vec3f(c,0.);return o;
 }
 @fragment fn sparkFS(o:Out)->@location(0) vec4f{
  let r=dot(o.local.xy,o.local.xy);return vec4f(o.color*max(exp(-r*4.)*.8+exp(-r*16.)-.02,0.),1.);
 }
 // Torch flames are camera-facing, additive billboards drawn after the opaque scene,
 // so jelly refraction still sees them. Each one sways with its own phase.
 @vertex fn flameVS(@location(0) p:vec3f,@builtin(instance_index) instance:u32)->Out{
  let torch=scene.torches[instance];var o:Out;
  let right=normalize(vec3f(scene.vp[0].x,scene.vp[1].x,scene.vp[2].x));let view=normalize(-vec3f(scene.vp[0].z,scene.vp[1].z,scene.vp[2].z));let up=normalize(cross(view,right));
  // w is the flame's strength: a doused torch shrinks to nothing, a relit one grows back.
  let height=((p.z+1.)*.5*.6-.08)*torch.w;
  o.world=torch.xyz+vec3f(0.,-.12,0.)+right*p.x*.2*mix(.35,1.,torch.w)+up*height;o.clip=scene.vp*vec4f(o.world,1.);
  if(torch.w<.01){o.clip=vec4f(2,2,2,1);}
  o.normal=view;o.color=vec3f(1.);o.material=f32(instance);o.local=vec3f(p.x,height/(.5*max(torch.w,.01)),0.);return o;
 }
 @fragment fn flameFS(o:Out)->@location(0) vec4f{
  let t=scene.options.z*1.1+o.material*1.93;let y=o.local.y;
  let sway=(sin(y*5.2-t*6.1)*.12+sin(y*11.5-t*10.3)*.05)*clamp(y,0.,1.);
  let x=o.local.x-sway;
  let profile=.72*pow(clamp(1.-y,0.,1.),.9)*smoothstep(-.16,.22,y)+.0001;
  let d=abs(x)/profile;
  let body=(1.-smoothstep(.4,1.,d))*(1.-smoothstep(.62,1.,y));
  let edge=body*smoothstep(.25,.95,d+y*.35);
  let core=(1.-smoothstep(.05,.55,d+max(y,0.)*1.25))*smoothstep(-.14,.04,y);
  let flicker=.9+.1*sin(t*14.3+y*4.)*sin(t*6.7);
  let r=vec2f(o.local.x,(y-.2)*.8);let halo=exp(-dot(r,r)*5.)*.2;
  // A Dark World torch burns with violet witch-fire.
  let dark=scene.mood.x;
  let color=mix(vec3f(1.,.4,.05),vec3f(.62,.16,1.),dark)*body+mix(vec3f(.9,.12,.01),vec3f(.32,.03,.95),dark)*edge*.6+mix(vec3f(1.,.72,.3),vec3f(.92,.72,1.),dark)*core*.62+mix(vec3f(1.,.28,.03),vec3f(.5,.12,1.),dark)*halo;
  return vec4f(color*flicker,1.);
 }
 // Five translucent horizontal sheets form a shallow bank of mist below the lowest floor.
 // The depth test lets nearby masonry cover it while the sheets veil pillars further below.
 @vertex fn mistVS(@location(0) p:vec3f,@builtin(instance_index) instance:u32)->Out{
  let layer=f32(instance);let spread=1.+layer*.035;var o:Out;
  o.world=vec3f(scene.fog.x+p.x*scene.fog.z*spread,scene.finish.y-1.15+layer*.25,scene.fog.y+p.z*scene.fog.w*spread);
  o.clip=scene.vp*vec4f(o.world,1.);o.normal=vec3f(0,1,0);o.color=vec3f(1);o.material=0.;o.local=vec3f(p.x,p.z,layer);return o;
 }
 @fragment fn mistFS(o:Out)->@location(0) vec4f{
  let edge=1.-smoothstep(.7,1.,max(abs(o.local.x),abs(o.local.y)));
  let t=scene.options.z;let q=o.world.xz;let phase=o.local.z*1.73;
  let cloud=.5+.23*sin(q.x*.43+q.y*.17+t*.045+phase)+.17*sin(q.y*.61-q.x*.11-t*.032+phase*1.7)+.1*sin((q.x+q.y)*1.07+phase*2.3);
  let density=smoothstep(.18,.9,cloud);let alpha=edge*(.085+.085*density)*(1.-o.local.z*.065);
  let color=mix(voidColor(),mix(vec3f(.045,.06,.08),vec3f(.06,.035,.1),scene.mood.x),.72+.2*density);
  return vec4f(color,alpha);
 }
 fn neutral(input:vec3f)->vec3f{
  var c=max(input,vec3f(0));let x=min(c.r,min(c.g,c.b));let offset=select(.04,x-6.25*x*x,x<.08);c-=vec3f(offset);
  let peak=max(c.r,max(c.g,c.b));if(peak<.76){return c;}
  let d=.24;let newPeak=1.-d*d/(peak+d-.76);c*=newPeak/peak;let g=1.-1./(.15*(peak-newPeak)+1.);return mix(c,vec3f(newPeak),g);
 }
 fn environment(r:vec3f)->vec3f{
  var color=mix(vec3f(.028,.045,.055),vec3f(.55,.57,.48),smoothstep(-.25,1.,r.y));
  let softbox=pow(max(0.,dot(r,normalize(vec3f(-.4,1.,.2)))),45.);
  let strip=pow(max(0.,dot(r,normalize(vec3f(.5,.55,-.65)))),75.);
  return color+vec3f(3.8,3.4,2.5)*softbox+vec3f(.8,1.4,2.1)*strip;
 }
 struct Stone { albedo:vec3f, normal:vec3f, occlusion:f32 };
 // texel/value: the atlas sample; slope: screen derivatives of value, taken in uniform control flow.
 // Kept lean on purpose: it shades most of the screen on low-end integrated GPUs.
 // broad: the moss amount baked per vertex (see mossAt).
 fn stoneSurface(p:vec3f,normal:vec3f,base:vec3f,texel:vec3f,value:f32,slope:vec2f,uv:vec2f,dp1:vec3f,dp2:vec3f,masonry:bool,broad:f32)->Stone{
  // Painted cracks and pits become relief through the screen-derivative surface gradient.
  let r1=cross(dp2,normal);let r2=cross(normal,dp1);let det=dot(dp1,r1);
  var n=normal;if(abs(det)>1e-14){n-=(r1*slope.x+r2*slope.y)*(.012/det);}
  var albedo=base*mix(vec3f(clamp(value*3.6,.38,1.22)),texel*3.6,.2);
  let tile=fract(uv*4.);let edge=min(min(tile.x,tile.y),min(1.-tile.x,1.-tile.y));
  let axisPeak=max(abs(normal.x),max(abs(normal.y),abs(normal.z)));let bevel=smoothstep(.02,.24,1.-axisPeak);
  // Worn, lighter bevels, chipped where the painted stone is dark; the outermost line stays a dark joint.
  let chip=1.-smoothstep(.11,.19,value);
  albedo*=(1.+bevel*.34*(1.-chip))*mix(1.,.55,bevel*chip)*mix(.45,1.,smoothstep(.02,.034,edge));
  var occlusion=mix(.6,1.,smoothstep(.1,.32,value));var joint=0.;
  if(masonry&&abs(normal.y)<.72){
   // Two courses per block, each split into one to three stones; one hash seeds a whole course.
   let alongX=abs(normal.z)>abs(normal.x);let tangent=select(vec3f(0,0,1),vec3f(1,0,0),alongX);
   let along=select(p.z,p.x,alongX);let column=round(along);let a=along-column+.5;
   let course=floor(p.y*2.);let seed=hash(vec3f(column,course,round(select(p.x,p.z,alongX)*2.)));let count=1.+floor(seed*2.7);
   let j1=(1.+(fract(seed*13.7)-.5)*.2)/count;let j2=(2.+(fract(seed*29.3)-.5)*.2)/count;
   let d1=a-j1;let d2=select(9.,a-j2,count>2.5);let near=select(d1,d2,abs(d2)<abs(d1));
   let jointGap=select(1.,abs(near)*.97,count>1.5);let level=fract(p.y);let courseGap=abs(level-.5);
   let gap=min(jointGap,courseGap)+(value-.22)*.05;
   joint=1.-smoothstep(.006,.022,gap);let bend=(1.-smoothstep(.004,.045,gap))*.55;
   if(jointGap<courseGap){n-=tangent*sign(near)*bend;}else{n.y+=select(-1.,1.,level<.5)*bend;}
   let tone=fract(seed*71.3+step(j1,a)*.37+step(j2,a)*.61);
   albedo*=mix(.25,1.,1.-joint)*(.86+tone*.26)*mix(vec3f(1.),vec3f(1.07,.98,.88),step(.62,tone));
   occlusion*=mix(.45,1.,1.-joint);
  }
  // Moss gathers in cracks, joints and along worn edges, in broad irregular patches.
  let growth=broad+(.24-value)*.6;
  let crevice=1.-smoothstep(.1,.3,value);let rim=1.-smoothstep(.034,.09,edge);
  let moss=smoothstep(.56,.78,growth)*clamp(crevice*.9+joint*.8+bevel*.55+rim*.45,0.,1.);
  albedo=mix(albedo,vec3f(.075,.115,.035)*(.6+value*2.2),moss*.62);
  var s:Stone;s.albedo=albedo;s.normal=normalize(n);s.occlusion=occlusion;return s;
 }
 struct Lighting { light:vec3f, marks:vec3f, sun:f32 };
 fn jellyTint(slot:f32)->vec3f{
  if(slot<.5){return vec3f(.09,.85,.18);}if(slot<1.5){return vec3f(.035,.17,1.);}if(slot<2.5){return vec3f(1.,.08,.035);}if(slot<3.5){return vec3f(.65,.08,1.);}return vec3f(1.,.7,.025);
 }
 // One jelly's coloured transmission pool (scale/add) and glowing footprint outline (marks).
 // Called once per body with constant arguments: a dynamically indexed local array would
 // spill to slow memory on some GPUs.
 struct BodyLight { scale:vec3f, add:vec3f, marks:vec3f };
 // own: the slot of the jelly being shaded (-1 for anything else): a jelly casts no
 // coloured light on its own skin.
 fn bodyLight(p:vec3f,up:f32,body:vec4f,slot:f32,own:f32,acc:BodyLight)->BodyLight{
  let delta=p.xz-body.xz;let d2=dot(delta,delta);
  // Beyond about 1.6 units every term below is negligible.
  if(body.w<=0.||d2>2.6||p.y>=body.y-.2||abs(slot-own)<.5){return acc;}
  // The pool lights what lies below the body, fading out towards its middle rather than
  // ending at a hard line across anything standing beside it.
  let below=1.-smoothstep(body.y-.5,body.y-.2,p.y);
  let height=max(0.,body.y-.42-(body.w-4.));let radius=.28+height*.18;let tint=jellyTint(slot);var r=acc;
  r.scale*=mix(vec3f(1.),tint*.6+vec3f(.2),exp(-d2/(radius*radius))*.36/(1.+height*2.)*below);
  r.add+=tint*exp(-d2/.34)*.22/(1.+height*3.)*below;
  if(up>.6&&abs(p.y-(body.w-4.))<.12){
   let q=abs(delta)-vec2f(.33);let outline=length(max(q,vec2f(0.)))+min(max(q.x,q.y),0.)-.09;
   r.marks+=tint*(exp(-pow(outline/.015,2.))*1.15+exp(-max(outline,0.)*22.)*smoothstep(-.025,0.,outline)*.3)*(1.-smoothstep(.3,.65,height));
  }
  return r;
 }
 // Control hints around an idle jelly (a developer option): a glowing keycap plate in its
 // colour lying at its feet on each side, also over empty space. Letters face the camera;
 // arrows point the way they move. Key k: (centre x, floor y, centre z, fade), (glyph, slot, dir).
 struct KeyOut { @builtin(position) clip:vec4f, @location(0) local:vec2f, @location(1) @interpolate(flat) key:u32 };
 const KEY_HALF=.15;
 @vertex fn floorKeyVS(@builtin(vertex_index) v:u32,@builtin(instance_index) k:u32)->KeyOut{
  let corners=array<vec2f,6>(vec2f(-1,-1),vec2f(1,-1),vec2f(1,1),vec2f(-1,-1),vec2f(1,1),vec2f(-1,1));
  let a=scene.keys[k*2u];let c=corners[v];var o:KeyOut;o.local=c;o.key=k;
  o.clip=scene.vp*vec4f(a.x+c.x*KEY_HALF,a.y+.015,a.z+c.y*KEY_HALF,1.);return o;
 }
 fn floorKey(o:KeyOut)->vec4f{
  let a=scene.keys[o.key*2u];let b=scene.keys[o.key*2u+1u];let tint=jellyTint(b.y);
  let q=abs(o.local)-vec2f(.6);let edge=length(max(q,vec2f(0.)))+min(max(q.x,q.y),0.)-.3;
  var color=tint*(exp(-pow(edge/.06,2.))*1.6+exp(-max(edge,0.)*9.)*smoothstep(-.08,0.,edge)*.35);
  color+=tint*.1*(1.-smoothstep(-.06,0.,edge));
  let right=normalize(vec2f(scene.vp[0].x,scene.vp[2].x));
  var away=vec2f(-right.y,right.x);
  if(dot(away,vec2f(scene.vp[0].y,scene.vp[2].y))<0.){away=-away;}
  var axisUp=away;if(b.x<.5){axisUp=b.zw;}
  let axisRight=sign(away.x*right.y-away.y*right.x)*vec2f(-axisUp.y,axisUp.x);
  let uv=vec2f(dot(o.local,axisRight),-dot(o.local,axisUp))*.66+.5;
  if(all(uv>vec2f(0.))&&all(uv<vec2f(1.))){
   let cell=vec2f(b.x%8.,floor(b.x/8.));
   let glyph=textureSampleLevel(keyAtlas,materialSampler,(cell+clamp(uv,vec2f(.02),vec2f(.98)))/vec2f(8.,4.),0.).r;
   color+=mix(tint,vec3f(1.),.6)*glyph*1.8;
  }
  // Additive blend (src-alpha, one): alpha carries the fade.
  return vec4f(color,a.w);
 }
 @fragment fn floorKeyFS(o:KeyOut)->@location(0) vec4f{return floorKey(o);}
 // Parts hidden behind the jelly itself or masonry still show, dimmer.
 @fragment fn floorKeyHiddenFS(o:KeyOut)->@location(0) vec4f{let c=floorKey(o);return vec4f(c.rgb,c.a*.4);}
 // Shared dungeon lighting: cool sky ambient and moonlit key with shadows, warm torches,
 // and each jelly's coloured transmission pool plus its glowing footprint outline (marks).
 fn dungeonLight(p:vec3f,n:vec3f,up:f32,occlusion:f32)->Lighting{return dungeonLightOn(p,n,up,occlusion,-1.);}
 // As dungeonLight, on the skin of the jelly in slot own.
 fn dungeonLightOn(p:vec3f,n:vec3f,up:f32,occlusion:f32,own:f32)->Lighting{
  let l=normalize(scene.light.xyz-p);
  // A Dark World level (scene.mood.x): dimmer violet sky light, a pale cold moon, violet torches.
  let dark=scene.mood.x;
  let ambient=mix(mix(vec3f(.04,.034,.032),vec3f(.092,.11,.165),n.y*.5+.5),mix(vec3f(.026,.022,.034),vec3f(.06,.054,.1),n.y*.5+.5),dark);
  let sun=shadow(p,n);
  var light=(ambient+mix(vec3f(.08,.13,.27),vec3f(.1,.075,.2),dark)*max(0.,dot(n,normalize(vec3f(-.6,.4,-.6)))))*occlusion+mix(vec3f(.98,.85,.69),vec3f(.44,.43,.58),dark)*max(0.,dot(n,l))*sun;
  let torchColor=mix(vec3f(4.5,1.75,.36),vec3f(2.1,.5,4.4),dark);
  var torchLight=vec3f(0.);
  for(var i=0;i<8;i++){
   let delta=scene.torches[i].xyz-p;let reach=dot(delta,delta);
   if(scene.torches[i].w<.01||reach>13.69){continue;}
   let distance=sqrt(reach);let falloff=1.-smoothstep(.1,3.7,distance);let attenuation=falloff*falloff;
   let flicker=1.+(sin(scene.options.z*8.+f32(i)*2.)*.6+sin(scene.options.z*13.7+f32(i)*5.)*.4)*.045;
   torchLight+=torchColor*attenuation*max(.12,dot(n,delta/distance))*flicker*scene.torches[i].w;
  }
  light+=torchLight*(.5+.5*occlusion);
  // Lava pools glow like a weak, slowly breathing torch spread over their surface: the
  // distance runs to the nearest point of each patch, the facing towards its middle, so the
  // walls of a basin glow hottest where they meet the melt. Nothing below the melt sees it.
  var lavaLight=0.;
  for(var i=0u;i<u32(scene.lavaCount.x);i++){
   let area=scene.lava[i*2u];let info=scene.lava[i*2u+1u];
   let near=vec3f(clamp(p.x,area.x,area.z),info.x,clamp(p.z,area.y,area.w));
   let delta=near-p;let reach=dot(delta,delta);
   if(reach>4.||p.y<info.x-.15){continue;}
   let middle=vec3f(clamp(p.x,area.x+.45,area.z-.45),info.x,clamp(p.z,area.y+.45,area.w-.45))-p;
   let falloff=1.-smoothstep(0.,2.,sqrt(reach));
   let breathe=.88+.12*sin(scene.options.z*1.3+f32(i)*1.7);
   lavaLight+=falloff*falloff*max(.15,dot(n,normalize(middle-vec3f(0.,.02,0.))))*smoothstep(-.15,.03,p.y-info.x)*info.y*breathe;
  }
  light+=vec3f(1.,.2,.025)*lavaLight*(.6+.4*occlusion);
  var bodies:BodyLight;bodies.scale=vec3f(1.);
  bodies=bodyLight(p,up,scene.body0,scene.bodySlots[0].x,own,bodies);bodies=bodyLight(p,up,scene.body1,scene.bodySlots[0].y,own,bodies);
  bodies=bodyLight(p,up,scene.body2,scene.bodySlots[0].z,own,bodies);bodies=bodyLight(p,up,scene.body3,scene.bodySlots[0].w,own,bodies);
  bodies=bodyLight(p,up,scene.body4,scene.bodySlots[1].x,own,bodies);
  var r:Lighting;r.light=light*bodies.scale+bodies.add;r.marks=bodies.marks;r.sun=sun;return r;
 }
 // Height of a belt plate along its length (p in plates): it rises from under the plate
 // behind, then its front edge rolls off in a rounded nose before the short drop of the lip.
 fn beltRelief(p:f32)->f32{
  let f=fract(p);let round=clamp((f-.8)/.18,0.,1.);
  return smoothstep(0.,.3,f)*(1.-.7*round*round)*(1.-smoothstep(.975,1.,f));
 }
 fn orderedThreshold(pixel:vec2f)->f32{
  let bayer=array<f32,16>(0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.);
  let cell=vec2u(pixel)%4u;return (bayer[cell.y*4u+cell.x]+.5)/16.;
 }
 fn boneHighlight(n:vec3f,h:vec3f)->vec3f{return vec3f(.28)*pow(max(0.,dot(n,h)),55.);}
 // Same ivory and socket material as the living prop, fading by pixel coverage in the depth pass.
 @fragment fn remainsFS(o:Out)->@location(0) vec4f{
  if(orderedThreshold(o.clip.xy)>=o.local.x){discard;}
  let n=normalize(o.normal);let h=normalize(normalize(scene.eye.xyz-o.world)+normalize(scene.light.xyz-o.world));
  let lit=dungeonLight(o.world,n,n.y,1.);
  return vec4f(voidFog(o.world,o.color*lit.light+boneHighlight(n,h)+lit.marks),1.);
 }
 // See-through halo: masonry in front of a hidden jelly dissolves in a screen-space disc
 // around it. An ordered dither keeps this an opaque pass; the floor it stands on stays.
 fn halo(frag:vec4f,world:vec3f){
  let right=normalize(vec3f(scene.vp[0].x,scene.vp[1].x,scene.vp[2].x));
  let threshold=orderedThreshold(frag.xy);
  for(var i=0u;i<5u;i++){
   let r=scene.reveal[i];
   if(r.w<=0.||world.y<r.y-.3){continue;}
   let c=scene.vp*vec4f(r.xyz,1.);
   if(frag.z>=c.z/c.w){continue;}
   let e=scene.vp*vec4f(r.xyz+right*.9,1.);
   let centre=vec2f(c.x/c.w*.5+.5,.5-c.y/c.w*.5)*scene.options.xy;
   let edge=vec2f(e.x/e.w*.5+.5,.5-e.y/e.w*.5)*scene.options.xy;
   let d=length(frag.xy-centre)/max(length(edge-centre),1.);
   if(1.-r.w*(1.-smoothstep(.84,.96,d))<threshold){discard;}
  }
 }
 // Dedicated pass for the static masonry keeps the heavier stone code out of solidFS.
 @fragment fn stoneFS(o:Out)->@location(0) vec4f{
  halo(o.clip,o.world);
  let normal=normalize(o.normal);let v=normalize(scene.eye.xyz-o.world);let h=normalize(v+normalize(scene.light.xyz-o.world));
  let uv=o.local.xz;let dx=dpdx(uv);let dy=dpdy(uv);let dp1=dpdx(o.world);let dp2=dpdy(o.world);
  let atlas=textureSampleGrad(stoneAtlas,materialSampler,uv,dx,dy).rgb;let value=dot(atlas,vec3f(.25,.6,.15));
  let stone=stoneSurface(o.world,normal,o.color,atlas,value,vec2f(dpdxFine(value),dpdyFine(value)),uv,dp1,dp2,true,o.material/${STONE_DETAIL});
  let lit=dungeonLight(o.world,stone.normal,normal.y,stone.occlusion);
  // Dark World masonry is colder and greyer, and the painted cracks of some floor stones
  // smoulder with violet magic that breathes slowly, each stone in its own rhythm.
  let dark=scene.mood.x;
  let albedo=mix(stone.albedo,vec3f(dot(stone.albedo,vec3f(.3,.55,.15)))*vec3f(.88,.86,1.),dark*.75);
  var result=albedo*lit.light+vec3f(.045,.05,.06)*pow(max(0.,dot(stone.normal,h)),26.)*lit.sun*stone.occlusion;
  if(dark>0.&&normal.y>.72){
   let cell=floor(o.world.xz+.5);let seed=hash(vec3f(cell.x,cell.y,17.));
   let crack=1.-smoothstep(.09,.17,value);let breathe=.55+.45*sin(scene.options.z*1.1+seed*6.28);
   result+=vec3f(.7,.14,1.8)*crack*step(.4,seed)*breathe*dark*1.6;
  }
  // Optional warm light from far below the level: deep masonry catches it through the fog,
  // most on faces turned down, so the abyss feels like something is burning there.
  let deep=scene.finish.y-o.world.y;
  let flicker=.8+.2*sin(scene.options.z*1.3+o.world.x*.9+o.world.z*1.3);
  let underglow=scene.depthGlow.rgb*smoothstep(2.5,7.,deep)*(1.-smoothstep(8.,11.,deep))*(.15+.85*max(0.,-normal.y)+.2*(1.-abs(normal.y)))*flicker*scene.depthGlow.w*stone.albedo*.9;
  return vec4f(voidFog(o.world,result+lit.marks)+underglow,1.);
 }
 // Silhouette of a jelly behind masonry (drawn with depthCompare 'greater'): a tinted fill
 // with a bright rim, so its shape and colour read through the wall.
 @fragment fn silhouetteFS(o:Out)->@location(0) vec4f{
  let n=normalize(o.normal);
  let v=select(normalize(vec3f(scene.vp[0].z,scene.vp[1].z,scene.vp[2].z)),normalize(scene.eye.xyz-o.world),scene.eye.w>.5);
  let rim=pow(1.-abs(dot(n,v)),2.);
  return vec4f(o.color*(.5+1.6*rim),.28+.5*rim);
 }
 // Outline variant: only the cube's edges, found from the unrounded rest-space surface point
 // (two coordinates at the cube's half size), with no fill on the faces.
 fn cubeEdge(local:vec3f)->f32{
  let a=abs(local)/.38;
  let e=max(max(min(a.x,a.y),min(a.y,a.z)),min(a.x,a.z));
  let aa=max(fwidth(e),.002);return smoothstep(.92-aa,.92+aa,e);
 }
 @fragment fn outlineFS(o:Out)->@location(0) vec4f{
  let line=cubeEdge(o.local);
  if(line<.01){discard;}
  return vec4f(o.color*2.2,line*.95);
 }
 @fragment fn solidFS(o:Out)->@location(0) vec4f{
  // A materialising prop first fills in out of nothing as glowing white (ordered dither: this
  // pass is opaque), then that glow gives way to its own colours.
  let appear=1.-o.local.y;
  if(o.local.y>0.){
   if(orderedThreshold(o.clip.xy)>=smoothstep(0.,.45,appear)){discard;}
  }
  let torchEmber=o.material>31.5&&o.material<32.5;
  let emberStrength=select(1.,scene.torches[min(u32(o.local.x),7u)].w,torchEmber);
  if(torchEmber&&emberStrength<.01){discard;}
  // The belt plates bend n by their relief (bump mapping), so it is a var.
  var n=normalize(o.normal);let v=normalize(scene.eye.xyz-o.world);let l=normalize(scene.light.xyz-o.world);let h=normalize(v+l);
  var color=o.color;var metalWear=0.;
  let uv=o.local.xz;let dx=dpdx(uv);let dy=dpdy(uv);
  let pixel=max(length(dpdx(o.world)),length(dpdy(o.world)));
  // Plan derivatives, for pieces (the finish gem) that work in world xz inside a branch.
  let planDx=dpdx(o.world.xz);let planDy=dpdy(o.world.xz);
  let spikeMetal=o.material>26.5&&o.material<28.5;
  if(spikeMetal){
   // Face-local UVs keep pitting and tool marks attached while spikes slide or mount on walls.
   let socket=o.material>27.5;let texScale=vec2f(select(.83,2.7,socket),.87);let texUV=vec2f(.51,.26)+fract(uv*texScale)*.22;
   let texel=textureSampleGrad(stoneAtlas,materialSampler,texUV,dx*texScale*.22,dy*texScale*.22).rgb;
   let relief=clamp(dot(texel,vec3f(.25,.6,.15))*3.6,0.,1.);
   let edge=min(uv.x-uv.y*.5,1.-uv.y*.5-uv.x);
   let bladeWear=max(1.-smoothstep(.008,.055,edge),smoothstep(.65,.98,uv.y)*.8);
   let socketWear=1.-smoothstep(.025,.09,abs(uv.y-.5));
   metalWear=select(bladeWear,socketWear,socket);
   let root=select(1.-smoothstep(.05,.6,uv.y),smoothstep(.6,.95,uv.y),socket);
   let patina=(1.-smoothstep(.18,.48,relief))*root;
   let footprint=max(length(dx),length(dy));
   let grooves=pow(.5+.5*sin(uv.x*310.+sin(uv.y*18.)*2.),18.)*(1.-smoothstep(.006,.035,footprint));
   color=o.color*(.54+relief*.4)*(1.-grooves*.18);
   color=mix(color,vec3f(.14,.075,.032),patina*.42);
   color=mix(color,o.color*.55+vec3f(.2,.21,.19),metalWear*.5);
  }
  let beltCopper=o.material>36.5&&o.material<37.5;
  if(beltCopper){
   // Worn copper of the conveyor rails: a dark body, bright worn chamfers and joint lips,
   // verdigris and moss gathering in blotches and the joints. local.x runs along the rail
   // (a joint every third of a tile), local.z marks worn edges.
   let segment=fract(o.local.x*3.);let joint=min(segment,1.-segment)/3.;
   let groove=1.-smoothstep(.004,.008+pixel,joint);
   let lip=(1.-smoothstep(.008,.026+pixel,joint))*(1.-groove);
   let atlas=vec2f(.51,.26);let q=o.world.xz+vec2f(o.world.y*.7,-o.world.y*.5);
   let grain=textureSampleGrad(stoneAtlas,materialSampler,atlas+fract(q*2.1)*.22,planDx*.46,planDy*.46).rgb;
   let blotch=textureSampleGrad(stoneAtlas,materialSampler,atlas+fract(q*.43+vec2f(.37,.11))*.22,planDx*.095,planDy*.095).rgb;
   let tone=clamp(dot(grain,vec3f(.25,.6,.15))*3.4,0.,1.);
   let edge=clamp(o.local.z,0.,1.);
   metalWear=clamp(max(max(edge*.7,lip)*smoothstep(.15,.75,tone+edge*.25),smoothstep(.72,.95,tone)*.45),0.,1.);
   // Moss: patchy clumps creeping up from the floor and out of the gaps between blocks,
   // thinner up the sides and only specks on top. The rail's height comes from the world
   // (its base stands on a whole level).
   let base=1.-smoothstep(.0,.07,o.world.y-round(o.world.y));
   let gap=1.-smoothstep(.003,.03,joint);
   let clumps=smoothstep(.5,.7,dot(blotch,vec3f(.25,.6,.15))*3.2);
   let specks=smoothstep(.8,.92,tone)*smoothstep(.55,.7,dot(blotch,vec3f(.25,.6,.15))*3.2);
   let moss=clamp((clumps*(base*1.1+gap*.8+(1.-max(n.y,0.))*.25)+specks*.6)*(1.-edge*.8),0.,1.);
   // A muted bronze-brown body; bare copper shows only where edges and lips are worn.
   var copper=mix(vec3f(.085,.04,.024),vec3f(.2,.09,.048),tone);
   copper=mix(copper,vec3f(.72,.3,.13),metalWear*.85);
   copper=mix(copper,vec3f(.14,.22,.05)*(.7+.6*tone),moss*.85);
   color=copper*(1.-groove*.85);metalWear*=1.-moss;
  }
  if(o.material<.5||(o.material>16.5&&o.material<17.5)){
   let texel=textureSampleGrad(stoneAtlas,materialSampler,uv,dx,dy).rgb;color*=mix(vec3f(clamp(dot(texel,vec3f(.25,.6,.15))*3.6,.38,1.22)),texel*3.6,.2);
  }
  if(o.material>17.5&&o.material<18.5){color*=.86+.14*sin(o.world.y*97.)*sin(o.world.x*113.+o.world.z*113.);}
  if(o.material>10.5&&o.material<11.5){
   let timber=textureSampleGrad(oakTexture,materialSampler,uv,dx,dy).rgb;
   let grain=clamp(.48+dot(timber,vec3f(.25,.6,.15))*3.,.54,1.22);
   color*=mix(vec3f(grain),timber*2.7,.18);
  }
  // Barrel atlas (assets/materials/barrel-atlas.png): 30 is oak, 31 is the iron hoop band.
  if(o.material>29.5&&o.material<31.5){color=textureSampleGrad(barrelTexture,materialSampler,uv,dx,dy).rgb*o.color;}
  // Iron-bound crate atlas (assets/materials/crate-atlas.png): 34 is its oak, 35 its iron.
  if(o.material>33.5&&o.material<35.5){color=textureSampleGrad(crateAtlas,materialSampler,uv,dx,dy).rgb*o.color;}
  if(o.material>11.5&&o.material<12.5){let age=.5+.5*sin(o.world.x*11.+sin(o.world.y*7.))*sin(o.world.z*13.+o.world.y*5.);color=mix(color,vec3f(.065,.125,.095),smoothstep(.67,.95,age)*.32);}
  if(o.material>13.5&&o.material<14.5){let stone=textureSampleGrad(stoneAtlas,materialSampler,uv,dx,dy).rgb;color*=clamp(dot(stone,vec3f(.25,.6,.15))*3.5,.3,1.35);}
  var beltGlow=vec3f(0.);
  if(o.material>15.5&&o.material<16.5){
   let axes=array<vec2f,4>(vec2f(0,1),vec2f(1,0),vec2f(0,-1),vec2f(-1,0));let packed=u32(round(o.local.x));let code=min(packed%16u,11u);
   let axis=axes[code%4u];let side=vec2f(axis.y,-axis.x);
   // An end where the plates wrap round the drum (packed in 64s: 1 the front, 2 the back).
   let wrapEnd=packed/64u;let end=select(-1.,1.,wrapEnd==1u);
   let cell=round(o.world.xz-select(vec2f(0.),axis*end*.1,wrapEnd>0u));
   var across=dot(o.world.xz-cell,side);var along=dot(o.world.xz,axis);
   // A turn (code 4+ from the left, 8+ from the right) fans its plates round the inner corner:
   // along runs over the quarter ring in one tile's length, in step with the belts at both ends.
   let curved=code>3u;let turn=select(1.,-1.,code<8u);let entry=-side*turn;let pivot=cell+side*(turn*.5)+axis*.5;
   if(curved){
    let d=o.world.xz-pivot;across=length(d)-.5;along=dot(cell,entry)-.5+atan2(dot(d,entry),dot(d,-axis))/1.5707963;
   }
   // Over the drum the plates go on round the curve, by the angle of its surface from the top.
   var bend=0.;
   if(wrapEnd>0u){
    bend=clamp(atan2(dot(n.xz,axis)*end,n.y),0.,3.1416);along=dot(cell,axis)+end*(${0.5 - BELT_DRUM}+${BELT_DRUM}*bend);
   }
   let travel=scene.options.z*o.local.z;let track=along-travel;
   // Three tread plates per tile, shaped after the conveyor mockup: each plate's front edge
   // juts forward in a flat-topped step across the middle third, and the plates lie like
   // shingles, each front edge raised over the rear of the plate ahead.
   let w=clamp(across/.4,-1.,1.);let q=track*3.;
   let step=.24*clamp((.52-abs(w))/.25,0.,1.);let p=q-step;let f=fract(p);
   let aa=max(pixel*3.,.004);
   // Rigid plates part over the drum, so their seams open up like petals as they turn under.
   let opening=1.+bend*1.8;let seam=1.-smoothstep(.012*opening,(.03+aa)*opening,min(f,1.-f));
   // A V notch cut into each plate's side midway, where the links hinge, as in the mockup.
   let link=fract(q);let notch=smoothstep(-aa*.4,aa*.4,abs(w)-(.8+.2*abs(link-.5)/.1));
   // Relief: a plate rises gently from its rear (tucked under the plate behind) and ends in a
   // steep lip. Its slope bends the normal; the lip shades the rear of the plate ahead.
   let relief=(1.-smoothstep(.012,.03,pixel))*(1.-smoothstep(.05,.3,bend));
   let e=.006;let slope=(beltRelief(p+e)-beltRelief(p-e))/(2.*e);
   var trackGrad=axis;var acrossGrad=side;
   if(curved){
    let d=o.world.xz-pivot;let r2=max(dot(d,d),1e-4);
    trackGrad=(dot(d,-axis)*entry+dot(d,entry)*axis)/r2/1.5707963;acrossGrad=d/sqrt(r2);
   }
   let stepSlope=select(0.,-.24/.25*sign(w),abs(w)>.27&&abs(w)<.52);
   let gradient=slope*(3.*trackGrad-stepSlope*acrossGrad/.4)*${BELT_RELIEF}*relief;
   n=normalize(n-vec3f(gradient.x,0.,gradient.y));
   let tucked=mix(.5,1.,smoothstep(0.,.24,f));
   // The rounded nose catches a soft sheen just before the lip.
   let nose=smoothstep(.76,.92,f)*(1.-smoothstep(.95,.985,f))*relief;
   let grit=textureSampleGrad(stoneAtlas,materialSampler,vec2f(across*.9,fract(p*.37))*.5+.25,dx,dy).rgb;
   let wear=mix(1.,clamp(dot(grit,vec3f(.25,.6,.15))*3.,.7,1.2),.3);
   // A bold painted chevron per plate, its edges a little chipped, readable from across the
   // room. On a turn each chevron keeps its shape and turns with the belt, so the nearest
   // plates' are tried.
   var chevron=0.;let chip=(dot(grit,vec3f(.25,.6,.15))*3.-.9)*.018*(1.-smoothstep(.004,.012,pixel));
   for(var k=-1;k<=1;k++){
    let n=floor(q)+f32(k);var ahead=q-n-.89;var cw=w;
    if(curved){
     // A tip past either end of the ring lies on the straight belt there, as that belt draws it.
     let s=(n+.89)/3.+travel-dot(cell,entry)+.5;let phi=clamp(s,0.,1.)*1.5707963;
     let radial=-axis*cos(phi)+entry*sin(phi);let tangent=axis*sin(phi)+entry*cos(phi);
     let rel=o.world.xz-pivot-radial*.5-tangent*(s-clamp(s,0.,1.));
     ahead=dot(rel,tangent)*3.;cw=dot(rel,radial)/.4;
    }
    let arrow=abs(ahead+abs(cw));
    chevron=max(chevron,(1.-smoothstep(.14+chip-aa,.14+chip+aa,arrow))*(1.-smoothstep(.47,.5+aa,abs(cw))));
   }
   chevron*=(1.-seam*select(1.,.4,curved))*(1.-notch);
   color=o.color*wear*tucked*(1.+nose*.45)*(1.-seam*.8)*(1.-notch*.62)*(1.-.65*smoothstep(.2,1.5,bend));
   // The chevrons wear the colour of the belt's speed preset (packed above the code in 16s).
   let paints=array<vec3f,${BELT_SPEEDS.length}>(${BELT_SPEEDS.map((p) => `vec3f(${p.paint.join(',')})`).join(',')});
   let paint=paints[min((packed%64u)/16u,${BELT_SPEEDS.length - 1}u)];
   // Matte paint, a little chalky, with only a faint glow to keep it readable in the dark.
   let matte=mix(paint,vec3f(dot(paint,vec3f(.3,.55,.15)))*vec3f(1.,.9,.8),.22);
   color=mix(color,matte*(.8+.2*wear),chevron);
   beltGlow=matte*vec3f(.2,.16,.12)*chevron;
  }
  let lit=dungeonLight(o.world,n,n.y,1.);let light=lit.light;let marks=lit.marks;
  var result=color*light+beltGlow;
  if(o.material>16.5&&o.material<17.5){result+=color*.22;}
  if(o.material>.5&&o.material<1.5){result+=boneHighlight(n,h);}
  if(o.material>25.5&&o.material<26.5){let rim=pow(1.-max(0.,dot(n,v)),1.6);result=o.color*(.22+rim*1.25)+vec3f(1.5,1.5,1.4)*pow(max(0.,dot(n,h)),36.);}
  if(o.material>3.5&&o.material<4.5){result=color*(1.4+sin(scene.options.z*4.)*.08);}
  if(o.material>32.5&&o.material<33.5){result=color*1.4;}
  if(o.material>35.5&&o.material<36.5){let f=fract(o.local.x);result=color*(.8+3.2*exp(-pow((f-.5)*9.,2.)));}
  if(torchEmber){result=mix(color,vec3f(.55,.16,1.)*dot(color,vec3f(.45,.4,.15))*1.3,scene.mood.x)*(1.4+sin(scene.options.z*4.)*.08)*emberStrength;}
  if(o.material>11.5&&o.material<12.5){result+=vec3f(.56,.4,.21)*pow(max(0.,dot(n,h)),45.);}
  if(o.material>30.5&&o.material<31.5){result+=vec3f(.5,.36,.3)*pow(max(0.,dot(n,h)),40.);}
  if(o.material>34.5&&o.material<35.5){result+=environment(reflect(-v,n))*.06+vec3f(.55,.5,.45)*pow(max(0.,dot(n,h)),38.)*lit.sun;}
  if(o.material>13.5&&o.material<14.5){result+=color*.12+vec3f(.18)*pow(max(0.,dot(n,h)),80.);}
  if(beltCopper){
   let gloss=pow(max(0.,dot(n,h)),mix(20.,70.,metalWear));let tint=mix(vec3f(.85,.45,.25),vec3f(1.,.78,.58),metalWear);
   result+=environment(reflect(-v,n))*tint*mix(.04,.16,metalWear)+tint*gloss*mix(.2,.75,metalWear)*lit.sun;
  }
  if(spikeMetal){
   let reflected=environment(reflect(-v,n));let gloss=pow(max(0.,dot(n,h)),mix(32.,85.,metalWear));
   result+=reflected*mix(.045,.12,metalWear)+vec3f(.36,.33,.27)*gloss*lit.sun;
  }
  if(o.material>4.5&&o.material<5.5){let portal=scene.portals[u32(o.local.x)];let activation=portal.animation.x;let charge=portal.position.w;let delta=o.world.xz-portal.position.xz;let radius=length(delta);let swirl=.5+.5*sin(atan2(delta.y,delta.x)*3.-radius*35.+portal.animation.y);let tint=mix(mix(vec3f(.19,.21,.24),color,.16),color,activation);result=(tint*(.55+swirl*mix(.35,1.8,activation))+vec3f(.06)*exp(-radius*12.))*mix(.7,.55+charge*1.9,activation);}
  if(o.material>7.5&&o.material<8.5){let portal=scene.portals[u32(o.local.x)];result=mix(mix(vec3f(.16,.18,.2),color,.12),color*(.65+portal.position.w*2.8),portal.animation.x);}
  if(o.material>9.5&&o.material<10.5){
   // Finish gem (goalGem): one flat quad flush with the floor that fakes a cut crystal by
   // parallax, the stone of its setting seen through the tint and the rune set inside it.
   let goalIndex=u32(o.local.x);let goal=scene.goals[goalIndex];let charge=goal.position.w;let tint=goal.color.rgb;
   let glyph=u32(max(o.local.z-3.,0.)+.5);let gp=o.world.xz-goal.position.xz;
   let ray=-v.xz/max(v.y,.3);let gemHalf=.4;
   let cell=abs(gp)/gemHalf;let outer=max(cell.x,cell.y);let gaa=max(pixel/gemHalf,.004);
   // Interior mapping: follow the view ray into the setting, a box gemHalf wide and .14 deep,
   // and shade what it meets first: its stone floor or one of its shadowed stone walls.
   let into=-v;let down=max(-into.y,.04);let depth=.14;
   let wallT=(sign(into.xz)*gemHalf-gp)/select(into.xz,vec2f(1e-4),abs(into.xz)<vec2f(1e-4));
   let hitT=min(depth/down,min(wallT.x,wallT.y));
   let hit=vec3f(gp.x,0.,gp.y)+into*hitT;
   let onWall=hitT<depth/down-1e-4;let wallX=wallT.x<wallT.y;
   // Walls lay their run along the side and their height down the setting.
   let wallCoord=vec2f(select(hit.x,hit.z,wallX)/(2.*gemHalf)+.5,clamp(-hit.y/depth,0.,1.)*depth/(2.*gemHalf));
   let floorCoord=hit.xz/(2.*gemHalf)+.5;
   let bottomUV=(select(vec2f(1.02),vec2f(2.02,1.02),onWall)+clamp(select(floorCoord,wallCoord,onWall),vec2f(0.),vec2f(1.))*.96)/4.;
   let gradScale=.96/(8.*gemHalf)*select(1.,2.,onWall);
   let stone=textureSampleGrad(stoneAtlas,materialSampler,bottomUV,planDx*gradScale,planDy*gradScale).rgb;
   // Walls darken towards the floor, the floor towards its walls.
   let wallShade=select(1.-.25*smoothstep(.7,1.,max(abs(hit.x),abs(hit.z))/gemHalf),.55-.25*clamp(-hit.y/depth,0.,1.),onWall);
   let stoneLight=clamp(dot(stone,vec3f(.25,.6,.15))*3.6,.3,1.3)*wallShade;
   // A step cut: a flat table framed by four sloping crown facets, split along the diagonals.
   let crown=smoothstep(.66-gaa,.66+gaa,outer);
   let side=select(vec2f(0.,sign(gp.y)),vec2f(sign(gp.x),0.),cell.x>=cell.y);
   let facet=normalize(mix(vec3f(0,1,0),normalize(vec3f(side.x,2.4,side.y)),crown));
   let seams=max(1.-smoothstep(0.,gaa*1.5,abs(outer-.66)),(1.-smoothstep(0.,gaa*1.5,abs(cell.x-cell.y)))*crown);
   let fresnelGem=pow(1.-max(dot(facet,v),0.),4.);
   var gem=tint*(stoneLight*stoneLight*.26*light*(1.-crown*.3)+mix(.04,.8,charge)*(1.-outer*.5));
   // The rune hangs a little below the table: a bright core with a soft halo through the crystal.
   let runeP=gp+ray*.05;let rd=runeDistance(runeP,glyph);let raa=max(pixel,.002);
   let core=1.-smoothstep(.013-raa,.013+raa,rd);let halo=exp(-rd*38.)*.45;
   let strokePosition=clamp((runeP.y+.42)/.84,0.,1.);
   let inscribed=(1.-smoothstep(scene.finish.x-.025,scene.finish.x+.025,strokePosition))*smoothstep(0.,.04,scene.finish.x)*step(0.,scene.goalSlots[goalIndex/4u][goalIndex%4u]);
   // Idle runes keep a soft neon glow, so every finish reads at a glance.
   let pulse=.93+.07*sin(scene.options.z*2.2+o.local.x*1.7);
   gem+=tint*((core+halo)*mix(1.5,3.,charge)*pulse+core*inscribed*3.);
   gem+=environment(reflect(-v,facet))*(.05+fresnelGem*.4)+vec3f(.9,.88,.8)*pow(max(dot(facet,h),0.),90.)*lit.sun;
   gem=mix(gem,tint*.6+vec3f(.25),seams*.35);
   // A dark hairline where the gem meets the stone.
   result=gem*mix(1.,.25,smoothstep(.975-gaa,.985,outer));
  }
  if(o.material>28.5&&o.material<29.5){
   // World coordinates carry the crust and the flow across adjoining tiles.
   let t=scene.options.z;let q=o.world.xz;let aa=clamp(pixel,.001,.07);
   let warp=vec2f(sin(q.y*2.3+t*.16)+sin(q.y*6.1+q.x*3.7)*.9,sin(q.x*2.1-t*.13)+sin(q.x*5.7-q.y*4.3)*.9)*.11;
   let plates=lavaCells(q*1.9+warp);
   let rock=lavaNoise(q*12.+warp*2.);
   let grain=lavaNoise(q*36.);
   let fine=1.-smoothstep(.006,.024,pixel);
   let edge=min(.50-plates.x,(plates.y-.095)*.62)+(rock.x-.5)*.12+(grain.x-.5)*.03*fine;
   let plate=smoothstep(-aa,aa,edge);
   // The height field bends the light over the rock's dome and across smaller ridges.
   let rockSlope=plates.zw*.95+rock.yz*.48+grain.yz*.24*fine;
   let rockNormal=normalize(n-vec3f(rockSlope.x,0.,rockSlope.y));
   let matte=.30+.84*max(dot(rockNormal,l),0.);
   let rockGlint=pow(max(dot(rockNormal,h),0.),24.)*.17;
   let lip=1.-smoothstep(.005,.07,edge);
   let crust=mix(vec3f(.027,.016,.012),vec3f(.065,.034,.022),rock.x)*matte;
   let hotCrust=crust+vec3f(.24,.028,.004)*lip+vec3f(.44,.28,.18)*rockGlint;
   // A thin moving skin reflects light. The glow below it is sampled through the refracted
   // view ray, so the currents shift under the surface as the camera moves.
   let skin=lavaNoise(q*8.+warp*3.+vec2f(t*.28,-t*.17));
   let liquidSlope=skin.yz*.18*(1.-smoothstep(.02,.06,pixel));
   let liquidNormal=normalize(n-vec3f(liquidSlope.x,0.,liquidSlope.y));
   let ray=refract(-v,liquidNormal,.74);
   let depth=q+ray.xz*(.17/max(-ray.y,.25));
   let current=lavaNoise(depth*5.6+warp*3.+vec2f(-t*.14,t*.10)).x;
   let pockets=lavaNoise(depth*11.+vec2f(current*1.4+t*.08,-t*.13)).x;
   let heat=smoothstep(.23,.78,current*.72+pockets*.28);
   let deepMelt=mix(vec3f(.63,.036,.004),vec3f(1.8,.42,.042),heat);
   let film=mix(vec3f(.36,.041,.008),vec3f(1.0,.18,.021),skin.x);
   let facing=clamp(dot(liquidNormal,v),0.,1.);
   let surfaceOpacity=.19+.48*pow(1.-facing,3.)+.13*skin.x;
   let liquidGlint=pow(max(dot(liquidNormal,h),0.),55.)*.32;
   let molten=mix(deepMelt,film,surfaceOpacity)+vec3f(.82,.62,.39)*liquidGlint;
   result=mix(molten,hotCrust,plate);
   // The melt shies away from stone: next to a wall or rim a narrow, hard-edged shadow gap
   // opens, with a thin brighter crest just before it. The vertex colour holds
   // bits of the closed sides (r), which of them are rims (g) and the inner corner stones (b);
   // uv is the cell centre (see lavaPool).
   let d=o.world.xz-o.local.xz;let closed=u32(o.color.r+.5);let rims=u32(o.color.g+.5);let stones=u32(o.color.b+.5);
   let sides=array<vec2f,4>(vec2f(1,0),vec2f(-1,0),vec2f(0,1),vec2f(0,-1));
   var gap=9.;
   for(var k=0u;k<4u;k++){
    if((closed&(1u<<k))!=0u){gap=min(gap,select(.515,${0.5 - CURB},(rims&(1u<<k))!=0u)-dot(d,sides[k]));}
   }
   let corners=array<vec2f,4>(vec2f(1,1),vec2f(1,-1),vec2f(-1,1),vec2f(-1,-1));
   for(var k=0u;k<4u;k++){
    if((stones&(1u<<k))!=0u){gap=min(gap,length(max(vec2f(${0.5 - CURB})-d*corners[k],vec2f(0.))));}
   }
   let shore=gap+(rock.x-.5)*.018;
   let groove=1.-smoothstep(.014-aa*.3,.029+aa*.3,shore);
   let crestDistance=(shore-.044)/(.012+aa*.3);
   let crest=exp(-crestDistance*crestDistance);
   result=mix(result+vec3f(.42,.105,.012)*crest*(.3+.7*skin.x),vec3f(.02,.004,.002),groove*.96);
   return vec4f(result,1.);
  }
  let glow=vec3f(2.4,2.35,2.2)*(.8+.2*max(0.,dot(n,v)));
  // Rune threads (36) fade in and out through the dither alone, in their own colour.
  let settled=select(smoothstep(.45,1.,appear),1.,o.material>35.5&&o.material<36.5);
  return vec4f(voidFog(o.world,mix(glow,result+marks,settled)),1.);
 }
 fn energyRune(p:vec2f,glyph:u32)->f32{
  if(glyph==4u){return runeDistance(p*.45,4u)/.45;}
  if(glyph==0u){
   let a=vec2f(0,-.63);let b=vec2f(.58,.43);let c=vec2f(-.58,.43);
   let outer=min(runeSegment(p,a,b),min(runeSegment(p,b,c),runeSegment(p,c,a)));
   let inner=min(runeSegment(p,a*.35,b*.35),min(runeSegment(p,b*.35,c*.35),runeSegment(p,c*.35,a*.35)));
   return min(outer,inner);
  }
  if(glyph==1u){return min(abs(length(p)-.51),max(0.,length(p)-.065));}
  if(glyph==2u){let d=abs(p.x)+abs(p.y);return min(abs(d-.66),abs(d-.15))*.7071;}
  var distance=abs(length(p)-.29);
  for(var i=0;i<8;i++){let a=f32(i)*.785398;let axis=vec2f(cos(a),sin(a));distance=min(distance,runeSegment(p,axis*.43,axis*.61));}
  return distance;
 }
 @fragment fn crystalFS(o:Out)->@location(0) vec4f{
  let n=normalize(o.normal);let v=normalize(scene.eye.xyz-o.world);let l=normalize(scene.light.xyz-o.world);
  let fresnel=pow(1.-abs(dot(n,v)),3.);let reflection=environment(reflect(-v,n));let gloss=pow(abs(dot(n,normalize(v+l))),80.);
  let uv=o.local.xz;let edge=min(min(uv.x,1.-uv.x),min(uv.y,1.-uv.y));let aa=max(.002,length(fwidth(uv))*.6);
  let seam=1.-smoothstep(.008-aa,.016+aa,edge);let lit=.45+max(0.,dot(n,l))*.55;
  let color=o.color*(lit+fresnel*.7)+reflection*(.12+fresnel*.28)+vec3f(1.4,1.65,1.9)*(gloss*.7+seam*.17);
  return vec4f(color,.23+fresnel*.23+seam*.17);
 }
 @fragment fn phaseFS(o:Out)->@location(0) vec4f{
  let uv=o.local.xz;let aa=max(.002,length(fwidth(uv))*.6);
  if(o.material>24.5){let radius=length(uv);let glow=exp(-radius*radius*3.5)*(1.-smoothstep(.55,1.,radius));return vec4f(o.color*2.4,glow*.18);}
  if(o.material>18.5){
   let distance=energyRune(uv,u32(round(o.material-19.)));
   let stroke=1.-smoothstep(.047-aa,.047+aa,distance);let halo=exp(-distance*14.);
   return vec4f(o.color*3.2+vec3f(.26,.2,.12),min(.97,stroke*.86+halo*.42));
  }
  let n=normalize(o.normal);let v=normalize(scene.eye.xyz-o.world);let l=normalize(scene.light.xyz-o.world);
  let edge=1.-max(abs(uv.x),abs(uv.y));let rim=1.-smoothstep(.025,.17,edge);let lip=1.-smoothstep(.012,.055,edge);
  let fresnel=pow(1.-abs(dot(n,v)),3.);let reflection=environment(reflect(-v,n));
  let haze=.5+.5*sin(o.world.y*9.+sin(o.world.x*7.+scene.options.z*.3)+sin(o.world.z*8.-scene.options.z*.2));
  let bead=length((abs(uv)-vec2f(.66,.65))*vec2f(1.,1.25));let inclusions=exp(-abs(bead-.043)*100.);
  let gloss=pow(max(0.,dot(n,normalize(v+l))),110.);
  let color=o.color*(.6+max(0.,dot(n,l))*.3+rim*1.65+fresnel*.7+inclusions*.9)+reflection*(.08+fresnel*.18)+vec3f(1.5,1.65,1.8)*gloss;
  return vec4f(color,.18+rim*.25+lip*.09+fresnel*.1+inclusions*.12+haze*.018);
 }
 @fragment fn effectFS(o:Out)->@location(0) vec4f{
  let n=normalize(o.normal);let v=normalize(scene.eye.xyz-o.world);let l=normalize(scene.light.xyz-o.world);
  let fresnel=pow(1.-abs(dot(n,v)),3.);
  var color=o.color*(.5+.65*max(0.,dot(n,l)))+o.color*fresnel*.7;
  color+=vec3f(1.8,1.9,1.6)*pow(max(0.,dot(n,normalize(v+l))),85.);
  if(o.material>6.5&&o.material<14.5){color=o.color*2.2+vec3f(.16)*fresnel;}
  if(o.material>14.5){color=o.color*(.55+.7*max(0.,dot(n,l)));}
  if(o.material>15.5&&o.material<16.5){let edge=min(min(o.local.x,1.-o.local.x),min(o.local.z,1.-o.local.z));let rim=1.-smoothstep(.035,.16,edge);return vec4f(color*(.75+rim*1.8)+vec3f(.18,.32,.48)*rim,.14+rim*.44+fresnel*.08);}
  return vec4f(color,clamp(o.local.x,0.,1.));
 }
 `;
