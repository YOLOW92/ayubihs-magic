// 三个大招公用：找地面、找周围的立面和能塌的楼、天空暗下来和云洞。云洞接在渲染模块的天空着色器上，写法对不上就只变暗、不开洞。
import * as THREE from 'three';
import type { Ctx, V3 } from '../core/contracts';
import { U } from '../render/shared';

const O = new THREE.Vector3(), D = new THREE.Vector3();
export const clamp = (x: number, a = 0, b = 1) => x < a ? a : x > b ? b : x;
export const ss = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** 准星落在墙上、天上时，换成它脚下的地面；离墙留 back 米；离人 min 到 max 米（近处的锥桶、电线杆挡住准星时往外推，推到墙前为止） */
export function groundAt(ctx: Ctx, p: THREE.Vector3, n: THREE.Vector3, back: number, max: number, min = 0): V3 {
  const P = ctx.player.pos; let x = p.x, z = p.z; if (Math.abs(n.y) < .6) { x += n.x * back; z += n.z * back; } const dx = x - P.x, dz = z - P.z, d = Math.hypot(dx, dz); if (d > max) { x = P.x + dx / d * max; z = P.z + dz / d * max; }
  else if (d < min) { const y = ctx.player.yaw, sx = d > 3 ? dx / d : -Math.sin(y), sz = d > 3 ? dz / d : -Math.cos(y); let l = min; const h = ctx.destruction.raycast(O.set(P.x + sx * 1.2, P.y + 4.5, P.z + sz * 1.2), D.set(sx, 0, sz), min + back); if (h) l = Math.max(Math.min(min, d), h.distance + 1.2 - back); x = P.x + sx * l; z = P.z + sz * l; }
  return [x, ctx.destruction.groundHeight(x, z) || 0, z];
}
export interface Wall { p: V3; n: V3; d: number; kind: string }
/** 从 c 上方 y 米处朝四周打一圈射线，返回碰到的立面 */
export function walls(ctx: Ctx, c: V3, y: number, count: number, max: number, turn = 0): Wall[] {
  const out: Wall[] = []; for (let k = 0; k < count; k++) { const a = (k + turn) / count * Math.PI * 2; const h = ctx.destruction.raycast(O.set(c[0], c[1] + y, c[2]), D.set(Math.cos(a), 0, Math.sin(a)), max); if (h && Math.abs(h.normal.y) < .5 && h.kind !== 'body') out.push({ p: [h.point.x, h.point.y, h.point.z], n: [h.normal.x, h.normal.y, h.normal.z], d: h.distance, kind: h.kind }); } return out;
}

/** 天色：dark 0..1 变暗；hole 云洞张开 0..1，heat 洞里的火光 0..1，dir 洞的方向。每帧由陨石按自己的年龄写一次 */
export const sky = { dark: 0, hole: { value: new THREE.Vector4(0, 1, 0, 0) }, heat: { value: new THREE.Vector4(0, 0, 0, 0) } };
let base = NaN, last = -1, grey = 1, pass = 1;
export function initSky(ctx: Ctx) {
  const m = (ctx.render.scene.getObjectByName('sky') as THREE.Mesh | undefined)?.material as THREE.RawShaderMaterial | undefined, key = 'o=vec4(c*mix('; if (!m || !m.fragmentShader.includes(key)) { console.warn('法术：天空着色器的写法变了，云洞没接上'); return; }
  m.uniforms.uHole = sky.hole; m.uniforms.uHeat = sky.heat; m.uniforms.tNz = U.tNoise;
  // 洞：绕着洞心的方向把云往外推开，边上翻起一圈厚的，里面透出火光。边缘用噪声咬碎，慢慢打转
  m.fragmentShader = m.fragmentShader.replace('void main(){', `uniform vec4 uHole,uHeat; uniform sampler2D tNz;
void hole(vec3 d, inout vec3 c){ float k=uHole.w; if(k<.002) return; vec3 h=uHole.xyz; float cs=dot(d,h); if(cs<.35) return; vec3 x=normalize(cross(h,vec3(0.,1.,.01))), y=cross(x,h); vec2 p=vec2(dot(d,x),dot(d,y))/cs; float r=length(p), a=atan(p.y,p.x), t=uHeat.y, sw=t*.10+.55/(r*3.+.35); vec2 q=vec2(cos(a+sw),sin(a+sw))*r;
 float n=textureLod(tNz,q*.9+.17,0.).r*.6+textureLod(tNz,q*2.3-.3*t*.05,0.).g*.3+textureLod(tNz,q*5.7,0.).b*.16-.5; float R=.30*k, e=(r+n*(.16+.10*k)-R)/max(R,.05);
 float open=1.-smoothstep(-.42,.10,e), rim=exp(-e*e*5.)*(1.-open*.6), roll=exp(-max(e,0.)*1.6); float l=dot(c,vec3(.3,.6,.1)); float hot=uHeat.x;
 c*=mix(1.,clamp(.22+.55*(n+.5),.1,.8),roll*k*(1.-open)); // 被推开的云堆厚了，发黑
 vec3 fire=mix(vec3(.42,.075,.012),vec3(2.9,1.05,.30),pow(smoothstep(1.,.05,r/max(R,.02)+n*1.1),1.7)); c=mix(c,vec3(l*.18)+fire*hot,open*k); c+=vec3(.95,.25,.055)*rim*hot*clamp(.55+n*1.6,0.,1.4)*k; c+=vec3(.13,.034,.009)*hot*k*exp(-r*3.4); }
void main(){`).replace(key, 'hole(d,c); ' + key); m.needsUpdate = true;
}
/** 每帧一次。暗下来 = 天空整体降档，环境光跟着降 */
export function applySky(ctx: Ctx) { if (sky.dark === last) return; if (Number.isNaN(base) || last <= 0) base = U.uSkyR.value.x; last = sky.dark; const tune = (ctx.render as unknown as { tune: Record<string, number> }).tune, k = 1 - .42 * sky.dark; if (tune) { grey = tune.grey / pass; tune.grey = grey * k; pass = k; } /* 自动曝光会把暗下来的天又提亮，目标灰一起降；除掉上次乘的再乘新的，不吃掉玩家自己调的亮度 */ U.uSkyR.value.x = base - sky.dark * 1.5; ctx.render.scene.environmentIntensity = 1 - .62 * sky.dark; }
/** 碎冰炸起时的一团白雾 */
export function slabFog(ctx: Ctx, p: V3, i: number) { ctx.fx.spawn('dustPuff', { pos: p, radius: 2.4 + i % 3 * .7, intensity: .9, color: [.66, .72, .80], vel: [0, 1.6, 0] }); }
