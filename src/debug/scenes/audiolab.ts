// 声音调试场景：左边列出每个声音名，点一下播一次（循环声再点一次停）；右边触发事件。
// 测试用：await __audio.ready(); __audio.names; __audio.play('explosion_near#2',{pos:[0,1,-20]}); __audio.event('blast'); __audio.stats()
import * as THREE from 'three';
import type { Ctx, V3 } from '../../core/contracts';
import type { AudioLab } from '../../audio';
export default async function (ctx: Ctx) {
  const s = ctx.render.scene; s.add(new THREE.Mesh(new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x2a2e33, roughness: 0.5 })), new THREE.HemisphereLight(0x8899bb, 0x222222, 1));
  const lab = (ctx.audio as unknown as { lab: AudioLab }).lab, P: V3 = [0, 2, -20], live = new Map<string, { stop(f?: number): void }>(), B = ctx.bus;
  const EV: Record<string, () => void> = {
    fall: () => fall(B, ctx),
    blast: () => B.emit('explosion', { pos: [...P], radius: 9, strength: 1 }), farblast: () => B.emit('explosion', { pos: [30, 5, -100], radius: 9, strength: 1 }), meteor: () => B.emit('explosion', { pos: [0, 0, -45], radius: 28, strength: 4 }),
    collapse: () => B.emit('collapse', { pos: [0, 0, -34], size: [18, 24, 14], mass: 1300, building: 'lab' }), quake: () => B.emit('quake', { pos: [0, 0, -4], dir: [0, 0, -1], length: 40, strength: 1 }),
    lightning: () => B.emit('lightning', { from: [8, 200, -25], to: [8, 20, -25], strength: 1 }), blackout: () => B.emit('blackout', { pos: P, radius: 40, duration: 6 }), freeze: () => B.emit('freeze', { pos: P, radius: 8 }), ignite: () => B.emit('ignite', { pos: [...P], radius: 3, duration: 10 }),
    glass: () => { for (let i = 0; i < 40; i++) B.emit('glass', { pos: [(i % 8) * 3 - 12, i / 2, -20], normal: [0, 0, 1], area: 3, vel: [0, 0, 3] }); }, concrete: () => B.emit('fracture', { pos: P, size: 1.6, mat: 'concrete', vel: [0, 0, 0], count: 6 }), car: () => B.emit('impact', { pos: P, normal: [0, 1, 0], energy: 6e4, mat: 'car' }),
    slam: () => B.emit('impact', { pos: P, normal: [0, 1, 0], energy: 1e6, mat: 'concrete' }), slowmo: () => ctx.slowmo('lab', 0.3, 2.5), rewindOn: () => ctx.input.inject({ key: 'KeyR', down: true }), rewindOff: () => ctx.input.inject({ key: 'KeyR', down: false }),
  };
  const play = (n: string, o: { pos?: V3; gain?: number; rate?: number } = {}) => { const r = n.split('#')[0]; if (live.has(r)) { live.get(r)!.stop(0.5); live.delete(r); return; } const h = ctx.audio.play(n, { pos: P, ...o }); if (lab.bank.info[r]?.loop) live.set(r, h); }; // 名字放随机变体，后面的数字放指定变体
  const api = { get names() { return lab.bank.names(); }, events: Object.keys(EV), play, event: (n: string) => EV[n]?.(), stats: () => ctx.audio.stats!(), async ready() { ctx.audio.unlock(); await lab.bank.loadAll(); return lab.bank.count; }, lab, rms: null as null | (() => number) };
  (window as unknown as { __audio: typeof api }).__audio = api;
  const box = document.createElement('div'); box.style.cssText = 'position:fixed;inset:8px;display:flex;gap:16px;font:12px sans-serif;color:#ddd;pointer-events:none;align-items:flex-start'; document.body.append(box);
  const css = 'background:#333;color:#ddd;border:0;padding:3px 6px;text-align:left;cursor:pointer', btn = (t: string, f: () => void, w = '') => { const b = document.createElement('button'); b.textContent = t; b.style.cssText = css + ';' + w; b.onclick = f; return b; };
  const col = (t: string, L: string[], f: (n: string) => void, vars?: (n: string) => number) => { const d = document.createElement('div'); d.style.cssText = `pointer-events:auto;background:#0009;padding:8px;columns:${vars ? 3 : 1};column-gap:6px`; d.append(Object.assign(document.createElement('b'), { textContent: t })); for (const n of L) { const r = document.createElement('div'); r.style.cssText = 'display:flex;gap:2px;margin:2px 0;break-inside:avoid'; r.append(btn(n, () => f(n), 'flex:1')); const k = vars?.(n) ?? 1; if (k > 1) for (let i = 0; i < k; i++) r.append(btn(String(i), () => f(n + '#' + i), 'padding:3px 5px;background:#444')); d.append(r); } box.append(d); };
  while (!api.names.length) await new Promise(r => setTimeout(r, 50));
  col('声音（右边数字是变体）', api.names, n => play(n), n => lab.bank.info[n].v.length); col('事件', api.events, n => api.event(n));
}
/** 一栋楼塌的完整事件：开始塌 → 各层压碎 → 收尾，能量和间隔照物理模块真实录下来的量级 */
function fall(B: Ctx['bus'], ctx: Ctx) {
  const at = (t: number, f: () => void) => { const t0 = ctx.time.now + t, id = setInterval(() => { if (ctx.time.now >= t0) { clearInterval(id); f(); } }, 8); }, hit = (e: number) => B.emit('impact', { pos: [(ctx.rand() - 0.5) * 14, 1, -34 + (ctx.rand() - 0.5) * 12], normal: [0, 1, 0], energy: e, mat: 'concrete' });
  at(0, () => B.emit('collapse', { pos: [0, 13, -34], size: [12, 23, 16], mass: 910, building: 'lab' })); for (let i = 0; i < 40; i++) at(0.1 + i * 0.05, () => hit(5e3 + ctx.rand() * 3e4));
  for (const [t, m] of [[2.1, 750], [2.35, 590], [5.4, 430], [6.9, 250]]) at(t, () => { B.emit('collapse', { pos: [0, 3, -34], size: [11.6, 3, 14.4], mass: m, building: 'lab' }); for (let i = 0; i < 6; i++) hit(m * 3500); }); for (let i = 0; i < 160; i++) at(2.2 + i * 0.045, () => hit(Math.pow(10, 3.5 + ctx.rand() * 2.2)));
}
