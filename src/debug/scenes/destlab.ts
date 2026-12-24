// 破坏调试：?scene=destlab&b=zakkyo_a。键 1 炸墙 2 断两根角柱 3 断整排底层柱 4 引力抓取（再按一次甩出去）5 或 R 倒流
import * as THREE from 'three';
import type { Ctx, V3 } from '../../core/contracts';
export default async function (ctx: Ctx, game: { key(c: string, d: boolean): void }) {
  const D = ctx.destruction, name = ctx.params.get('b') ?? 'testbuilding', S = ctx.render.scene;
  if (!S.getObjectByName('ground')) { const g = new THREE.Mesh(new THREE.PlaneGeometry(300, 300).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x2b2e31, roughness: 0.6 })); g.name = 'ground'; g.receiveShadow = true; S.add(g); }
  const id = await D.spawn(name, [0, 0, 0], 0), n = +(ctx.params.get('n') ?? 1); for (let i = 1; i < n; i++) await D.spawn(name, [i * 22, 0, 0], 0);
  const v = (window as unknown as { __destr: { view: { insts: { L: { json: { size: V3; protos: Record<string, { kind: string }>; pieces: { p: string; t: V3; floor: number }[] } } }[] } } }).__destr.view, J = v.insts[id].L.json, W = J.size; for (let i = 0; i < 5; i++) await D.spawn(ctx.params.get('car') ?? 'testcar', [-10 + i * 4.6, 0, W[2] / 2 + 6 + (i % 2) * 3], 0.4 * i);
  const cols = J.pieces.filter(p => J.protos[p.p].kind === 'column' && p.floor === 0), cut = (f: (t: V3) => boolean) => { for (const c of cols) if (f(c.t)) D.damage({ shape: 'sphere', pos: c.t, radius: 0.9, amount: 14, kind: 'blast', impulse: 5 }); }, zs = Math.max(...cols.map(c => c.t[2])), xs = Math.max(...cols.map(c => Math.abs(c.t[0]))), xm = Math.max(...cols.map(c => c.t[0])), xn = Math.min(...cols.map(c => c.t[0])); let field = 0; void xs;
  const act: Record<string, () => void> = {
    wall() { D.damage({ shape: 'sphere', pos: [0, 7, W[2] / 2 + 0.3], radius: 5, amount: 3, kind: 'blast', impulse: 17, upBias: 0.25 }); }, corner() { cut(t => t[2] > zs - 0.3 && (t[0] > xm - 0.3 || t[0] < xn + 0.3)); }, one() { cut(t => t[2] > zs - 0.3 && t[0] > xm - 0.3); }, row() { cut(t => t[2] > zs - 0.3); }, half() { cut(t => t[2] > 0); }, all() { cut(() => true); },
    grab() { if (field) { D.removeField(field); field = 0; D.damage({ shape: 'sphere', pos: [0, 9, W[2] / 2 + 9], radius: 7, amount: 0.3, kind: 'blast', impulse: 22, dir: [0.3, 0.1, 1] }); } else field = D.addField({ type: 'attract', pos: [0, 9, W[2] / 2 + 9], radius: 16, strength: 32, hold: 2, maxMass: 9000 }); },
  };
  const keys: Record<string, string> = { Digit1: 'wall', Digit2: 'corner', Digit3: 'row', Digit4: 'grab' };
  addEventListener('keydown', e => { if (e.repeat) return; if (keys[e.code]) act[keys[e.code]](); if (e.code === 'Digit5') game.key('KeyR', true); }); addEventListener('keyup', e => { if (e.code === 'Digit5') game.key('KeyR', false); });
  // 给场景 JSON 里的断言用：楼现在多高、几件不在原位、离原位最远多少毫米
  const V = (window as unknown as { __destr: { view: { insts: { id: number; name: string; base: number; nP: number; nParts: number }[]; owner: Int32Array; rest: Float64Array; now: Float64Array; movers: number[]; partPose(p: number, o: Float64Array): void } } }).__destr.view, P = new Float64Array(7);
  const state = () => { const n = V.insts[id]; let top = 0, away = 0, mm = 0; for (const i of V.insts) if (i) for (let p = i.base; p < i.base + i.nP; p++) { const o = V.owner[p]; if (i.id === id && o !== -1) away++; if (o === -2) { mm = 1e6; continue; } V.partPose(p, P); mm = Math.max(mm, 1000 * Math.hypot(P[0] - V.rest[p * 7], P[1] - V.rest[p * 7 + 1], P[2] - V.rest[p * 7 + 2])); } for (let p = n.base; p < n.base + n.nParts; p++) if (V.owner[p] !== -2) { V.partPose(p, P); top = Math.max(top, P[1]); } return { top: +top.toFixed(2), away, mm: +mm.toFixed(3), pieces: n.nP }; };
  const must = (ok: boolean, name: string, info: unknown) => { if (!ok) throw new Error('不过：' + name + ' ' + JSON.stringify(info)); return '通过：' + name + ' ' + JSON.stringify(info); };
  Object.assign(window, { __lab: { ...act, state, must, stats: () => D.stats!() } });
}
