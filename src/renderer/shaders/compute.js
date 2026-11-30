export const compute = `
 struct Bind { param:vec4f, rest:vec4f, normal:vec4f };
 struct Vertex { position:vec4f, normal:vec4f, info:vec4f, restNormal:vec4f };
 struct CustomBind { param:vec4f, rest:vec4f, normal:vec4f, extra:vec4f, tet:vec4u };
 struct CustomVertex { position:vec4f, normal:vec4f, info:vec4f, extra:vec4f, restNormal:vec4f };
 @group(0) @binding(0) var<storage,read> nodes:array<vec4f>;
 @group(0) @binding(1) var<storage,read> restNodes:array<vec4f>;
 @group(0) @binding(2) var<storage,read> binds:array<Bind>;
 @group(0) @binding(3) var<storage,read_write> output:array<Vertex>;
 @group(1) @binding(0) var<storage,read> customBinds:array<CustomBind>;
 @group(1) @binding(1) var<storage,read_write> customOutput:array<CustomVertex>;
 @group(1) @binding(2) var<storage,read> customRestNodes:array<vec4f>;
 fn cofactorMat(m:mat3x3f)->mat3x3f{
  return mat3x3f(cross(m[1],m[2]),cross(m[2],m[0]),cross(m[0],m[1]));
 }
 fn inverse3x3(m:mat3x3f)->mat3x3f{
  let c=cofactorMat(m);let d=dot(m[0],c[0]);
  if(abs(d)<=1e-10){return mat3x3f(vec3f(1,0,0),vec3f(0,1,0),vec3f(0,0,1));}
  return transpose(c)*(1./d);
 }
 // Cubic Bernstein weights of the four lattice layers along one axis, and their slopes.
 fn bernstein(t:f32)->vec4f{let s=1.-t;return vec4f(s*s*s,3.*t*s*s,3.*t*t*s,t*t*t);}
 fn bernsteinSlope(t:f32)->vec4f{let s=1.-t;return vec4f(-3.*s*s,3.*s*s-6.*t*s,6.*t*s-3.*t*t,3.*t*t);}
 // The cube's skin follows its 4×4×4 lattice as a Bézier volume (free-form deformation):
 // smooth everywhere, where trilinear cells would crease the skin along their borders once
 // the lattice is strained. Bernstein weights reproduce the evenly spaced rest lattice and any
 // rigid motion of it exactly, and keep the skin inside the lattice's hull.
 fn deformPoint(instance:u32, param:vec3f, rest:vec3f, normal:vec3f)->Vertex{
  let t=clamp((param+vec3f(.38))/.76,vec3f(0.),vec3f(1.));
  let wx=bernstein(t.x);let wy=bernstein(t.y);let wz=bernstein(t.z);
  let sx=bernsteinSlope(t.x)/.76;let sy=bernsteinSlope(t.y)/.76;let sz=bernsteinSlope(t.z)/.76;
  var displacement=vec3f(0);var dx=vec3f(0);var dy=vec3f(0);var dz=vec3f(0);
  for(var z=0u;z<4u;z++){for(var y=0u;y<4u;y++){for(var x=0u;x<4u;x++){
   let index=x+4u*(y+4u*z);
   let delta=nodes[index+instance*64u].xyz-restNodes[index].xyz;
   displacement+=delta*(wx[x]*wy[y]*wz[z]);
   dx+=delta*(sx[x]*wy[y]*wz[z]);dy+=delta*(wx[x]*sy[y]*wz[z]);dz+=delta*(wx[x]*wy[y]*sz[z]);
  }}}
  // Cofactor(F) transforms normals correctly under non-rigid deformation.
  let a=vec3f(1,0,0)+dx;let b=vec3f(0,1,0)+dy;let c=vec3f(0,0,1)+dz;
  let cofactor=mat3x3f(cross(b,c),cross(c,a),cross(a,b));
  var v:Vertex;
  v.position=vec4f(rest+displacement,1.);
  v.normal=vec4f(normalize(cofactor*normal),0.);
  v.restNormal=vec4f(normal,0.);
  v.info=vec4f(param,nodes[instance*64u].w);
  return v;
 }
 fn deformCage(param:vec3f, rest:vec3f, normal:vec3f)->Vertex{
  let grid=clamp(param*3.,vec3f(0.),vec3f(2.99999));let cell=vec3u(floor(grid));let f=fract(grid);
  let invStep=vec3f(3.)/customRestNodes[64].xyz;
  var displacement=vec3f(0);var dx=vec3f(0);var dy=vec3f(0);var dz=vec3f(0);
  for(var z=0u;z<2u;z++){for(var y=0u;y<2u;y++){for(var x=0u;x<2u;x++){
   let k=cell+vec3u(x,y,z);let index=k.x+4u*(k.y+4u*k.z);
   let w=select(vec3f(1.)-f,f,vec3u(x,y,z)==vec3u(1));let sign=vec3f(vec3u(x,y,z))*2.-vec3f(1.);
   let delta=nodes[index].xyz-customRestNodes[index].xyz;
   displacement+=delta*w.x*w.y*w.z;dx+=delta*sign.x*w.y*w.z*invStep.x;dy+=delta*w.x*sign.y*w.z*invStep.y;dz+=delta*w.x*w.y*sign.z*invStep.z;
  }}}
  let a=vec3f(1,0,0)+dx;let b=vec3f(0,1,0)+dy;let c=vec3f(0,0,1)+dz;
  let cofactor=cofactorMat(mat3x3f(a,b,c));
  var v:Vertex;
  v.position=vec4f(rest+displacement,1.);
  v.normal=vec4f(normalize(cofactor*normal),0.);
  v.restNormal=vec4f(normal,0.);
  v.info=vec4f(rest,nodes[0].w);
  return v;
 }
 @compute @workgroup_size(64) fn deform(@builtin(global_invocation_id) id:vec3u){
  if(id.x>=6750u){return;}let instance=id.x/1350u;if(nodes[instance*64u].w<0.){return;}let bind=binds[id.x%1350u];
  output[id.x]=deformPoint(instance,bind.param.xyz,bind.rest.xyz,bind.normal.xyz);
 }
 @compute @workgroup_size(64) fn deformCustom(@builtin(global_invocation_id) id:vec3u){
  if(id.x>=arrayLength(&customBinds)){return;}if(nodes[0].w<0.){return;}let bind=customBinds[id.x];
  if(bind.extra.w>.5){
   let i0=bind.tet.x;let i1=bind.tet.y;let i2=bind.tet.z;let i3=bind.tet.w;
   let p0=nodes[i0].xyz;let p1=nodes[i1].xyz;let p2=nodes[i2].xyz;let p3=nodes[i3].xyz;
   let r0=customRestNodes[i0].xyz;let r1=customRestNodes[i1].xyz;let r2=customRestNodes[i2].xyz;let r3=customRestNodes[i3].xyz;
   let w=bind.param;
   let pos=p0*w.x+p1*w.y+p2*w.z+p3*w.w;
   let F=mat3x3f(p1-p0,p2-p0,p3-p0)*inverse3x3(mat3x3f(r1-r0,r2-r0,r3-r0));
   let cofactor=cofactorMat(F);
   customOutput[id.x]=CustomVertex(vec4f(pos,1.),vec4f(normalize(cofactor*bind.normal.xyz),0.),vec4f(bind.rest.xyz,nodes[0].w),bind.extra,vec4f(bind.normal.xyz,0.));
   return;
  }
  let v=deformCage(bind.param.xyz,bind.rest.xyz,bind.normal.xyz);
  customOutput[id.x]=CustomVertex(v.position,v.normal,v.info,bind.extra,v.restNormal);
 }
 `;
