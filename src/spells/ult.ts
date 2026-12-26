// 三个大招公用：找地面、找周围的立面和能塌的楼、天空暗下来和云洞。云洞接在渲染模块的天空着色器上，写法对不上就只变暗、不开洞。
import * as THREE from 'three';
import type { Ctx, Hit, V3 } from '../core/contracts';
import { U } from '../render/shared';
import { placedList } from '../city';
import { BASE, json } from '../city/load';
import type { Placed } from '../city/props';

const O = new THREE.Vector3(), D = new THREE.Vector3();
export const clamp = (x: number, a = 0, b = 1) => x < a ? a : x > b ? b : x;
export const ss = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** 从 top 高度往下看，(x,z) 处踩得住的那层面有多高：屋顶、楼板、桥面、废墟都算；车、灯杆、招牌、雨棚这类小东西不算（要四周也差不多高），没有就是路面 */
const HS = [0, 0, 0, 0, 0];
export function surface(ctx: Ctx, x: number, z: number, top: number) {
  const g = ctx.destruction.groundHeight(x, z) || 0; if (top < g + 3.6) return g; D.set(0, -1, 0); let n = 0; for (const [a, b] of AROUND) { const h = ctx.destruction.raycast(O.set(x + a, top, z + b), D, top - g + .5); HS[n++] = h && h.normal.y > .6 ? h.point.y : g; if (n === 1 && HS[0] < g + 3.4) return g; } HS.sort((a, b) => a - b); return HS[2] > g + 3.4 ? HS[2] : g;
}
const AROUND = [[0, 0], [1.1, .3], [-.3, 1.1], [-1.1, -.3], [.3, -1.1]];
/** 起点站在高处时，沿着那层面走：出了边就掉到下面去。at 给每一点只打一条射线 */
export function follow(ctx: Ctx, base: number) { return (x: number, z: number) => { const g = ctx.destruction.groundHeight(x, z) || 0; if (base < g + 3) return g; D.set(0, -1, 0); const h = ctx.destruction.raycast(O.set(x, base + 1.6, z), D, 4.5); return h && h.normal.y > .5 ? h.point.y : g; }; }
/** 大招落在哪：准星指着平面（地面、屋顶、桥面）就是那一点，只保证离人 near 米；指着墙就退到墙外 back 米、落到那儿的面上，离人 min 到 max 米（近处的锥桶、电线杆挡住准星时往外推，推到墙前为止） */
export function groundAt(ctx: Ctx, a: { point: THREE.Vector3; normal: THREE.Vector3; hit: Hit | null }, back: number, max: number, min = 0, near = 6): V3 {
  const P = ctx.player.pos, p = a.point, n = a.normal, sky = !a.hit, flat = n.y >= .6 && !sky; let x = p.x, z = p.z; if (n.y < .6) { x += n.x * back; z += n.z * back; } let dx = x - P.x, dz = z - P.z, d = Math.hypot(dx, dz); const y = ctx.player.yaw; if (d < .5) { dx = -Math.sin(y); dz = -Math.cos(y); d = 1; }
  let l = Math.min(d, max); if (flat) { const up = p.y > (ctx.destruction.groundHeight(p.x, p.z) || 0) + 3; if (l < near) { let q = up ? Math.min(near, Math.max(l, 6)) : near; if (up) while (q > l && surface(ctx, P.x + dx / d * q, P.z + dz / d * q, p.y + 1.5) < p.y - 1.5) q -= .8; l = Math.max(l, q); } } /* 屋顶、桥面上往外推不许推出边 */ else if (sky) l = Math.min(max, Math.max(min, 34)); else if (d < min) l = min;
  if (!flat && l !== d) { const h = ctx.destruction.raycast(O.set(P.x + dx / d * 1.2, P.y + 4.5, P.z + dz / d * 1.2), D.set(dx / d, 0, dz / d), l + back); if (h) l = Math.max(Math.min(min || near, d), h.distance + 1.2 - back); }
  x = P.x + dx / d * l; z = P.z + dz / d * l; return [x, surface(ctx, x, z, sky ? P.y + 2 : p.y + 1.5), z];
}
export interface Wall { p: V3; n: V3; d: number; kind: string }
/** 从 c 上方 y 米处朝四周打一圈射线，返回碰到的立面 */
export function walls(ctx: Ctx, c: V3, y: number, count: number, max: number, turn = 0): Wall[] {
  const out: Wall[] = []; for (let k = 0; k < count; k++) { const a = (k + turn) / count * Math.PI * 2; const h = ctx.destruction.raycast(O.set(c[0], c[1] + y, c[2]), D.set(Math.cos(a), 0, Math.sin(a)), max); if (h && Math.abs(h.normal.y) < .5 && h.kind !== 'body') out.push({ p: [h.point.x, h.point.y, h.point.z], n: [h.normal.x, h.normal.y, h.normal.z], d: h.distance, kind: h.kind }); } return out;
}

/** 天色：dark 0..1 变暗；hole 云洞张开 0..1，heat 洞里的火光 0..1，dir 洞的方向。每帧由陨石按自己的年龄写一次 */
export const sky = { dark: 0, hole: { value: new THREE.Vector4(0, 1, 0, 0) }, heat: { value: new THREE.Vector4(0, 0, 0, 0) } };
/** 立面和楼的盒子，只给“从这儿看得见那儿吗”用。物理那条射线要逐块精算，几十条一起打会卡一下；这里只比大盒子，几百次也就零点几毫秒 */
interface Box { x: number; y: number; z: number; hx: number; hy: number; hz: number; c: number; s: number; id: number }
let boxes: Box[] | null = null; const fixed: Box[] = [], box = (x: number, y: number, z: number, hx: number, hy: number, hz: number, yaw: number, id: number): Box => ({ x, y, z, hx, hy, hz, c: Math.cos(yaw), s: Math.sin(yaw), id });
export async function loadBoxes() { try { const j = await json<{ boxes: number[][] }>(BASE + 'colliders.json'); for (const b of j.boxes) if (b[3] > 1 || b[5] > 1) fixed.push(box(b[0], b[1], b[2], b[3], b[4], b[5], b[6], -1)); } catch (e) { console.warn('大招：楼的盒子没读到，陨石选路时只看可拆的楼 ' + e); } }
export interface House { id: number; p: V3; yaw: number; size: V3; /** 大楼 */ tall: boolean; /** 大楼，而且主体打不倒（旧资产，网址 towers=0） */ tower: boolean; asset: Placed['asset'] }
let houses: House[] | null = null;
/** 整栋塌得下来：小楼都行；大楼要有柱群（column），旧的那三栋是一根实心芯子，打不倒 */
export const falls = (a: Placed['asset']) => { for (const k in a.protos) if (a.protos[k].kind === 'column') return true; return false; };
/** 能拆的楼（含大楼） */
export function buildings() { if (!houses?.length) houses = placedList().filter(p => /^(zakkyo|tower)/.test(p.item.a)).map(p => ({ id: p.id, p: p.item.p, yaw: p.item.yaw, size: p.asset.size, tall: /^tower/.test(p.item.a), tower: /^tower/.test(p.item.a) && !falls(p.asset), asset: p.asset })); return houses; }
/** 选路之前调一次：哪些楼还立着 */
export function scanBoxes(ctx: Ctx) { boxes = [...fixed]; for (const h of buildings()) if (ctx.destruction.standing?.(h.id, [0, h.size[1] * .6, h.size[2] * .4]) !== false) boxes.push(box(h.p[0], h.p[1] + h.size[1] / 2, h.p[2], h.size[0] / 2, h.size[1] / 2, h.size[2] / 2, h.yaw, h.id)); }
/** 从 a 到 b 有没有楼挡着，pad 是盒子放大多少米 */
export function blocked(ax: number, ay: number, az: number, bx: number, by: number, bz: number, pad = 0) {
  for (const b of boxes!) { const x = ax - b.x, z = az - b.z, dx = bx - ax, dy = by - ay, dz = bz - az, ox = x * b.c - z * b.s, oz = x * b.s + z * b.c, oy = ay - b.y, ex = dx * b.c - dz * b.s, ez = dx * b.s + dz * b.c; let t0 = 0, t1 = 1; const f = (o: number, d: number, h: number) => { if (Math.abs(d) < 1e-9) { if (Math.abs(o) > h) t1 = -1; return; } const u = (-h - o) / d, v = (h - o) / d; t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v)); }; f(ox, ex, b.hx + pad); if (t0 <= t1) f(oy, dy, b.hy + pad); if (t0 <= t1) f(oz, ez, b.hz + pad); if (t0 <= t1) return true; } return false;
}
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
 vec3 fire=mix(vec3(.42,.075,.012),vec3(2.9,1.05,.30),pow(smoothstep(1.,.05,r/max(R,.02)+n*1.1),1.7)); c=mix(c,vec3(l*.18)+fire*hot,open*k); c+=vec3(.95,.25,.055)*rim*hot*clamp(.55+n*1.6,0.,1.4)*k; c+=vec3(.13,.034,.009)*hot*k*exp(-r*3.4)+vec3(.085,.019,.007)*hot*k*exp(-r*1.15)*(.55+1.3*max(n+.35,0.))*smoothstep(.35,.6,cs); }
void main(){`).replace(key, 'hole(d,c); ' + key); m.needsUpdate = true;
}
/** 每帧一次。暗下来 = 天空整体降档，环境光跟着降 */
export function applySky(ctx: Ctx) { if (sky.dark === last) return; if (Number.isNaN(base) || last <= 0) base = U.uSkyR.value.x; last = sky.dark; const tune = (ctx.render as unknown as { tune: Record<string, number> }).tune, k = 1 - .42 * sky.dark; if (tune) { grey = tune.grey / pass; tune.grey = grey * k; pass = k; } /* 自动曝光会把暗下来的天又提亮，目标灰一起降；除掉上次乘的再乘新的，不吃掉玩家自己调的亮度 */ U.uSkyR.value.x = base - sky.dark * 1.5; ctx.render.scene.environmentIntensity = 1 - .62 * sky.dark; }
/** 碎冰炸起时的一团白雾 */
export function slabFog(ctx: Ctx, p: V3, i: number) { ctx.fx.spawn('dustPuff', { pos: p, radius: 2.4 + i % 3 * .7, intensity: .9, color: [.66, .72, .80], vel: [0, 1.6, 0] }); }
/** 一栋楼的窗：中心、朝外的方向、窗后楼板的位置（楼的本地坐标，问它还在不在） */
export interface Win { p: V3; n: V3; w: number; h: number; id: number; slab: V3 }
const wins = new Map<number, Win[]>(), Q = new THREE.Quaternion(), N = new THREE.Vector3();
export function windows(h: House) {
  let L = wins.get(h.id); if (L) return L; wins.set(h.id, L = []); const c = Math.cos(h.yaw), s = Math.sin(h.yaw);
  for (const q of h.asset.pieces) { const P = h.asset.protos[q.p]; if (P.kind !== 'glass' || q.t[1] < 1 || P.half[0] * P.half[1] < .12) continue; const [a, b, d] = P.half; N.set(+(a < b && a < d), 0, +(d <= a && d <= b)); if (q.q) N.applyQuaternion(Q.set(...q.q)); if (Math.abs(N.y) > .5) continue; if (N.x * q.t[0] + N.z * q.t[2] < 0) N.negate(); const x = N.x, z = N.z; // 朝离开楼心的那边
    L.push({ p: [h.p[0] + q.t[0] * c + q.t[2] * s, h.p[1] + q.t[1], h.p[2] - q.t[0] * s + q.t[2] * c], n: [x * c + z * s, 0, -x * s + z * c], w: Math.max(P.half[0], P.half[2]), h: P.half[1], id: h.id, slab: [q.t[0] - x * 1.3, q.t[1] - P.half[1] - 1, q.t[2] - z * 1.3] }); }
  return L;
}
