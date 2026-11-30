export const skin = `
 @group(1) @binding(0) var behind:texture_2d<f32>;
 @group(1) @binding(1) var backFaces:texture_2d<f32>;
 @group(1) @binding(2) var linearSampler:sampler;
 // Embedded ivory marks use rest coordinates, so they stretch with the actual gel.
 fn inlay(p:vec3f)->f32{return pipShape(p).x;}
 // Dice face of a rest-space point and its 2D face coordinates; opposite faces sum to seven:
 // +Y/-Y = 1/6, +Z/-Z = 2/5, +X/-X = 3/4. Returns (mask, offset from the nearest pip centre / radius).
 fn pipShape(p:vec3f)->vec3f{
  let a=abs(p);var face=p.xy;var count=select(5u,2u,p.z>=0.);
  if(a.x>=a.y&&a.x>=a.z){face=p.zy;count=select(4u,3u,p.x>=0.);}
  else if(a.y>=a.z){face=p.xz;count=select(6u,1u,p.y>=0.);}
  var nearest=vec2f(10.);
  if(count%2u==1u){nearest=face;}
  if(count==2u||count==3u){
   for(var k=-1.;k<=1.;k+=2.){let d=face-vec2f(k*.185);if(length(d)<length(nearest)){nearest=d;}}
  }
  if(count>=4u){let d=(abs(face)-vec2f(.185))*sign(face);if(length(d)<length(nearest)){nearest=d;}}
  if(count==6u){let d=vec2f((abs(face.x)-.185)*sign(face.x),face.y);if(length(d)<length(nearest)){nearest=d;}}
  let radius=.058;let distance=length(nearest);
  let aa=max(.0015,fwidth(distance)*.8);
  return vec3f(1.-smoothstep(radius-aa,radius+aa,distance),nearest/radius);
 }
 // Lifts a 2D face-frame vector back into rest space (inverse of the face pick in pipShape).
 fn faceToLocal(p:vec3f,v:vec2f)->vec3f{
  let a=abs(p);
  if(a.x>=a.y&&a.x>=a.z){return vec3f(0.,v.y,v.x);}
  if(a.y>=a.z){return vec3f(v.x,0.,v.y);}
  return vec3f(v.x,v.y,0.);
 }
 // Pips are bowls pressed into the gel. Height h=-depth*(1-x^2)^2 with x=offset/radius:
 // returns the rest-space gradient of h, steepest on the bowl wall and flat at rim and floor.
 fn pipSlope(p:vec3f,pip:vec3f)->vec3f{
  let x2=dot(pip.yz,pip.yz);if(x2>=1.){return vec3f(0.);}
  let depth=.07;let radius=.058;
  return faceToLocal(p,pip.yz*(4.*depth/radius)*(1.-x2));
 }
 // Bump mapping without tangents (Mikkelsen 2010): the rest-space slope is turned into
 // screen-space height derivatives, then into a world normal tilt. Works on the deformed gel.
 fn bumpNormal(n:vec3f,world:vec3f,slope:vec3f,local:vec3f)->vec3f{
  let dwx=dpdx(world);let dwy=dpdy(world);
  let dhx=dot(slope,dpdx(local));let dhy=dot(slope,dpdy(local));
  let r1=cross(dwy,n);let r2=cross(n,dwx);let det=dot(dwx,r1);
  let tilted=abs(det)*n-sign(det)*(dhx*r1+dhy*r2);
  return select(n,normalize(tilted),abs(det)>1e-14&&dot(tilted,tilted)>0.);
 }
 // How strongly each jelly's gel (material 2 + slot) absorbs red, green and blue per unit depth.
 fn gelAbsorption(material:f32)->vec3f{
  var absorption=select(vec3f(2.1,.13,1.95),vec3f(2.9,1.7,.12),material>2.5);
  if(material>3.5){absorption=vec3f(.13,2.35,2.8);}
  if(material>4.5){absorption=vec3f(.75,2.8,.13);}
  if(material>5.5){absorption=vec3f(.12,.4,3.1);}
  return absorption;
 }
 // Pieces of a shattered jelly (material 40 + slot) wear its skin in two blended draws:
 // chunkTintFS multiplies what lies behind by the gel's transmission, then chunkGlowFS adds
 // its pigment, room reflection, rim and glints, with the same terms as skinFS.
 // local.x fades the piece out, local.z is its depth.
 struct Gel { transmission:vec3f, glow:vec3f };
 fn chunkGel(o:Out)->Gel{
  // The prism skin's pieces (45 + slot) split the light like the body does (cmykPrismSkin).
  let prism=o.material>44.5;let slot=o.material-select(40.,45.,prism);let pigment=gelPigment(slot);
  let n=normalize(o.normal);let ray=select(normalize(vec3f(scene.vp[0].z,scene.vp[1].z,scene.vp[2].z)),normalize(o.world-scene.eye.xyz),scene.eye.w>.5);
  let facing=max(0.,dot(n,-ray));
  // Grazing views cross more gel, as at the jelly's own edges.
  let thick=max(.03,o.local.z*(.7+.8*(1.-facing)));
  var transmission=exp(-gelAbsorption(2.+slot)*thick*1.2);
  let f=.025+.975*pow(1.-facing,5.);let mirror=min(.85,f*.78+.025);
  var glow=pigment*(1.-transmission)*.55*(1.-mirror)+environment(reflect(ray,n))*mirror;
  glow+=pigment*pow(1.-facing,3.)*.34;
  let l=normalize(scene.light.xyz-o.world);let h=normalize(l-ray);
  glow+=(vec3f(1.25,1.15,.95)+pigment*.3)*pow(max(0.,dot(n,h)),260.);
  glow+=pigment*.07+pigment*.28*pow(max(0.,dot(-n,l)),2.)*exp(-thick*2.);
  if(prism){
   let w=pow(abs(n),vec3f(1.4));let axisW=w/max(dot(w,vec3f(1.)),.001);
   let phase=dot(o.world,ray)*5.2+facing*3.1+thick*2.4;
   let cFilter=mix(vec3f(1.),vec3f(.05,.96,1.),clamp(axisW.x*1.15+.24*sin(phase),0.,1.));
   let mFilter=mix(vec3f(1.),vec3f(1.,.06,.92),clamp(axisW.y*1.15+.24*sin(phase+2.094),0.,1.));
   let yFilter=mix(vec3f(1.),vec3f(1.,.95,.06),clamp(axisW.z*1.15+.24*sin(phase+4.188),0.,1.));
   let spectrum=.5+.5*cos(phase*1.35+vec3f(0.,2.094,4.188));
   transmission=cFilter*mFilter*yFilter;
   glow=transmission*.16+spectrum*(.12+.38*pow(1.-facing,2.1))+environment(reflect(ray,n))*mirror
    +(vec3f(1.25,1.2,1.15)+spectrum*.45)*pow(max(0.,dot(n,h)),240.);
  }
  let fog=smoothstep(.05,1.2,scene.finish.y-o.world.y)*.96;let fade=clamp(o.local.x,0.,1.);
  var g:Gel;
  g.transmission=mix(vec3f(1.),transmission*(1.-mirror)*(1.-fog),fade);
  g.glow=mix(glow,VOID_COLOR,fog)*fade;
  return g;
 }
 @fragment fn chunkTintFS(o:Out)->@location(0) vec4f{return vec4f(chunkGel(o).transmission,1.);}
 @fragment fn chunkGlowFS(o:Out)->@location(0) vec4f{return vec4f(chunkGel(o).glow,0.);}
 // The far side of a cube jelly, with its pips' backs for the front to show through. Cube
 // lattices always come through softVS; the first player's other shapes take customBackFS,
 // so this must not ask the scene which shape that player has: every cube needs its pips.
 @fragment fn backFS(o:Out)->@location(0) vec4f{return vec4f(o.world,1.+inlay(o.local));}
 @fragment fn customBackFS(o:Out)->@location(0) vec4f{return vec4f(o.world,1.);}
 fn jellySkin(o:Out,allowPips:bool,allowBevel:bool)->vec3f{
  let n=normalize(o.normal);let ray=select(normalize(vec3f(scene.vp[0].z,scene.vp[1].z,scene.vp[2].z)),normalize(o.world-scene.eye.xyz),scene.eye.w>.5);let uv=o.clip.xy/scene.options.xy;
  let back=textureSampleLevel(backFaces,linearSampler,uv,0.);var thick=max(.03,length(back.xyz-o.world));
  let inside=refract(ray,n,1./1.38);let estimated=o.world+inside*thick;
  let exitClip=scene.vp*vec4f(estimated,1);let exitUV=vec2f(exitClip.x/exitClip.w*.5+.5,.5-exitClip.y/exitClip.w*.5);
  let exit=textureSampleLevel(backFaces,linearSampler,clamp(exitUV,vec2f(.001),vec2f(.999)),0.);
  if(exit.w>.5){thick=clamp(dot(exit.xyz-o.world,inside),.03,1.4);}
  var refractedUV=mix(uv,exitUV,.55);refractedUV=clamp(refractedUV,vec2f(.002),vec2f(.998));
  let pigment=o.color;
  let transmission=exp(-gelAbsorption(o.material)*thick*1.2);
  let background=textureSampleLevel(behind,linearSampler,refractedUV,0.).rgb;
  var color=background*transmission+pigment*(1.-transmission)*.55;
  let farInlay=clamp(exit.w-1.,0.,1.);
  color=mix(color,vec3f(.85,.82,.75)*transmission+pigment*.11,farInlay*.3);
  let toLight=normalize(scene.light.xyz-o.world);
  let l=normalize(scene.light.xyz-o.world);let h=normalize(l-ray);
  var bn=n;
  if(allowPips){
   // White pips are hollows: the bumped normal drives their shading, reflection and glint,
   // so the light side of each bowl falls into shadow and the far wall catches the light.
   let pip=pipShape(o.local);
   bn=bumpNormal(n,o.world,pipSlope(o.local,pip),o.local);
   let x=length(pip.yz);let centre=1.-min(x*x,1.);
   // The paint spills a little past the hole onto the flat face around it.
   let spill=1.13;let aa=max(.02,fwidth(x)*.8);
   let paint=max(pip.x,1.-smoothstep(spill-aa,spill+aa,x));
   // Soft shading only: walls turned from the light dim gently instead of going dark.
   let lit=.6+.55*max(0.,dot(bn,toLight))-.28*max(0.,dot(n,toLight)-dot(bn,toLight));
   let dimple=vec3f(.96,.94,.89)*max(lit,.36)*(1.-.06*centre);
   color=mix(color,dimple+pigment*.12,paint*.92);
   // Matte paint barely mirrors the room; otherwise grazing views fill the bowls with dark reflections.
   let f=.025+.975*pow(1.-max(0.,dot(bn,-ray)),5.);
   color=mix(color,environment(reflect(ray,bn)),min(.85,f*.78+.025)*(1.-.6*paint));
   // A faint inner glow, tinted by the gel, with a short halo onto the surrounding jelly.
   let halo=exp(-max(x-spill,0.)*5.)*(1.-paint);
   color+=(vec3f(1.,.96,.88)*.1+pigment*.14)*paint+pigment*.1*halo;
  }else{
   let f=.025+.975*pow(1.-max(0.,dot(n,-ray)),5.);
   color=mix(color,environment(reflect(ray,n)),min(.85,f*.78+.025));
  }
  color+=pigment*pow(1.-max(0.,dot(n,-ray)),3.)*.34;
  // A tight glint: flat faces would otherwise flare white across their whole area.
  color+=(vec3f(1.25,1.15,.95)+pigment*.3)*pow(max(0.,dot(bn,h)),260.);
  color+=pigment*.07;
  color+=pigment*.28*pow(max(0.,dot(-n,l)),2.)*exp(-thick*2.);
  let bevelMask=select(0.,1.,allowBevel);
  // Glassy rounded edges catch light; a thin band along the bevel crest.
  let a=abs(o.local);let edge=.38-(a.x+a.y+a.z-max(a.x,max(a.y,a.z))-min(a.x,min(a.y,a.z)));
  let R=.085;let band=1.-smoothstep(R*.15,R*.6,edge);
  let facing=pow(1.-max(0.,dot(n,-ray)),1.4);
  color+=(vec3f(1.,.98,.93)*(.04+.4*smoothstep(-.1,.9,n.y))+pigment*.18)*band*(.3+.35*facing+.3*max(0.,dot(n,l)))*bevelMask;
  // Light scattered inside the gel pools near its base.
  color+=pigment*.16*(1.-smoothstep(-.38,.06,o.local.y));
  return color;
 }
 @fragment fn skinFS(o:Out)->@location(0) vec4f{
  return vec4f(voidFog(o.world,jellySkin(o,true,true)),1.);
 }
 fn skinWoodGrain(p:vec3f,weight:vec3f)->vec3f{
  let a=textureSampleLevel(oakTexture,materialSampler,p.zy*vec2f(.61,.74)+vec2f(.46,.49),0.).rgb;
  let b=textureSampleLevel(oakTexture,materialSampler,p.zx*vec2f(.6,.79)+vec2f(.52,.49),0.).rgb;
  let c=textureSampleLevel(oakTexture,materialSampler,p.yx*vec2f(.65,.8)+vec2f(.45,.47),0.).rgb;
  return a*weight.x+b*weight.y+c*weight.z;
 }
 fn skinStoneGrain(p:vec3f,weight:vec3f)->vec3f{
  let uv=clamp(p+.5,vec3f(.012),vec3f(.988));
  let a=textureSampleLevel(stoneAtlas,materialSampler,(vec2f(0.,2.)+uv.zy)*.25,0.).rgb;
  let b=textureSampleLevel(stoneAtlas,materialSampler,(vec2f(2.,1.)+uv.xz)*.25,0.).rgb;
  let c=textureSampleLevel(stoneAtlas,materialSampler,(vec2f(1.,0.)+uv.xy)*.25,0.).rgb;
  return a*weight.x+b*weight.y+c*weight.z;
 }
 fn skinNumeralUV(index:u32,cellUV:vec2f)->vec2f{
  let col=f32(index%5u);let row=f32(index/5u);
  return (vec2f(col,row)+clamp(cellUV,vec2f(.005),vec2f(.995)))/vec2f(5.,4.);
 }
 fn skinInlayShade(paint:vec3f,bowl:vec3f,rim:f32,world:vec3f,h:vec3f,ray:vec3f,marks:vec3f,own:f32)->vec3f{
  let lit=dungeonLightOn(world,bowl,bowl.y,1.,own);
  let refl=environment(reflect(ray,bowl));
  return paint*(.1+lit.light*.92)*rim+refl*.025+vec3f(1.,.88,.71)*pow(max(0.,dot(bowl,h)),68.)*.29+marks;
 }
 fn cmykPrismSkin(o:Out,allowPips:bool)->vec3f{
  let n=normalize(o.normal);
  let ray=select(normalize(vec3f(scene.vp[0].z,scene.vp[1].z,scene.vp[2].z)),normalize(o.world-scene.eye.xyz),scene.eye.w>.5);
  let uv=o.clip.xy/scene.options.xy;
  let back=textureSampleLevel(backFaces,linearSampler,uv,0.);
  var thick=max(.04,length(back.xyz-o.world));
  let insideR=refract(ray,n,1./1.22);
  let insideG=refract(ray,n,1./1.48);
  let insideB=refract(ray,n,1./1.78);
  let twist=cross(n,o.local)*.16;
  let cR=scene.vp*vec4f(o.world+(insideR+twist)*thick,1.);
  let cG=scene.vp*vec4f(o.world+insideG*thick,1.);
  let cB=scene.vp*vec4f(o.world+(insideB-twist)*thick,1.);
  let exitUVR=vec2f(cR.x/cR.w*.5+.5,.5-cR.y/cR.w*.5);
  let exitUVG=vec2f(cG.x/cG.w*.5+.5,.5-cG.y/cG.w*.5);
  let exitUVB=vec2f(cB.x/cB.w*.5+.5,.5-cB.y/cB.w*.5);
  let exit=textureSampleLevel(backFaces,linearSampler,clamp(exitUVG,vec2f(.001),vec2f(.999)),0.);
  if(exit.w>.5){thick=clamp(dot(exit.xyz-o.world,insideG),.04,1.4);}
  let bgR=textureSampleLevel(behind,linearSampler,clamp(mix(uv,exitUVR,.86),vec2f(.002),vec2f(.998)),0.).r;
  let bgG=textureSampleLevel(behind,linearSampler,clamp(mix(uv,exitUVG,.86),vec2f(.002),vec2f(.998)),0.).g;
  let bgB=textureSampleLevel(behind,linearSampler,clamp(mix(uv,exitUVB,.86),vec2f(.002),vec2f(.998)),0.).b;
  let background=vec3f(bgR,bgG,bgB);
  let dir=abs(normalize(o.local+insideG*.42));
  let w=pow(dir,vec3f(1.4));
  let axisW=w/max(dot(w,vec3f(1.)),.001);
  let phase=dot(o.local,ray)*5.2+dot(n,-ray)*3.1+thick*2.4;
  let cFilter=mix(vec3f(1.),vec3f(.05,.96,1.),clamp(axisW.x*1.15+.24*sin(phase),0.,1.));
  let mFilter=mix(vec3f(1.),vec3f(1.,.06,.92),clamp(axisW.y*1.15+.24*sin(phase+2.094),0.,1.));
  let yFilter=mix(vec3f(1.),vec3f(1.,.95,.06),clamp(axisW.z*1.15+.24*sin(phase+4.188),0.,1.));
  let prismFilter=cFilter*mFilter*yFilter;
  let kDepth=smoothstep(.24,1.05,thick)*(1.-max(prismFilter.r,max(prismFilter.g,prismFilter.b))*.45);
  let spectrum=.5+.5*cos(phase*1.35+vec3f(0.,2.094,4.188));
  let facing=max(0.,dot(n,-ray));
  var color=background*prismFilter*(1.-kDepth*.32)+prismFilter*.16+spectrum*(.12+.38*pow(1.-facing,2.1));
  let l=normalize(scene.light.xyz-o.world);let h=normalize(l-ray);
  var bn=n;
  var pipPaint=0.;
  if(allowPips){
   let pip=pipShape(o.local);
   bn=bumpNormal(n,o.world,pipSlope(o.local,pip),o.local);
   let x=length(pip.yz);let aa=max(.02,fwidth(x)*.8);
   pipPaint=max(pip.x,1.-smoothstep(1.13-aa,1.13+aa,x));
   let rim=.60+.4*smoothstep(.005,.14,1.-x);
   let pipColor=skinInlayShade(mix(vec3f(.03,.03,.04),o.color,.6),bn,rim,o.world,h,ray,vec3f(0.),o.material-2.);
   color=mix(color,pipColor,pipPaint*.96);
   let a=abs(o.local);let edge=.38-(a.x+a.y+a.z-max(a.x,max(a.y,a.z))-min(a.x,min(a.y,a.z)));
   let band=1.-smoothstep(.012,.052,edge);
   color+=(spectrum*.42+vec3f(.18))*band*(.35+.45*(1.-facing));
  }
  let f=.03+.97*pow(1.-max(0.,dot(bn,-ray)),4.);
  color=mix(color,environment(reflect(ray,bn))+spectrum*.2,min(.88,f*.8+.04)*(1.-.75*pipPaint));
  color+=(vec3f(1.25,1.2,1.15)+spectrum*.45)*pow(max(0.,dot(bn,h)),240.);
  return color;
 }
 // Plastic, metal, wood and stone: the opaque skins, lit like the dungeon. Pip terms come in
 // from the caller, which takes their derivatives in uniform control flow.
 struct SkinShade { color:vec3f, marks:vec3f };
 fn opaqueSkin(o:Out,mat:f32,isCube:bool,pip:vec3f,pipXDeriv:f32,pipBn:vec3f)->SkinShade{
  let n=normalize(o.normal);
  let ray=select(normalize(vec3f(scene.vp[0].z,scene.vp[1].z,scene.vp[2].z)),normalize(o.world-scene.eye.xyz),scene.eye.w>.5);
  let l=normalize(scene.light.xyz-o.world);let h=normalize(l-ray);
  var color:vec3f;var marks=vec3f(0.);
  let lit=dungeonLightOn(o.world,n,n.y,1.,o.material-2.);
  let refl=environment(normalize(reflect(ray,n)+o.local*.41));
  let grazing=pow(1.-clamp(dot(n,-ray),0.,1.),3.);
  let glint=pow(max(0.,dot(n,h)),68.);
  marks=lit.marks;
  if(mat<1.5){
   color=vec3f(.88,.89,.86)*lit.light+refl*(.025+.13*grazing)+vec3f(1.,.88,.71)*glint*.38;
  }else if(mat<2.5){
   let axis=o.local.y+.29*o.local.z+.08*o.local.x;
   let brush=sin(1120.*axis+1.6*sin(axis*139.))+.5*sin(823.*axis);
   color=vec3f(.83,.88,.96)*refl*(.72+.038*brush)+lit.light*.24+vec3f(.68,.82,1.)*pow(max(0.,dot(n,h)),23.)*.35;
  }else{
   // Grain is painted in rest space (o.local), so it blends by the rest-space normal too:
   // the world normal turns with the body and would project a face along itself.
   let blend=pow(abs(normalize(o.restNormal)),vec3f(7.));let weight=blend/max(dot(blend,vec3f(1.)),.001);
   if(mat<3.5){
    color=skinWoodGrain(o.local,weight)*lit.light*1.45+vec3f(1.,.88,.71)*pow(max(0.,dot(n,h)),30.)*.065;
   }else{
    color=skinStoneGrain(o.local*1.16,weight)*lit.light*1.65+vec3f(.014,.018,.024)*(1.+grazing);
   }
  }
  color+=marks;
  if(isCube){
   let x=length(pip.yz);let aa=max(.02,pipXDeriv*.8);
   let paintMask=max(pip.x,1.-smoothstep(1.13-aa,1.13+aa,x));
   let rim=.60+.4*smoothstep(.005,.14,1.-x);
   let pipColor=skinInlayShade(o.color,pipBn,rim,o.world,normalize(l-ray),ray,marks,o.material-2.);
   color=mix(color,pipColor,paintMask);
  }
  return SkinShade(color,marks);
 }
 // Debris of an opaque skin (material 50 + slot): color carries the rest-frame position, so
 // grain and pips carry on from the body; local.y marks the cube's, local.z the material.
 @fragment fn chunkSolidFS(o:Out)->@location(0) vec4f{
  let slot=o.material-50.;var s=o;s.local=o.color;s.color=gelPigment(slot);s.material=2.+slot;
  let flat=cross(dpdx(o.color),dpdy(o.color));
  s.restNormal=select(vec3f(0.,1.,0.),flat,dot(flat,flat)>1e-24);
  let pip=pipShape(s.local);let pipXDeriv=fwidth(length(pip.yz));
  let pipBn=bumpNormal(normalize(o.normal),o.world,pipSlope(s.local,pip),s.local);
  // Pips only on what was the cube's outside, not on the faces it broke along.
  let a=abs(s.local);let outside=max(a.x,max(a.y,a.z))>.34;
  let shade=opaqueSkin(s,o.local.z,o.local.y>.5&&outside,pip,pipXDeriv,pipBn);
  return vec4f(voidFog(o.world,shade.color),1.);
 }
 @fragment fn customSkinFS(o:Out)->@location(0) vec4f{
  let uvDeriv=max(length(dpdx(o.skinUV)),length(dpdy(o.skinUV)));
  let pip=pipShape(o.local);let pipXDeriv=fwidth(length(pip.yz));let pipSlopeVec=pipSlope(o.local,pip);
  let pipBn=bumpNormal(normalize(o.normal),o.world,pipSlopeVec,o.local);
  let n=normalize(o.normal);
  let ray=select(normalize(vec3f(scene.vp[0].z,scene.vp[1].z,scene.vp[2].z)),normalize(o.world-scene.eye.xyz),scene.eye.w>.5);
  let l=normalize(scene.light.xyz-o.world);let h=normalize(l-ray);
  let mat=scene.bodySlots[1].y;let region=u32(o.skinInfo.x+.5);let isCube=scene.bodySlots[1].z<.5;
  var color:vec3f;
  var marks=vec3f(0.);
  if(mat<.5){
   color=jellySkin(o,isCube,isCube);
  }else if(mat>4.5){
   color=cmykPrismSkin(o,isCube);
  }else{
   let shade=opaqueSkin(o,mat,isCube,pip,pipXDeriv,pipBn);color=shade.color;marks=shade.marks;
  }
  if(region>=10u){
   let idx=region-10u;
   let sd=textureSampleLevel(numeralAtlas,materialSampler,skinNumeralUV(idx,o.skinUV),0.).r;
   let inBounds=step(.015,o.skinUV.x)*step(o.skinUV.x,.985)*step(.015,o.skinUV.y)*step(o.skinUV.y,.985);
   let aa=max(uvDeriv*6.5,.012);
   let mask=smoothstep(.5-aa,.5+aa,sd)*inBounds;
   if(mask>.001){
    let stepUV=vec2f(1.5/128.);
    let sdL=textureSampleLevel(numeralAtlas,materialSampler,skinNumeralUV(idx,o.skinUV-vec2f(stepUV.x,0.)),0.).r;
    let sdR=textureSampleLevel(numeralAtlas,materialSampler,skinNumeralUV(idx,o.skinUV+vec2f(stepUV.x,0.)),0.).r;
    let sdU=textureSampleLevel(numeralAtlas,materialSampler,skinNumeralUV(idx,o.skinUV-vec2f(0.,stepUV.y)),0.).r;
    let sdD=textureSampleLevel(numeralAtlas,materialSampler,skinNumeralUV(idx,o.skinUV+vec2f(0.,stepUV.y)),0.).r;
    let out2=vec2f(sdL-sdR,sdD-sdU);let gLen=length(out2);
    let grad=select(vec2f(0.),out2/gLen,gLen>1e-4);
    let refAxis=select(vec3f(0.,1.,0.),select(vec3f(0.,0.,1.),vec3f(0.,0.,-1.),n.y>0.),abs(n.y)>=.99);
    let up=normalize(refAxis-n*dot(refAxis,n));let right=normalize(cross(up,n));
    let depth=clamp((sd-.5)/.24,0.,1.);
    let slope=1.65*(1.-depth)*smoothstep(0.,.18,depth);
    let bowl=normalize(n-(grad.x*right+grad.y*up)*slope);
    let rim=.60+.4*smoothstep(.005,.22,depth);
    let paint=select(select(o.color,mix(vec3f(.03,.03,.04),o.color,.6),mat>4.5),vec3f(.94,.92,.82),mat<.5);
    let pipColor=skinInlayShade(paint,bowl,rim,o.world,h,ray,marks,o.material-2.);
    color=mix(color,pipColor,mask);
   }
  }
  return vec4f(voidFog(o.world,color),1.);
 }
 `;
