// 信号灯相位。涩谷是全向步行：两个车行相位之后，所有人行灯一起绿。按 now 求值，停电就灭
import * as THREE from 'three';
import type { Ctx, V3 } from '../core/contracts';
import type { Item, Placed } from './props';
import { powerGLSL, sharedUniforms } from './power';
export const CYCLE = 84;
export type Lamp = 'green' | 'yellow' | 'red';
const at = (now: number) => (((now + 55) % CYCLE) + CYCLE) % CYCLE;
/** phase 0 = 东西向车流，1 = 南北向 */
export function vehicle(phase: number, now: number): Lamp { const u = at(now) - (phase ? 27 : 0); return u >= 0 && u < 21 ? 'green' : u >= 21 && u < 24 ? 'yellow' : 'red'; }
/** 人行灯：54 到 76 秒绿，之后闪 5 秒 */
export function walk(now: number): 'green' | 'flash' | 'red' { const t = at(now); return t >= 54 && t < 76 ? 'green' : t >= 76 && t < 81 ? 'flash' : 'red'; }
const COL: V3[] = [[0.1, 1.5, 1.05], [1.7, 1.0, 0.12], [1.9, 0.13, 0.07], [0.1, 1.45, 1.0], [1.8, 0.14, 0.08]];
export interface SignalLight { pos: V3; color: V3; on: boolean }
/** 每盏灯五个镜片；亮的画成朝前的发光圆片，点阵颗粒感在着色器里 */
export function createSignals(ctx: Ctx, items: Item[], placed: Placed[], watch: (p: Placed) => { ok: boolean; moved: boolean; pos: THREE.Vector3; quat: THREE.Quaternion } | null) {
  const n = items.length * 5; if (!n) return { update() {} };
  const g = new THREE.InstancedBufferGeometry(), q = new THREE.PlaneGeometry(2, 2); g.index = q.index; g.setAttribute('position', q.getAttribute('position')); g.setAttribute('uv', q.getAttribute('uv'));
  const pos = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4), rot = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4), local: THREE.Vector3[] = [], col = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); col.setUsage(THREE.DynamicDrawUsage); g.setAttribute('ip', pos); g.setAttribute('iq', rot); pos.setUsage(THREE.DynamicDrawUsage); rot.setUsage(THREE.DynamicDrawUsage); g.setAttribute('ic', col); g.instanceCount = n;
  items.forEach((it, i) => {
    const L = placed.find(p => p.item === it)?.asset, D: V3[] = L?.lights && L.lights.length >= 5 ? L.lights.map(l => l.pos) : [[-0.9, 5.2, 0.2], [-0.5, 5.2, 0.2], [-0.1, 5.2, 0.2], [0, 2.5, 0.2], [0, 2.8, 0.2]], R = (L as { lampR?: number } | undefined)?.lampR ?? 0.14, c = Math.cos(it.yaw), s = Math.sin(it.yaw);
    for (let k = 0; k < 5; k++) { const d = D[k], z = d[2] + 0.03; pos.setXYZW(i * 5 + k, it.p[0] + d[0] * c + z * s, it.p[1] + d[1], it.p[2] - d[0] * s + z * c, 0); local.push(new THREE.Vector3(d[0], d[1], z)); rot.setXYZW(i * 5 + k, 0, Math.sin(it.yaw / 2), 0, Math.cos(it.yaw / 2)); col.setW(i * 5 + k, L ? R * (k > 2 ? 0.75 : 1) : 0); }
  });
  const m = new THREE.ShaderMaterial({ uniforms: sharedUniforms, side: THREE.DoubleSide, vertexShader: 'attribute vec4 ip,ic,iq; varying vec3 c; varying vec2 u; varying vec3 w; void main(){ u=uv*2.-1.; c=ic.rgb; vec2 p=position.xy*ic.w; if(dot(ic.rgb,vec3(1.))<.01) p*=0.; vec3 a=vec3(p,0.); a+=2.*cross(iq.xyz,cross(iq.xyz,a)+iq.w*a); w=ip.xyz+a; gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }',
    fragmentShader: powerGLSL + 'varying vec3 c; varying vec2 u; varying vec3 w; void main(){ float r=length(u); if(r>1.) discard; vec2 f=fract(u*6.5)-.5; float px=fwidth(u.x)*6.5; float d=mix(smoothstep(.46,.2,length(f))*1.6+.25,.95,smoothstep(.25,.8,px)); gl_FragColor=vec4(c*d*7.*smoothstep(1.,.9,r)*powerAt(w),1.); }' });
  const mesh = new THREE.Mesh(g, m); mesh.name = 'signals'; mesh.frustumCulled = false; ctx.render.scene.add(mesh);
  const own = items.map(it => placed.find(p => p.item === it)); let last = -1; const wasMoved = items.map(() => false), v = new THREE.Vector3();
  return {
    /** 每帧调用，不产生新对象；相位没变就不动缓冲 */
    update() {
      const now = ctx.time.now, a = vehicle(0, now), b = vehicle(1, now), w = walk(now), blink = w === 'flash' && Math.floor(now * 4) % 2 === 0;
      let key = (a === 'green' ? 0 : a === 'yellow' ? 1 : 2) + 3 * (b === 'green' ? 0 : b === 'yellow' ? 1 : 2) + 9 * (w === 'green' ? 0 : w === 'flash' ? 1 : 2) + (blink ? 27 : 0), bits = 0;
      for (let i = 0; i < items.length; i++) { const p = own[i], w = p && watch(p); if (!w || w.ok) bits |= 1 << i;
        if (w && (w.moved || wasMoved[i])) { wasMoved[i] = w.moved; for (let k = 0; k < 5; k++) { v.copy(local[i * 5 + k]).applyQuaternion(w.quat).add(w.pos); pos.setXYZW(i * 5 + k, v.x, v.y, v.z, 0); rot.setXYZW(i * 5 + k, w.quat.x, w.quat.y, w.quat.z, w.quat.w); } pos.needsUpdate = rot.needsUpdate = true; } } key += bits * 64; if (key === last) return; last = key;
      for (let i = 0; i < items.length; i++) { const v = items[i].phase ? b : a, live = (bits >> i) & 1; for (let k = 0; k < 5; k++) { const on = live && (k === 0 ? v === 'green' : k === 1 ? v === 'yellow' : k === 2 ? v === 'red' : k === 3 ? w === 'green' || blink : w === 'red'), c = COL[k]; col.setXYZ(i * 5 + k, on ? c[0] : 0, on ? c[1] : 0, on ? c[2] : 0); } } col.needsUpdate = true;
    },
  };
}
