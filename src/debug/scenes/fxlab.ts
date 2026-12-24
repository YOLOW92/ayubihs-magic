// 特效试验场。?scene=fxlab&fx=fireball&r=4.5[&dur=6][&k=1][&every=0 只放一次][&cam=near|mid|far|top|low|crack][&x=&z= 平移场子]，或 fx=chaos 压力测试。
// 默认是一块地加几面墙；&noground=1&nowalls=1 在真街上放。测试脚本里用 __fx.fire('名字')、__fx.emit(事件, 参数)、__fx.clear()。
import * as THREE from 'three';
import type { Ctx, FxKind, V3 } from '../../core/contracts';
import type { Game } from '../../main';
const RAD: Partial<Record<FxKind, number>> = { fireball: 4.5, smokeColumn: 1.4, dustPuff: 2.5, dustSurge: 14, shockwave: 14, heatHaze: 3, embers: 2, sparks: .6, glassBurst: 1.6, debrisSpray: 1.2, groundCrack: 2.2, groundDust: 5, lens: 4, lightningBolt: 1, frostSpread: 7, coldFog: 7, tornado: 3, fireTornado: 2.6, steam: 1.2, fire: 1.4, meteorTrail: 1.6, scorch: 2.5, waterSplash: 1.4, paper: 2 };
export default async function (ctx: Ctx, game: Game) {
  const q = ctx.params, S = ctx.render.scene, kind = (q.get('fx') ?? 'fireball') as FxKind, r = +(q.get('r') ?? RAD[kind] ?? 2), k = +(q.get('k') ?? 1), dur = q.has('dur') ? +q.get('dur')! : undefined;
  const mat = ctx.render.cityMaterial('opaque'), g = new THREE.Mesh(new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: .45 })); g.receiveShadow = true;
  // 默认是空场子：把街区藏起来，只留天和太阳；加 &noground=1&nowalls=1 就在真街上放
  if (!q.has('noground')) { for (const o of S.children) if (!/^(sky|sun|hero|fx\.)/.test(o.name) && !(o as THREE.Light).isLight && o !== ctx.render.camera) o.visible = false; S.add(g); }
  const box = (x: number, y: number, z: number, w: number, h: number, d: number) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color: 0x77736c, roughness: .85 })); b.position.set(x, y + h / 2, z); b.castShadow = b.receiveShadow = true; S.add(b); }; void mat;
  if (!q.has('nowalls')) { box(-14, 0, -16, 12, 22, 10); box(12, 0, -20, 16, 30, 12); box(-24, 0, 2, 8, 14, 16); box(5.5, 0, -3.5, 1.2, 3, 5); box(-5, 0, 3.2, 1.8, 1.4, 4.2); box(3, 0, 5, .5, 1.7, .5); }
  const views: Record<string, { pos: V3; look: V3; fov: number }> = { near: { pos: [1.5, 1.7, 14], look: [0, 3, 0], fov: 60 }, mid: { pos: [4, 2.2, 24], look: [0, 5, 0], fov: 55 }, far: { pos: [-3, 3, 36], look: [0, 7.5, 0], fov: 58 }, top: { pos: [6, 16, 16], look: [0, 0, 0], fov: 55 }, low: { pos: [.8, 1.6, 6.5], look: [0, 1.2, 0], fov: 60 }, crack: { pos: [2.5, 3.2, 9], look: [0, 0, 1], fov: 60 } };
  const X = +(q.get('x') ?? 0), Zz = +(q.get('z') ?? 0); for (const v of Object.values(views)) { v.pos[0] += X; v.pos[2] += Zz; v.look[0] += X; v.look[2] += Zz; } // 整个场子平移，避开街上的东西
  game.cam = views[q.get('cam') ?? 'mid'];
  if (ctx.player) ctx.player.enabled = false;
  const pos: V3 = [X, +(q.get('y') ?? 0), Zz];
  const fire = (kd: FxKind = kind, at: V3 = pos, rad = kd === kind ? r : RAD[kd] ?? 2) => {
    if (kd === 'groundCrack') return ctx.fx.spawn(kd, { pos: [at[0] - 8, 0, at[2] + 2], to: [at[0] + 10, 0, at[2] - 1], radius: rad, intensity: k });
    if (kd === 'lightningBolt') return ctx.fx.spawn(kd, { pos: [at[0] + 9, 75, at[2] - 14], to: at, radius: rad, intensity: k });
    if (kd === 'glassBurst') return ctx.fx.spawn(kd, { pos: [at[0], 3.4, at[2]], dir: [0, .1, 1], radius: rad, intensity: k });
    if (kd === 'lens' || kd === 'paper') return ctx.fx.spawn(kd, { pos: [at[0], 3, at[2]], radius: rad, intensity: k, duration: dur });
    if (kd === 'sparks') return ctx.fx.spawn(kd, { pos: [at[0], 2.2, at[2]], dir: [.4, .5, .6], radius: rad, intensity: k });
    if (kd === 'meteorTrail') { const h = ctx.fx.spawn(kd, { pos: [X + 38, 62, Zz - 40], radius: rad, intensity: k, duration: 2.4 }), t0 = ctx.time.now; movers.push(() => { const u = Math.min((ctx.time.now - t0) / 2.4, 1); if (u >= 0) h.set({ pos: [X + 38 * (1 - u), 62 * (1 - u * u * .3 - u * .7), Zz - 40 * (1 - u)] }); }); return h; }
    if (kd === 'tornado' || kd === 'fireTornado') { const h = ctx.fx.spawn(kd, { pos: at, radius: rad, intensity: k, duration: dur ?? 12 }), t0 = ctx.time.now; if (q.has('move')) movers.push(() => { const u = ctx.time.now - t0; h.set({ pos: [at[0] + Math.sin(u * .5) * 5, 0, at[2] + (1 - Math.cos(u * .4)) * 4] }); }); return h; }
    return ctx.fx.spawn(kd, { pos: at, radius: rad, intensity: k, duration: dur });
  };
  const movers: (() => void)[] = [], bus = ctx.bus;
  // 最乱的场面：连环爆炸、塌楼、龙卷、几处火、成片碎裂一起来
  const chaos = () => { const R = ctx.rand; let n = 0, next = ctx.time.now; ctx.fx.spawn('fireTornado', { pos: [-6, 0, -4], radius: 2.6, duration: 60 }); bus.emit('collapse', { pos: [9, 6, -10], size: [16, 20, 12], mass: 3000, building: 'x' });
    for (let i = 0; i < 4; i++) bus.emit('ignite', { pos: [-12 + i * 7, 0, -6 + (i % 2) * 5], radius: 1.2, duration: 60 });
    movers.push(() => { const t = ctx.time.now; if (t < next) return; next = t + .12; n++; const p: V3 = [(R() - .5) * 30, R() * 10, (R() - .5) * 26]; if (n % 9 === 0) bus.emit('explosion', { pos: [p[0], R() < .5 ? .6 : p[1], p[2]], radius: 8, strength: 1 }); if (n % 24 === 0) bus.emit('collapse', { pos: [p[0], 5, p[2]], size: [14, 18, 12], mass: 2500, building: 'y' + n }); if (n % 14 === 0) bus.emit('lightning', { from: [p[0] + 8, 70, p[2]], to: [p[0], 0, p[2]], strength: 1 });
      for (let i = 0; i < 6; i++) { const o: V3 = [p[0] + R() * 6, R() * 8, p[2] + R() * 6]; bus.emit('fracture', { pos: o, size: 1 + R() * 2, mat: 'concrete', vel: [R() - .5, 1, R() - .5], count: 5 }); bus.emit('impact', { pos: [o[0], 0, o[2]], normal: [0, 1, 0], energy: 10 ** (3 + R() * 3), mat: R() < .7 ? 'concrete' : 'steel' }); } bus.emit('glass', { pos: p, normal: [0, 0, 1], area: 6, vel: [0, 0, 1] }); }); };
  S.onBeforeRender = () => {}; const sys = ctx.fx, up = sys.update!.bind(sys); sys.update = (c, dt) => { if (!c.time.rewinding) for (const m of movers) m(); up(c, dt); };
  // 带 ?fx=名字 就自动放，每 every 秒一次（默认 7，0 = 只放一次）；fx=chaos 是压力场面
  if (q.has('fx')) { const ev = +(q.get('every') ?? 7); let next = ctx.time.now + .5; if (q.get('fx') === 'chaos') chaos(); else movers.unshift(() => { if (ctx.time.now < next) return; next = ev > 0 ? ctx.time.now + ev : Infinity; fire(); }); }
  (window as unknown as { __fx: unknown }).__fx = { fire, chaos, views, at: (dx: number, y: number, dz: number): V3 => [X + dx, y, Zz + dz], emit: (a: never, b: never) => bus.emit(a, b), clear: () => { movers.length = 0; bus.emit('reset', {}); }, cam: (n: string) => { game.cam = views[n]; } };
}
