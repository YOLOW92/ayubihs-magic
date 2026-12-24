// 角色材质：打蜡棉布雨衣（哑光、潮湿处发暗发亮、水珠、细斜纹）、皮肤、裤靴，和脚下接触阴影。都走渲染模块的公共补丁，吃环境光和格子灯。
import * as THREE from 'three';
import { patchStandard } from '../render/material';
export const CU = { uFade: { value: 1 }, uWet: { value: 1 }, uClock: { value: 0 } };
type S = Parameters<typeof patchStandard>[0];
const FADE = `if(uFade<.999){ float ign=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))); if(ign>=uFade) discard; }`;
const NOISE = /* glsl */`
float chA(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec3 chB(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yxz+33.33); return fract((q.xxy+q.yzz)*q.zyx); }
float chN(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(chA(i),chA(i+vec2(1,0)),f.x),mix(chA(i+vec2(0,1)),chA(i+vec2(1,1)),f.x),f.y); }
/* 水珠：返回遮罩，g 是法线偏移 */
float chBeads(vec2 p,float cell,float dens,float tall,inout vec2 g){ vec2 q=p/cell; q.y/=tall; vec2 i=floor(q); float m=0.; for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec2 c=i+vec2(x,y); vec3 r=chB(c+cell*917.); if(r.z>dens) continue; vec2 d=q-c-.05-r.xy*.9; d.y*=tall; float R=.10+.30*fract(r.x*37.1)*fract(r.y*17.3); float l=length(d)/R; if(l<1.){ g+=d/R*(1.05-.55*l); m=max(m,smoothstep(1.,.75,l)); } } return m; }
`;
function base(s: S) { patchStandard(s); Object.assign(s.uniforms, CU); s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform float uFade; uniform float uWet; uniform float uClock;\n${NOISE}`).replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${FADE}`); }
const mark = <T extends THREE.Material>(m: T, key: string) => { m.customProgramCacheKey = () => 'char-' + key; return m; };

export function coatMaterial(nrm: THREE.Texture, orm: THREE.Texture) {
  const m = new THREE.MeshPhysicalMaterial({ color: 0xffffff, normalMap: nrm, roughnessMap: orm, metalnessMap: orm, aoMap: orm, roughness: 1, metalness: 1, side: THREE.DoubleSide, sheen: .35, sheenColor: new THREE.Color(.085, .09, .095), sheenRoughness: .5, specularIntensity: .9 }); m.shadowSide = THREE.FrontSide;
  m.onBeforeCompile = s => {
    base(s as S);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 metre; attribute vec4 aux; varying vec2 vMe; varying vec4 vAx;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvMe=metre; vAx=aux;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vMe; varying vec4 vAx;')
      .replace('#include <color_fragment>', /* glsl */`
      vec2 dG=vec2(0.); float cLens=0.,cSlub=.5,cBead=0.,cWet=0.,cIn=gl_FrontFacing?0.:1.; vec4 cORM=texture2D(roughnessMap,vRoughnessMapUv); float cMetal=smoothstep(.55,.75,cORM.b), cWear=clamp(cORM.b*2.3,0.,1.)*(1.-cMetal); vec2 mp=vMe+vAx.w*7.31; float cFp=max(length(dFdx(vMe)),length(dFdy(vMe)));
      { // 潮湿：肩、帽顶、挡雨片吃水多；顺着布往下流的条痕；下摆溅湿
        float n=chN(mp*7.)*.6+chN(mp*19.)*.28+chN(mp*47.)*.12, st=chN(vec2(mp.x*55.,mp.y*4.2))*.6+chN(vec2(mp.x*120.,mp.y*9.))*.4, hem=smoothstep(.86,1.12,vMe.y+(n-.5)*.22)*step(.02,vAx.x+1.);
        cWet=smoothstep(.40,.74,vAx.x*.62+n*.42+(st-.5)*.34+hem*.35-.02)*uWet*(1.-cIn);
        float nearK=1.-smoothstep(.0011,.0030,cFp), dn=(.06+.34*cWet*(1.-hem))*uWet*(1.-cIn)*(1.-cMetal);
        if(nearK>.01){ vec2 g=vec2(0.); cBead=chBeads(mp,.0085,dn,1.,g); cBead=max(cBead,chBeads(mp+3.7,.0165,dn*.55,1.7,g)); dG+=g*.95*nearK; cLens=g.y; cBead*=nearK; }
        float tw=1.-smoothstep(.00035,.0010,cFp); if(tw>.01){ vec2 q=mp*2.*3.14159/.0019; dG+=vec2(sin(q.x+q.y*1.7),sin(q.x+q.y*1.7)*1.7)*.10*tw*(1.-cBead)*(1.-cMetal); dG+=(vec2(chN(mp*900.),chN(mp*900.+9.))-.5)*.28*tw*(1.-cBead); }
        float mot=chN(mp*3.1)*.5+chN(mp*12.)*.3+chN(mp*31.)*.2; vec3 dry=mix(vec3(.040,.0385,.0365),vec3(.062,.060,.057),mot); // 炭灰蜡布，褶脊磨得发白一点
        dry*=.80+.34*smoothstep(.55,.95,cORM.r); float slub=chN(vec2(mp.x*420.,mp.y*70.))*.5+chN(vec2(mp.x*60.,mp.y*380.))*.5; dry*=.82+.36*slub; cSlub=slub; { float f=chN(mp*26.+5.); dry*=mix(1.,.86+.28*f,1.); } // 纱线粗细不匀、细小磨痕
        { float w=cWear*smoothstep(.25,.75,chN(mp*38.)*.55+chN(mp*150.)*.45+cWear*.25); dry=mix(dry,dry*1.75+.010,w*.75); } // 折边、缝脊、褶脊磨白
        { float hz=smoothstep(.80,1.12,vMe.y), s=chN(mp*vec2(75.,60.)); float sp=smoothstep(.72,.80,s*.55+chN(mp*190.)*.30+hz*.22)*hz; dry=mix(dry,vec3(.085,.076,.064),sp*.55*(1.-cIn)); } // 走路溅上来的泥点
        vec3 c=mix(dry,dry*vec3(.44,.45,.48),cWet*.9); c=mix(c,vec3(.020,.019,.018),cIn); c=mix(c,vec3(.42,.41,.39),cMetal); if(vAx.y>.5&&cMetal<.5) c*=.95;
        c*=1.+cBead*(clamp(cLens*1.6,-.55,1.8)); diffuseColor.rgb*=c;
      }`)
      .replace('#include <roughnessmap_fragment>', /* glsl */`
      float roughnessFactor; { float r=cORM.g+.27+(chN(mp*60.)-.5)*.10+(cSlub-.5)*.22; r=mix(r,r*.60,cWet); r=mix(r,.10,cBead*.85); r=mix(r,cORM.g,cMetal); if(cIn>.5) r=.82; vec3 cn=texture2D(normalMap,vNormalMapUv).xyz*2.-1.; float l=clamp(length(cn),.5,1.); roughnessFactor=clamp(sqrt(r*r+min(.16,(1.-l)*1.1)),.08,1.); }`)
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=cMetal*(1.-cIn);')
      .replace('#include <normal_fragment_maps>', /* glsl */`
      { vec3 mapN=texture2D(normalMap,vNormalMapUv).xyz*2.-1.; mapN.xy*=normalScale; mapN.xy+=dG*(1.-cIn); normal=normalize(tbn*mapN); vec3 vv=normalize(vViewPosition); float nv=dot(normal,vv); if(nv<.04) normal=normalize(normal+vv*(.04-nv)); }`)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_SHEEN\n material.sheenColor*=(1.-.75*cWet)*(1.-cMetal);\n#endif');
  };
  return mark(m, 'coat');
}
export function gearMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  m.onBeforeCompile = s => { base(s as S); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 gcol; attribute vec3 metre; attribute vec2 aux; varying vec4 vGc; varying vec3 vMe; varying vec2 vAx;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGc=gcol; vMe=metre; vAx=aux;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vGc; varying vec3 vMe; varying vec2 vAx;')
      .replace('#include <color_fragment>', `float isP=step(vAx.y,.25); vec2 mp=isP>.5?vMe.xy:vMe.xz+vMe.yy*vec2(.7,.4); float fp=max(length(dFdx(mp)),length(dFdy(mp))); float n=chN(mp*22.)*.6+chN(mp*70.)*.4; float wet=isP>.5?smoothstep(.52,.90,vMe.y+(n-.5)*.35):.6+.4*n; vec3 c=vGc.rgb*(.8+.4*n); c*=mix(1.,.5,wet*isP); if(isP<.5){ float mud=smoothstep(.055,-.02,vMe.y)*smoothstep(.35,.7,n); c=mix(c,vec3(.040,.036,.031),mud*.7); } diffuseColor.rgb*=c;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=vAx.x*2.*mix(1.,isP>.5?.62:.80,wet)+(n-.5)*.16; roughnessFactor=clamp(roughnessFactor,.16,1.);')
      .replace('#include <normal_fragment_maps>', `{ float k=1.-smoothstep(.0006,.0016,fp); if(k>.01){ vec3 dx=dFdx(-vViewPosition),dy=dFdy(-vViewPosition); float h=isP>.5?chN(mp*vec2(900.,500.))*.00010:chN(mp*420.)*.00028; vec3 r1=cross(dy,normal),r2=cross(normal,dx); float det=dot(dx,r1); vec3 g=sign(det)*(dFdx(h)*r1+dFdy(h)*r2); normal=normalize(abs(det)*normal-g*k); } }`)
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.indirectDiffuse*=vGc.a; reflectedLight.indirectSpecular*=vGc.a; reflectedLight.directSpecular*=mix(.35,1.,vGc.a);'); };
  return mark(m, 'gear');
}
export function skinMaterial(map: THREE.Texture) {
  const m = new THREE.MeshStandardMaterial({ map, color: 0xffffff, roughness: .5, metalness: 0 });
  m.onBeforeCompile = s => { base(s as S); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aux; varying vec2 vAx;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAx=aux;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vAx;').replace('#include <color_fragment>', 'diffuseColor.rgb=mix(mix(vec3(dot(diffuseColor.rgb,vec3(.3,.5,.2))),diffuseColor.rgb,.72)*vec3(.62,.57,.55),vec3(.012,.011,.010),vAx.y);')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(.46+.12*chN(vMapUv*180.),.7,vAx.y);')
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n{ float a=vAx.x; vec3 ta=vec3(a,a*a*.6+a*.4,a*a*.75+a*.25); reflectedLight.indirectDiffuse*=ta; reflectedLight.directDiffuse*=mix(vec3(.10),vec3(1.),ta); reflectedLight.directSpecular*=mix(.10,1.,a); reflectedLight.indirectSpecular*=a; }'); };
  return mark(m, 'skin');
}
/** 接触阴影：两只脚各一块，加身下一块大的软影。乘法混合 */
export class Contact {
  readonly mesh: THREE.InstancedMesh; private m = new THREE.Matrix4(); private s = new Float32Array(3);
  constructor() {
    const g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2); g.setAttribute('str', new THREE.InstancedBufferAttribute(this.s, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      vertexShader: 'attribute float str; varying vec2 vU; varying float vS; void main(){ vU=uv*2.-1.; vS=str; vec4 q=modelViewMatrix*instanceMatrix*vec4(position,1.); q.xyz-=normalize(q.xyz)*.045; gl_Position=projectionMatrix*q; }', fragmentShader: 'varying vec2 vU; varying float vS; void main(){ float d=dot(vU,vU); float a=exp(-d*3.2)*smoothstep(1.,.55,d)*vS; gl_FragColor=vec4(vec3(1.-a),1.); }' });
    this.mesh = new THREE.InstancedMesh(g, mat, 3); this.mesh.frustumCulled = false; this.mesh.renderOrder = 5; this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.mesh.userData.reflect = false;
  }
  put(i: number, x: number, y: number, z: number, yaw: number, w: number, l: number, str: number) { const c = Math.cos(yaw), s = Math.sin(yaw); this.m.set(c * w, 0, s * l, x, 0, 1, 0, y + .006 + i * .001, -s * w, 0, c * l, z, 0, 0, 0, 1); this.mesh.setMatrixAt(i, this.m); this.s[i] = str; this.mesh.instanceMatrix.needsUpdate = true; (this.mesh.geometry.attributes.str as THREE.BufferAttribute).needsUpdate = true; }
}
