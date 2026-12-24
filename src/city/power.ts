// 按位置供电：停电先闪几下再灭，恢复时一片一片亮。完全由 now 求值，倒流自动成立。
import * as THREE from 'three';
import type { Ctx, V3 } from '../core/contracts';
const MAX = 4, CELL = 17;
interface Out { x: number; z: number; r: number; t0: number; dur: number }
const list: Out[] = [];
/** 所有街区材质共用的 uniform，直接按引用塞进 shader.uniforms */
export const powerUniforms = {
  uNow: { value: 0 },
  uOut: { value: Array.from({ length: MAX }, () => new THREE.Vector4(0, 0, 0, 1e9)) },
  uOutDur: { value: new THREE.Vector4() },
};
/** GLSL：float cityPower(vec2 xz)。同一格（17 米）一起亮灭，和 JS 版一致 */
export const powerGLSL = /* glsl */`
uniform float uNow; uniform vec4 uOut[${MAX}]; uniform vec4 uOutDur;
float cpHash(vec2 p){ p=fract(p*vec2(.1031,.1030)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x); }
float cityPower(vec2 xz){
  float pw=1.; vec2 c=floor(xz/${CELL}.)+.5; float h=cpHash(c+71.);
  for(int i=0;i<${MAX};i++){ vec4 o=uOut[i]; float d=distance(c*${CELL}.,o.xy); if(d>o.z) continue;
    float t=uNow-o.w-d*.006-h*.22; if(t<0.) continue; float back=uOutDur[i]*(.72+.28*h); float v;
    if(t<.75) v=step(.42+t*.5,cpHash(vec2(floor(t*17.)+3.,h*91.)))*(.35+.65*h);
    else if(t<back) v=0.;
    else { float u=t-back; v=u>.9?1.:step(.5-u*.5,cpHash(vec2(floor(u*15.)+9.,h*57.)))*(.4+.6*u); }
    pw=min(pw,v); }
  return pw; }`;
const fract = (v: number) => v - Math.floor(v), step = (e: number, v: number) => (v < e ? 0 : 1);
function hash(x: number, y: number) { x = fract(x * 0.1031); y = fract(y * 0.103); const d = x * (y + 33.33) + y * (x + 33.33); x += d; y += d; return fract((x + y) * x); }
/** 0..1，和着色器同一套算法 */
export function powerAt(x: number, z: number, now: number): number {
  let pw = 1; const cx = Math.floor(x / CELL) + 0.5, cz = Math.floor(z / CELL) + 0.5, h = hash(cx + 71, cz + 71);
  for (const o of list) {
    const d = Math.hypot(cx * CELL - o.x, cz * CELL - o.z); if (d > o.r) continue;
    const t = now - o.t0 - d * 0.006 - h * 0.22; if (t < 0) continue; const back = o.dur * (0.72 + 0.28 * h); let v: number;
    if (t < 0.75) v = step(0.42 + t * 0.5, hash(Math.floor(t * 17) + 3, h * 91)) * (0.35 + 0.65 * h); else if (t < back) v = 0;
    else { const u = t - back; v = u > 0.9 ? 1 : step(0.5 - u * 0.5, hash(Math.floor(u * 15) + 9, h * 57)) * (0.4 + 0.6 * u); }
    pw = Math.min(pw, v);
  }
  return pw;
}
export function initPower(ctx: Ctx) {
  const push = () => { for (let i = 0; i < MAX; i++) { const o = list[i]; if (o) { powerUniforms.uOut.value[i].set(o.x, o.z, o.r, o.t0); powerUniforms.uOutDur.value.setComponent(i, o.dur); } else powerUniforms.uOut.value[i].set(0, 0, 0, 1e9); } };
  ctx.bus.on('blackout', (e: { pos: V3; radius: number; duration: number }) => { if (ctx.time.rewinding) return; if (list.length >= MAX) list.shift(); list.push({ x: e.pos[0], z: e.pos[2], r: e.radius, t0: ctx.time.now, dur: e.duration }); push(); });
  ctx.bus.on('reset', () => { list.length = 0; push(); });
  // 松开倒流键后，还没发生的停电作废
  ctx.bus.on('rewind', e => { if (e.active) return; for (let i = list.length - 1; i >= 0; i--) if (list[i].t0 > ctx.time.now) list.splice(i, 1); push(); });
}
const p3: V3 = [0, 0, 0]; let told = false;
/** 每帧：推时间；把当前最近的停电告诉渲染模块（城市材质、灯都在它那边） */
export function updatePower(ctx: Ctx) {
  powerUniforms.uNow.value = ctx.time.now; const o = list[list.length - 1];
  if (!o) { if (told) { ctx.render.setPower(p3, 1e4, 1); told = false; } return; }
  p3[0] = o.x; p3[1] = 0; p3[2] = o.z; ctx.render.setPower(p3, o.r, powerAt(o.x, o.z, ctx.time.now)); told = true;
}
export const outages = () => list.length;
