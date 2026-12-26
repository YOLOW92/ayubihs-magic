// 新主角的四个材质：布（衬衫、格子裙、袜子、领结）、鞋和安全裤、首饰、皮肤、头发。底子还是 look.ts 的 base()，这里只在它改好的着色器上再接几刀。
// 写实画法：每盏灯的明暗从 tone 的暗面一路渐变到亮面，皮肤有法线、毛孔和一点油光，嘴唇湿润，睫毛眉毛半透明，首饰是金属。
// 每个材质自己的贴图：布 3、皮肤 2、头发 1、鞋 0，加公共补丁的 7 张，离 16 张还远。配色大多烘在贴图里，头发的粉色由根到梢的渐变给。
import * as THREE from 'three';
import { base, mark, type S } from './look';

/** 脸上的几组位移，顺序就是 uFace 的 xyzw：眨眼、笑、生气、张嘴 */
export const MOODS = ['blink', 'smile', 'angry', 'open'];
/** uFace 每组几成；uGaze 眼珠左右、上下（弧度）；uHairV 头发多快 0..1。face.ts 每帧写，uSit 由 dress.ts 写 */
export const GU = { uFace: { value: new THREE.Vector4(0, .3, 0, 0) }, uGaze: { value: new THREE.Vector2() }, uHairV: { value: 0 }, /** 左右大腿抬起来几成 */ uSit: { value: new THREE.Vector2() } };
const swap = (s: string, a: string | RegExp, b: string, what: string) => { const r = typeof a === 'string' ? s.replaceAll(a, b) : s.replace(a, b); if (r === s) console.warn('新主角：渲染模块的写法变了，没接上：' + what); return r; };
interface Opt { /** 贴得太近的灯压到多亮，越大压得越狠 */ cap?: number; /** 两段明暗：[暗面留多少光（三色）, 亮面多亮, 从哪开始亮, 到哪全亮]，后两个是法线和光的夹角余弦，负的就是绕过了边 */ tone: [[number, number, number], number, number, number]; hair?: boolean }
/** base 之上：投影的爆炸灯也压亮度（比路灯松得多：爆炸时曝光会跟着降，压狠了人就成了一团黑）、不拿 18 厘米内的自己挡自己；倒影里写上真距离；明暗分两段 */
function dress(s: S, o: Opt) {
  base(s); Object.assign(s.uniforms, GU); let f = s.fragmentShader;
  f = swap(f, /getPointLightInfo\(([^;]*)\);/g, `$& directLight.color/=1.+max(directLight.color.r,max(directLight.color.g,directLight.color.b))*${o.cap ? '.016' : '.010'};`, '爆炸灯压亮度'); if (o.cap) f = swap(f, '*.055);', `*${o.cap.toFixed(3)});`, '亮度上限');
  f = f.replace('#include <tonemapping_fragment>', `gl_FragColor.a=uPass>.5?distance(cameraPosition,wP):${o.hair ? '4.+.25*uHairV' : '6.'}; /* 合成那步认这个标记：少吃屏幕空间遮蔽；头发动得快时让抗锯齿少信历史，不拖影 */\n#include <tonemapping_fragment>`);
  f = swap(f, 'if(y>-.95&&y<.80) s*=smoothstep(R*.5,R*1.3,length(c-L.xz*t));', 's*=mix(1.,smoothstep(R*.5,R*1.3,length(c-L.xz*t)),smoothstep(-.36,-.16,y)*smoothstep(.66,.52,y));', '躯干挡光'); /* 旧的一直挡到脚，腿露出来就在膝盖上切出一道硬边 */
  {
    const [dark, lit, from, to] = o.tone, m = Math.max(.001, -from).toFixed(3), fn = `\nvec3 chTone(float c){ return mix(vec3(${dark.map(x => x.toFixed(3)).join(',')})*smoothstep(-1.,.0,c),vec3(${lit.toFixed(3)}),smoothstep(${from.toFixed(3)},${to.toFixed(3)},c)); }\n`; f = swap(f, 'nl=dot(Nw,L);', `nl=dot(Nw,L)+${m}*sqrt(d2);`, '格子灯绕射');
    f = swap(f, 'col=chCap(col)*(nl*lv)*chSelf(wP,L,len,chG);', `float cN=nl-${m}; vec3 cS=chCap(col)*(lv*chSelf(wP,L,len,chG)), cL=cS*${o.hair ? 'smoothstep(-.25,.45,cN)' : 'max(cN,0.)'}; col=cS*chTone(cN);`, '格子灯绕射二'); f = swap(f, 'sS+=col*sp*', 'sS+=cL*sp*', '格子灯高光'); f = swap(f, 'smoothstep(.02,.34,dot(G,L))', `smoothstep(${(from - .16).toFixed(3)},${Math.min(.34, to).toFixed(3)},dot(G,L))`, '背光收边');
    f = swap(f, 'directLight.direction ) > 0.0', `directLight.direction ) > -${m}`, '投影灯绕射'); f = swap(f, '#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>${fn}void RE_Direct_Wrap(const in IncidentLight dl, const in vec3 gp, const in vec3 gn, const in vec3 gv, const in vec3 gc, const in PhysicalMaterial m, inout ReflectedLight r){ RE_Direct_Physical(dl,gp,gn,gv,gc,m,r); float c=dot(gn,dl.direction); r.directDiffuse+=(chTone(c)-max(c,0.))*dl.color*BRDF_Lambert(m.diffuseContribution); }
#undef RE_Direct
#define RE_Direct RE_Direct_Wrap`, '投影灯绕射二');
  }
  if (o.hair) { f = swap(f, '*(gl_FrontFacing?1.:-1.)', '', '头发法线'); f = swap(f, 'float nh=max(dot(Nw,H),0.)', 'float nh=chStrand(H)', '头发高光'); }
  s.fragmentShader = f; s.vertexShader = s.vertexShader.replace('#include <shadowmap_vertex>', '#include <shadowmap_vertex>\n#if defined(USE_SHADOWMAP)&&NUM_POINT_LIGHT_SHADOWS>0\n vPointShadowCoord[0].xyz*=max(0.,1.-.18/max(.001,length(vPointShadowCoord[0].xyz)));\n#endif');
}
const vert = (s: S, pars: string, body: string) => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + pars).replace('#include <begin_vertex>', '#include <begin_vertex>\n' + body); }, frag = (s: S, pars: string, m: Record<string, string>) => { let f = s.fragmentShader.replace('#include <common>', '#include <common>\n' + pars); for (const [k, v] of Object.entries(m)) f = f.replace(`#include <${k}>`, v); s.fragmentShader = f; };
/** 天光很蓝，照得白的发青、肉色发灰：环境光自己收掉一部分饱和度，留 k 成。先除掉底色再收，不然连粉色、格子也一起变灰 */
const calm = (k: string, d = '') => `{ vec3 K=vec3(.3,.6,.1), D=max(diffuseColor.rgb,vec3(.004)), Li=reflectedLight.indirectDiffuse/D; reflectedLight.indirectDiffuse=mix(vec3(dot(Li,K)),Li,${k})*D;${d ? ` Li=reflectedLight.directDiffuse/D; reflectedLight.directDiffuse=mix(vec3(dot(Li,K)),Li,${d})*D;` : ''} }`;
/** 边缘光：天光从背后包过来的一圈，让人从暗街景里分出来。拿环境光自己的亮度算，黑地方不会发亮 */
const RIM = 'reflectedLight.indirectDiffuse*=1.+.55*pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),3.);';
/** 烘好的遮蔽 a 也压直接光，gain 是天光再垫几成 */
const shade = (a: string, k: string, gain = 'vec3(1.)') => `#include <aomap_fragment>\n{ float a=${a}, b=mix(.25,1.,smoothstep(.10,.75,a)); reflectedLight.directDiffuse*=b; reflectedLight.directSpecular*=b*b; reflectedLight.indirectDiffuse*=a; reflectedLight.indirectSpecular*=a; ${calm(k)} reflectedLight.indirectDiffuse*=${gain}; ${RIM} }`;

/** aux = 受潮、绒、内面、布料号/12（0 衬衫 1 针织 2 格子裙 3 袜子 4 领结 5 腰头）。orm = 遮蔽、粗糙、绒 */
export function clothMaterial(map: THREE.Texture, nrm: THREE.Texture, orm: THREE.Texture) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, map, normalMap: nrm, roughnessMap: orm, roughness: 1, metalness: 0, side: THREE.DoubleSide }); m.shadowSide = THREE.FrontSide;
  m.onBeforeCompile = q => { const s = q as S; dress(s, { tone: [[.055, .055, .065], .92, -.03, .86] }); vert(s, 'attribute vec2 metre; attribute vec4 aux; varying vec2 vMe; varying vec4 vAx; varying float vHi; varying vec3 vOw;', 'vMe=metre; vAx=aux; vHi=position.y;'); s.vertexShader = s.vertexShader.replace('#include <skinnormal_vertex>', '#include <skinnormal_vertex>\n vec3 oW=vec3(position.x,0.,position.z-.01);\n#ifdef USE_SKINNING\n oW=(skinMatrix*vec4(oW,0.)).xyz;\n#endif').replace('#include <project_vertex>', '#include <project_vertex>\n vOw=(modelViewMatrix*vec4(oW,0.)).xyz;');
    frag(s, 'varying vec2 vMe; varying vec4 vAx; varying float vHi; varying vec3 vOw;', {
      color_fragment: /* glsl */`
      vec4 cORM=texture2D(roughnessMap,vRoughnessMapUv); float cK=floor(vAx.w*12.+.5); if(cK==2.&&!gl_FrontFacing&&dot(vOw,vViewPosition)>.25*length(vOw)*length(vViewPosition)) discard; /* 从裙子外面看见了反面：是压在底下那层褶子戳穿了面上这层，丢掉，露出后面那层 */ float cIn=(gl_FrontFacing?step(.5,vAx.z):1.)*(cK==2.?.3:1.), cR /* 裙褶翻过来的那面也看得见，和正面差不多亮，不然像破了一条黑口子 */=cORM.g, cWet=0.; vec2 dG=vec2(0.);
      { vec2 fp=abs(dFdx(vMe))+abs(dFdy(vMe)); float px=max(fp.x,fp.y), near=(1.-uLow)*step(uPass,.5); vec3 c=diffuseColor.rgb;
        if(near>0.&&px<.0024){ float k=1.-smoothstep(.0007,.0022,px), n=chN(vMe*vec2(900.,310.))*.5+chN(vMe*vec2(260.,860.))*.5; c*=1.+(n-.5)*.15*k; dG+=(vec2(n,chN(vMe*620.+7.))-.5)*.22*k; // 纱线粗细不匀
          if(cK==2.){ float t=1.-smoothstep(.0004,.0011,px); vec2 q=vMe*6.2832/.0021; dG+=vec2(sin(q.x+q.y))*.05*t; } // 裙料的斜纹
          if(cK==3.||cK==1.){ float t=1.-smoothstep(.0007,.0020,px), r=sin(vMe.x*6.2832/.0034); dG.x+=r*.18*t; c*=1.+(sin(vMe.x*6.2832/.0034+1.57)-1.)*.04*t; } } // 袜子的竖罗纹
        // 雨刚停：只有袜子脚背、裙边溅湿一点
        { float n=chN(vMe*31.)*.6+chN(vMe*90.)*.4; cWet=smoothstep(.55,1.,(cK==3.?smoothstep(.20,.02,vHi):0.)*.8+n*.5)*uWet*(1.-cIn); }
        c*=1.-.30*cWet; c=mix(c,c*vec3(.84,.83,.84),cIn); diffuseColor.rgb=c; }`,
      roughnessmap_fragment: 'float roughnessFactor; { vec3 cn=texture2D(normalMap,vNormalMapUv).xyz*2.-1.; float l=clamp(length(cn),.5,1.), r=mix(cR,cR*.72,cWet); roughnessFactor=clamp(sqrt(r*r+min(.16,(1.-l)*1.1)),.12,1.); }',
      normal_fragment_maps: '{ vec3 n=texture2D(normalMap,vNormalMapUv).xyz*2.-1.; n.z=sqrt(max(.02,1.-dot(n.xy,n.xy))); n.xy+=dG*(1.-cIn); normal=normalize(tbn*n); vec3 v=normalize(vViewPosition); float nv=dot(normal,v); if(nv<.04) normal=normalize(normal+v*(.04-nv)); }',
      aomap_fragment: shade('mix(max(cORM.r,.35),cORM.r*.5+.22,cIn)', '.30', 'vec3(1.16)') + '\n{ float r=1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.); reflectedLight.indirectDiffuse*=1.+cORM.b*(1.-uLow)*3.*r*r*r; reflectedLight.indirectSpecular*=mix(.55,1.,step(cR,.45)); }' }); };
  return mark(m, 'gal-cloth');
}
/** 安全裤被裙子整个罩住的上半截（绑定姿势 y 在 .8 以上）收进去，跑起来、弯腰、大腿抬到胸前时不从裙子里顶出来；腰头那一截翻平成一圈盖子，倒立、翻滚时从下面看进去到这儿就挡住了，看不见裙子和衬衫的里子。露得着的裤脚不动。
 *  tuck 和 TUCK 是同一个算法，自检用前者，改了要一起改 */
export function tuck(p: number[], n: number[], sitL: number, sitR: number) {
  const ss = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, y = p[1], e = .016 * ss(.70, .745, y), c = p[0] > 0 ? .085 : -.085, k = .74 * ss(.71, .80, y) * (1 - ss(.92, .97, y)) * (p[0] > 0 ? sitL : sitR) * ss(.01, .06, Math.abs(p[0])); let s = 1 - .40 * ss(.80, .93, y); s += (1.24 - s) * ss(.97, 1.08, y); const x = (p[0] - n[0] * e) * s; p[0] = x - (x - c) * k; p[1] = Math.min(y - n[1] * e, .94 + .045 * ss(-.02, .08, p[2])); p[2] = (p[2] - n[2] * e) * s * (1 - k);
}
const TUCK = /* glsl */`
vec3 chTuck(vec3 p,vec3 n){ float y=p.y, z0=p.z, c=p.x>0.?.085:-.085, k=.74*smoothstep(.71,.80,y)*(1.-smoothstep(.92,.97,y))*(p.x>0.?uSit.x:uSit.y)*smoothstep(.01,.06,abs(p.x)), s=1.-.40*smoothstep(.80,.93,y); s=mix(s,1.24,smoothstep(.97,1.08,y)); p-=n*.016*smoothstep(.70,.745,y); p.xz*=s; p.x-=(p.x-c)*k; p.z*=1.-k; p.y=min(p.y,.94+.045*smoothstep(-.02,.08,z0)); return p; }
`;
/** gcol = 颜色、遮蔽；aux = 粗糙/2、料子（0 布 .5 皮 .8 金属 1 鞋底） */
export function shoeMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  m.onBeforeCompile = q => { const s = q as S; dress(s, { tone: [[.02, .02, .02], .9, -.02, .7] }); vert(s, 'uniform vec2 uSit; attribute vec4 gcol; attribute vec3 metre; attribute vec2 aux; varying vec4 vGc; varying vec3 vMe; varying vec2 vAx;' + TUCK, 'vGc=gcol; vMe=metre; vAx=aux; if(aux.y<.2) transformed=chTuck(position,normal); /* 到这一步 objectNormal 已经跟着骨头转过了，人一转身收进去就成了鼓出来，要用绑定姿势的 */');
    frag(s, 'varying vec4 vGc; varying vec3 vMe; varying vec2 vAx;', {
      metalnessmap_fragment: 'float metalnessFactor=cM*.9;',
      color_fragment: 'float cM=1.-smoothstep(.03,.08,abs(vAx.y-.8)), cL=step(.25,vAx.y)*step(vAx.y,.7), cN=chN(vMe.xz*34.+vMe.y*21.)*.6+chN(vMe.zy*110.)*.4, cD=cL*step(vMe.y,.09)*uWet*smoothstep(.62,.80,cN+smoothstep(.05,-.02,vMe.y)*.18); diffuseColor.rgb*=vGc.rgb*(.90+.20*cN);',
      roughnessmap_fragment: 'float roughnessFactor=clamp(vAx.x*2.*mix(1.,.55,cD)+(cN-.5)*.10,.12,1.);', // 鞋面沾了点水，湿的地方更亮
      normal_fragment_maps: '{ float px=max(length(dFdx(vMe)),length(dFdy(vMe))), k=(1.-smoothstep(.0005,.0015,px))*(1.-uLow)*step(uPass,.5); if(k>.01){ vec3 dx=dFdx(-vViewPosition),dy=dFdy(-vViewPosition); float h=chN(vMe.xz*700.+vMe.y*500.)*.00005; vec3 r1=cross(dy,normal),r2=cross(normal,dx); float d=dot(dx,r1); normal=normalize(abs(d)*normal-sign(d)*(dFdx(h)*r1+dFdy(h)*r2)*k); } }',
      aomap_fragment: shade('vGc.a', '.65') }); };
  return mark(m, 'gal-shoe');
}
/** hem 是安全裤裤脚的高度，往上的腿都藏着。脸、脖子和露出来的手、腿。贴图透明处是睫毛、眉毛片的镂空。aux = 遮蔽、部位（0 皮肤和眼白 .25 唇 .5 甲 .75 虹膜 1 睫毛）；法线图 b 是粗糙。MOODS 那几组位移以 2 厘米为单位，模型里有哪组就动哪组 */
export function faceMaterial(map: THREE.Texture, nrm: THREE.Texture, morph: boolean[], hem: number, eyes?: number[][]) {
  const m = new THREE.MeshStandardMaterial({ map, normalMap: nrm, color: 0xffffff, roughness: 1, metalness: 0, side: THREE.DoubleSide, alphaTest: .45 }), E = (k: number) => `vec3(${eyes![k].map(x => x.toFixed(4)).join(',')})`;
  m.onBeforeCompile = q => { const s = q as S; dress(s, { cap: .11, tone: [[.11, .055, .05], .96, -.24, .84] }); vert(s, `attribute vec2 aux; varying vec2 vAx; uniform vec4 uFace; uniform vec2 uGaze;${MOODS.filter((_, k) => morph[k]).map(n => ` attribute vec4 ${n};`).join('')}`, `vAx=aux; if(position.y<1.&&abs(position.x)<.19){ float c=position.x>0.?.085:-.085, k=.82*smoothstep(${hem.toFixed(4)},${(hem + .035).toFixed(4)},position.y); transformed.x-=(transformed.x-c)*k; transformed.z*=1.-k; } /* 安全裤里面的那截腿收到最里头，怎么动都不会从裤子里露出来 */${MOODS.map((n, k) => (morph[k] ? ` transformed+=${n}.xyz*(uFace.${'xyzw'[k]}*.02);` : '')).join('')}${eyes ? ` if(aux.y>.66&&aux.y<.84){ vec3 e=position.x>0.?${E(0)}:${E(1)}, d=transformed-e; float a=sin(uGaze.x),b=cos(uGaze.x),c=sin(uGaze.y),g=cos(uGaze.y); d=vec3(d.x,d.y*g+d.z*c,d.z*g-d.y*c); transformed=e+vec3(d.x*b+d.z*a,d.y,d.z*b-d.x*a); }` : ''}`);
    frag(s, 'varying vec2 vAx;', {
      alphatest_fragment: 'if(vAx.y>.9){ float ign=fract(52.9829189*fract(dot(gl_FragCoord.xy+uFrame*5.588,vec2(.06711056,.00583715)))); if(diffuseColor.a<mix(.45,mix(.10,.90,ign),step(uPass,.5))) discard; } else if(diffuseColor.a<.45) discard; diffuseColor.a=1.;', // 睫毛、眉毛按覆盖率抖动着丢，交给抗锯齿抹平，单根的毛看得出来；别处照旧硬切
      color_fragment: 'float cLip=1.-smoothstep(.06,.12,abs(vAx.y-.25)), cNail=1.-smoothstep(.06,.12,abs(vAx.y-.5)), cEye=1.-smoothstep(.06,.12,abs(vAx.y-.75)), cR=texture2D(normalMap,vNormalMapUv).b; { float l=dot(diffuseColor.rgb,vec3(.3,.6,.1)); diffuseColor.rgb=mix(mix(vec3(l),diffuseColor.rgb,.60)*mix(1.,1.42,smoothstep(.03,.24,l)),diffuseColor.rgb,cEye); } diffuseColor.rgb*=mix(min(1.,.82/max(diffuseColor.r,max(diffuseColor.g,diffuseColor.b))),1.,cEye);', // 街灯和暮色把肉色推得又黄又暗：底色收四成饱和、亮处提四成，回到定稿的冷白；纹身和眼妆的深处不提。眼白、皮肤最亮 .82，再白就像在发光（整体压，不改色相）；虹膜的亮斑画在贴图里，不动
      roughnessmap_fragment: `float roughnessFactor=clamp(mix(mix(mix(cR,.38,cLip),.25,cNail),.10,cEye),.06,1.);`,
      normal_fragment_maps: '{ vec3 n=vec3(texture2D(normalMap,vNormalMapUv).xy*2.-1.,0.); n.xy*=1.-cEye; n.z=sqrt(max(.05,1.-dot(n.xy,n.xy))); normal=normalize(tbn*n); }',
      // 天光垫亮一成多、偏一点粉，店招的冷光也收一半颜色，暮色里脸不发青；遮蔽放轻，掌心的火从下往上照也不成鬼脸；环境光收一点饱和度，天光很蓝时肉色不发灰
      aomap_fragment: '#include <aomap_fragment>\n' + calm('.12', '.55') + '\n{ float a=mix(.66,1.,smoothstep(.0,.8,vAx.x)), g=max(cNail,cEye*.6); vec3 t=vec3(a,mix(a*a,a,.75),mix(a*a,a,.80)); reflectedLight.indirectDiffuse*=t*vec3(1.58,1.34,1.31); reflectedLight.directDiffuse*=t; reflectedLight.directSpecular=min(reflectedLight.directSpecular*mix(.75,1.,g)*a,vec3(mix(1.1,6.,g))); reflectedLight.indirectSpecular*=mix(.45,1.,g)*a; }' }); };
  return mark(m, `gal-skin${morph.map(Number).join('')}${eyes ? 1 : 0}`);
}
/** aux = 遮蔽、根到梢、这束的随机数、内外层；贴图 r 明暗 g 每丝随机 b 深度 a 覆盖。法线是整团头发外形的，双面不翻 */
export function hairMaterial(tex: THREE.Texture, low = false) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .46, metalness: 0, side: THREE.DoubleSide }); m.shadowSide = THREE.DoubleSide; m.name = 'gal-hair';
  m.onBeforeCompile = q => { const s = q as S; dress(s, { tone: [[.10, .06, .068], .92, -.28, .80], hair: true }); s.uniforms.tHair = { value: tex };
    vert(s, 'attribute vec4 aux; attribute vec4 tangent; varying vec4 vAx; varying vec2 vHu; varying vec3 vHt;', 'vAx=aux; vHu=uv; vHt=tangent.xyz;'); s.vertexShader = s.vertexShader.replace('#include <skinnormal_vertex>', '#include <skinnormal_vertex>\n vec3 hT=tangent.xyz;\n#ifdef USE_SKINNING\n hT=(skinMatrix*vec4(hT,0.)).xyz;\n#endif').replace('#include <project_vertex>', '#include <project_vertex>\n vHt=(modelMatrix*vec4(hT,0.)).xyz;');
    frag(s, 'varying vec4 vAx; varying vec2 vHu; varying vec3 vHt; uniform sampler2D tHair; uniform float uHairV; vec3 cT1,cT2;\nfloat chStrand(vec3 H){ float a=dot(cT1,H), b=dot(cT2,H); return min(.9995,max(sqrt(max(0.,1.-a*a)),sqrt(max(0.,1.-b*b))-.004)); }', {
      map_fragment: `vec4 cH=texture2D(tHair,vHu); { float ign=fract(52.9829189*fract(dot(gl_FragCoord.xy+uFrame*5.588,vec2(.06711056,.00583715)))); if(cH.a<${low ? '.5' : 'mix(.5,mix(.12,.88,ign),step(uPass,.5)*smoothstep(.25,.6,vAx.w))'}) discard; }`, // 外层按覆盖率抖动着丢，交给抗锯齿抹平；内层和倒影里硬切
      color_fragment: /* glsl */`
      { float t=vAx.y, r=(vAx.z-.5)*2., k=cH.g-.5; vec3 root=vec3(.400,.150,.195), mid=vec3(.640,.300,.365), tip=vec3(.760,.430,.490); // 樱花粉：发根深一点，往梢变浅
        vec3 c=mix(root,mid,smoothstep(.0,.22,t)); c=mix(c,tip,smoothstep(.35,1.,t+k*.25)); c*=(1.+.17*r)*(.50+.92*cH.r)*mix(.74,1.,smoothstep(.45,.95,vAx.x)); c=mix(c,c*vec3(1.02,.93,.96),smoothstep(.2,.8,vAx.z)); diffuseColor.rgb=mix(vec3(dot(c,vec3(.3,.6,.1))),c,.82)*1.08; }`, // 暮色里粉色发艳，收一点回到定稿的樱花粉
      normal_fragment_maps: 'normal=normalize(vNormal); { vec3 n=transformNormalByInverseViewMatrix(normal,viewMatrix), t=normalize(vHt); float j=(cH.g-.5)*.16; cT1=normalize(t+n*(j-.07)); cT2=normalize(t+n*(j+.10)); }',
      lights_physical_fragment: '#include <lights_physical_fragment>\n material.specularColorBlended=mix(vec3(.045),diffuseColor.rgb*.16,.6);',
      aomap_fragment: shade('mix(.50,1.,vAx.x)*(.75+.25*cH.b)', '.35') + `\nreflectedLight.indirectSpecular*=.5; reflectedLight.directSpecular*=1.1;` }); };
  return mark(m, 'gal-hair' + +low);
}
