// 特效总管：登记、按年龄求值、合并事件、控制填充量。所有画面都是 (种类, 出生时刻, 参数, 种子, now) 的函数，倒流不用特殊处理。
import * as THREE from 'three';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import type { Ctx, Fx, FxHandle, FxKind, FxParams, MatKind, V3 } from '../core/contracts';
import { Sprites } from './sprites';
import { Bits } from './bits';
import { Bolts, Cracks, Crystals } from './ribbon';
import { U } from '../render/shared';
import { Rock } from './rock';
import { DEFS, DUST, used, type Env, type Inst, type LayerMeta } from './kinds';

const KEEP = 62; // 死掉的特效再留这么久，供倒流
const DUSTY: Partial<Record<MatKind, V3>> = { concrete: DUST, tile: [.36, .34, .31], brick: [.30, .19, .14], asphalt: [.17, .165, .16], soil: [.18, .14, .10], wood: [.30, .24, .18] };

export function create(ctx: Ctx): Fx & { dbg(): unknown } {
  const sp = new Sprites(), low = ctx.quality.level === 'low', bits = new Bits(low ? 1100 : 2200, low ? 1100 : 2200), bolts = new Bolts(), cracks = new Cracks(), ice = new Crystals(), rock = new Rock(), list: Inst[] = [];
  const E: Env = { ctx, sp, bits, bolts, cracks, ice, rock, layers: [], id: {}, wind: [.9, 0, .35], now: 0, hot: 0, torAlive: false, spawn: (k, p, d = 0) => make(k, p, d) };
  const cost = { sprites: 0, insts: 0, coverage: 0, ms: 0, sort: 0 }; let ready = false, budget = 26, warm = 4;

  function make(kind: FxKind, p: FxParams, delay = 0): Inst {
    const now = ctx.time.now, D = ctx.destruction, r = Math.max(p.radius, .05);
    const i: Inst = { kind, born: now + delay, created: now, seed: p.seed ?? ctx.rand(), pos: [...p.pos], dir: p.dir ? norm(p.dir) : null, to: p.to ? [...p.to] : null, r, k: p.intensity ?? 1, dur: p.duration ?? DUR[kind] ?? 6, col: p.color ? [...p.color] : null, vel: p.vel ? [...p.vel] : [0, 0, 0], stop: Infinity, fade: 1, gy: D.groundHeight(p.pos[0], p.pos[2]) || 0, track: [], slot: 0, light: null, life: 0, alive: true, prio: DEFS[kind].prio };
    if (i.pos[1] < i.gy) i.gy = i.pos[1]; if (kind === 'meteorTrail' || kind === 'tornado' || kind === 'fireTornado' || kind === 'lens') i.track.push(now, ...i.pos);
    i.seed = i.seed > 1 ? (i.seed * .6180339887) % 1 : i.seed; DEFS[kind].burst?.(E, i); i.life = DEFS[kind].life(i); list.push(i); return i;
  }
  function handle(i: Inst): FxHandle {
    return {
      set(q) {
        const now = ctx.time.now; if (ctx.time.rewinding || !i.alive) return; // 倒流时位置从轨迹里读，不接受改动
        if (q.pos) { const t = i.track, n = t.length; if (!n) t.push(i.born, ...i.pos); if (now > (t[t.length - 4] ?? -1e9) + 1 / 45 || n < 8) t.push(now, q.pos[0], q.pos[1], q.pos[2]); else { t[t.length - 3] = q.pos[0]; t[t.length - 2] = q.pos[1]; t[t.length - 1] = q.pos[2]; } if (t.length > 4 * 4000) t.splice(4, 4 * 500); }
        if (q.radius !== undefined) i.r = q.radius; if (q.intensity !== undefined) i.k = q.intensity; if (q.duration !== undefined) { i.dur = q.duration; i.life = DEFS[i.kind].life(i); } if (q.dir) i.dir = norm(q.dir); if (q.color) i.col = [...q.color];
      },
      stop(fade = .6) { if (i.stop < Infinity) return; i.stop = ctx.time.now; i.fade = Math.max(fade, .01); if (i.light && i.kind !== 'fireball') i.light.stop(); },
      get alive() { const n = ctx.time.now; return i.alive && n >= i.born && n < i.born + i.life && n < i.stop + i.fade; },
    };
  }
  /** 同类、同时、同地的合成一个：法术直接 spawn 又发 explosion 事件时不会炸两次 */
  function near(kind: FxKind, pos: V3, dist: number, within: number) { const now = ctx.time.now; for (let n = list.length - 1; n >= 0; n--) { const i = list[n]; if (now - i.created > within) { if (now - i.created > 2) break; continue; } if (i.kind === kind && (i.pos[0] - pos[0]) ** 2 + (i.pos[1] - pos[1]) ** 2 + (i.pos[2] - pos[2]) ** 2 < dist * dist) return i; } return null; }

  // ---- 事件：一帧里可能来几百条，先归并到格子里，再挑能量最大的几个 ----
  type Cell = { x: number; y: number; z: number; w: number; r: number; vx: number; vy: number; vz: number; mat: MatKind; hard: number; nx: number; ny: number; nz: number }; const cells = new Map<number, Cell>(), pool: Cell[] = [];
  function gather(pos: V3, w: number, r: number, vel: V3, mat: MatKind, hard: number, n: V3 | null) {
    const s = 2.6, key = (Math.floor(pos[0] / s) + 512) * 1048576 + (Math.floor(pos[1] / s) + 64) * 1024 + Math.floor(pos[2] / s) + 512; let c = cells.get(key);
    if (!c) { c = pool.pop() ?? {} as Cell; c.x = c.y = c.z = c.w = c.r = c.vx = c.vy = c.vz = c.hard = c.nx = c.ny = c.nz = 0; c.mat = mat; cells.set(key, c); }
    c.x += pos[0] * w; c.y += pos[1] * w; c.z += pos[2] * w; c.vx += vel[0] * w; c.vy += vel[1] * w; c.vz += vel[2] * w; c.w += w; c.r = Math.max(c.r, r); c.hard += hard; if (n) { c.nx += n[0] * w; c.ny += n[1] * w; c.nz += n[2] * w; }
  }
  const Z: V3 = [0, 0, 0]; let puffsAt = -1, puffs = 0, bitsUsed = 0;
  function flush() {
    if (!cells.size) return; const now = ctx.time.now; if (now - puffsAt > .25 || now < puffsAt) { puffsAt = now; puffs = 0; bitsUsed = 0; }
    while (cells.size && puffs < 9 && bitsUsed < 420) {
      let best: Cell | null = null, bk = 0; for (const [k, c] of cells) if (!best || c.w > best.w) { best = c; bk = k; } const c = best!; cells.delete(bk);
      const p: V3 = [c.x / c.w, c.y / c.w, c.z / c.w], r = Math.min(c.r * (1 + .15 * Math.log2(1 + c.w)), 6), dir: V3 | undefined = c.nx || c.ny || c.nz ? [c.nx, c.ny + .2 * c.w, c.nz] : undefined, vel: V3 = [c.vx / c.w * .35, Math.max(c.vy / c.w, 0) * .3, c.vz / c.w * .35], col = DUSTY[c.mat];
      pool.push(c); if (c.mat === 'glass') { make('glassBurst', { pos: p, dir, radius: Math.min(r, 2.5), intensity: Math.min(2.5, .25 + c.w * .35), vel }); bitsUsed += 60; continue; }
      if (r > .35 && col && !near('dustPuff', p, r * .7, .35)) { make('dustPuff', { pos: p, dir, radius: r, intensity: Math.min(1, .45 + c.w * .12), vel, color: col }); puffs++; }
      if (c.hard > .3) { make('debrisSpray', { pos: p, dir, radius: Math.min(r * .7, 1.6), intensity: Math.min(1.5, .12 + c.hard * .16), vel, color: col }); bitsUsed += 40; }
      if (c.mat === 'steel' || c.mat === 'car') { make('sparks', { pos: p, dir, radius: .5, intensity: Math.min(1.4, .2 + c.w * .2) }); bitsUsed += 30; }
    }
    if (cells.size) { for (const c of cells.values()) pool.push(c); cells.clear(); }
  }
  const wetSplash = (p: V3, r: number, k: number) => { const g = ctx.destruction.groundHeight(p[0], p[2]) || 0; if (p[1] - g < r * .6 + .3 && !near('waterSplash', p, r * .8, .3)) make('waterSplash', { pos: [p[0], g, p[2]], radius: r, intensity: k }); };
  function listen() {
    const b = ctx.bus; const on = <K extends Parameters<typeof b.on>[0]>(k: K, f: (e: never) => void) => b.on(k, ((e: never) => { if (ready && !ctx.time.rewinding) f(e); }) as never);
    on('explosion', (e: { pos: V3; radius: number; strength: number }) => {
      const r = Math.min(Math.max(1.2, 4.2 * Math.cbrt(e.strength)), Math.max(e.radius, 1.2)), k = Math.min(1.3, .55 + .45 * e.strength); if (near('fireball', e.pos, r, .15)) return;
      make('fireball', { pos: e.pos, radius: r, intensity: k }); make('shockwave', { pos: e.pos, radius: Math.max(e.radius * 1.4, r * 2.4), intensity: Math.min(1, .6 * e.strength) }, .02);
      const g = ctx.destruction.groundHeight(e.pos[0], e.pos[2]) || 0; if (e.pos[1] - g < r * 1.2) for (let n = 0; n < 3; n++) { const a = ctx.rand() * 6.283, d = r * (.4 + .7 * ctx.rand()); make('steam', { pos: [e.pos[0] + Math.cos(a) * d, g, e.pos[2] + Math.sin(a) * d], radius: r * .3, duration: 6 + 5 * ctx.rand(), intensity: .55 }, 2.2 + n * .8); }
    });
    on('impact', (e: { pos: V3; normal: V3; energy: number; mat: MatKind }) => { const q = Math.log10(Math.max(e.energy, 1)); if (q < 2.4) return; const w = (q - 2) ** 2 * .35; gather(e.pos, w, .18 * (q - 1.4) ** 1.5, Z, e.mat, q > 3.6 ? q - 3.4 : 0, e.normal); if (q > 3.8 && e.normal[1] > .6) wetSplash(e.pos, Math.min(.5 * (q - 3), 2), .8); });
    on('fracture', (e: { pos: V3; size: number; mat: MatKind; vel: V3; count: number }) => gather(e.pos, .6 + e.size, .5 + e.size * .55, e.vel, e.mat, .8 + e.size * .3, null));
    on('glass', (e: { pos: V3; normal: V3; area: number; vel: V3 }) => gather(e.pos, .4 + Math.min(e.area, 8) * .5, Math.sqrt(Math.max(e.area, .2)) * .5, e.vel, 'glass', 0, e.normal));
    on('dust', (e: { pos: V3; radius: number; density: number; vel: V3 }) => gather(e.pos, .5 + e.density * e.radius, e.radius, e.vel, 'concrete', 0, null));
    on('spark', (e: { pos: V3; dir: V3; count: number }) => { if (!near('sparks', e.pos, .6, .08)) make('sparks', { pos: e.pos, dir: e.dir, radius: .6, intensity: e.count / 45 }); });
    on('ignite', (e: { pos: V3; radius: number; duration: number }) => { if (near('fire', e.pos, e.radius, 2)) return; make('fire', { pos: e.pos, radius: e.radius, duration: e.duration }); make('smokeColumn', { pos: [e.pos[0], e.pos[1] + e.radius * .7, e.pos[2]], radius: Math.max(.35, e.radius * .55), duration: e.duration + 3, intensity: .8 }, .4); });
    on('freeze', (e: { pos: V3; radius: number }) => { if (near('frostSpread', e.pos, e.radius * .6, .4)) return; make('frostSpread', { pos: e.pos, radius: e.radius, duration: 8 }); });
    on('lightning', (e: { from: V3; to: V3; strength: number }) => { if (near('lightningBolt', e.to, 1.5, .06)) return; make('lightningBolt', { pos: e.from, to: e.to, radius: 1, intensity: e.strength }); wetSplash(e.to, 1.6, 1.2); make('steam', { pos: e.to, radius: .9, duration: 5, intensity: .7 }, .25); ctx.render.decal({ pos: e.to, normal: [0, 1, 0], radius: 1.1, kind: 'scorch', birth: ctx.time.now, grow: .05 }); });
    on('quake', (e: { pos: V3; dir: V3; length: number; strength: number }) => { if (near('groundCrack', e.pos, 2, .3)) return; const d = norm(e.dir); make('groundCrack', { pos: e.pos, to: [e.pos[0] + d[0] * e.length, e.pos[1], e.pos[2] + d[2] * e.length], radius: 2.2, intensity: e.strength }); });
    on('collapse', (e: { pos: V3; size: V3; mass: number }) => {
      const r = Math.min(26, Math.max(5, Math.max(e.size[0], e.size[2]) * .75)), g = ctx.destruction.groundHeight(e.pos[0], e.pos[2]) || 0; if (near('dustSurge', [e.pos[0], g, e.pos[2]], r, 1.2)) return;
      make('dustSurge', { pos: [e.pos[0], g, e.pos[2]], radius: r }, .55); for (let n = 0; n < 5; n++) make('dustPuff', { pos: [e.pos[0] + (ctx.rand() - .5) * e.size[0], Math.max(g, e.pos[1] + (ctx.rand() - .6) * e.size[1] * .5), e.pos[2] + (ctx.rand() - .5) * e.size[2]], radius: 2.5 + 2 * ctx.rand(), intensity: .85, vel: [0, -2, 0] }, n * .16);
    });
    b.on('rewind', e => { if (!e.active) cut(ctx.time.now); }); b.on('reset', () => { cut(-1e8); });
  }
  /** 倒流松手：之后的历史作废 */
  function cut(now: number) { for (let n = list.length - 1; n >= 0; n--) { const i = list[n]; if (i.created > now + 1e-6) drop(n); else { if (i.stop > now) i.stop = Infinity; const t = i.track; while (t.length > 4 && t[t.length - 4] > now) t.length -= 4; } } bits.purge(now); bolts.ring.purge(now); cracks.seg.purge(now); cracks.slab.purge(now); ice.ring.purge(now); cells.clear(); puffsAt = -1; }
  function drop(n: number) { const i = list[n]; i.alive = false; i.light?.stop(); if (i.slot) { used.delete(i.slot); bits.purge(1e9, i.slot); } list.splice(n, 1); }

  async function load() {
    const base = 'assets/fx/', meta = await (await fetch(base + 'atlas.json')).json() as { layers: LayerMeta[] }, ktx = new KTX2Loader().detectSupport(ctx.render.renderer);
    const [A, B, img] = await Promise.all([ktx.loadAsync(base + 'a.ktx2'), ktx.loadAsync(base + 'b.ktx2'), fetch(base + 'mv.png').then(r => r.blob()).then(b => createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }))]); ktx.dispose();
    for (const t of [A, B]) { t.colorSpace = THREE.NoColorSpace; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = 1; t.needsUpdate = true; }
    const c = new OffscreenCanvas(img.width, img.height), g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(img, 0, 0); const px = g.getImageData(0, 0, img.width, img.height).data, n = meta.layers.length, w = img.width, h = img.height / n, rg = new Uint8Array(w * h * n * 2); for (let i = 0; i < w * h * n; i++) { rg[i * 2] = px[i * 4]; rg[i * 2 + 1] = px[i * 4 + 1]; }
    const M = new THREE.DataArrayTexture(rg, w, h, n); M.format = THREE.RGFormat; M.type = THREE.UnsignedByteType; M.minFilter = M.magFilter = THREE.LinearFilter; M.unpackAlignment = 1; M.needsUpdate = true;
    sp.u.tA.value = A; sp.u.tB.value = B; sp.u.tM.value = M; E.layers = meta.layers; meta.layers.forEach((l, i) => { E.id[l.name] = i; sp.u.uMv.value[i].set(l.mv[0], l.mv[1]); }); for (const t of [A, B, M]) ctx.render.renderer.initTexture(t);
  }
  /** 夕阳和雾跟着渲染模块走；天光、灯光由着色器直接读它的 uniform */
  let sunL: THREE.DirectionalLight | null = null; const tune = (ctx.render as unknown as { tune?: Record<string, number> }).tune;
  function environment() {
    const u = sp.u; if (!sunL) { ctx.render.scene.traverse(o => { if ((o as THREE.DirectionalLight).isDirectionalLight && !sunL) sunL = o as THREE.DirectionalLight; }); if (!sunL) return; }
    if (U.uFlash.value.w < .05) { u.uSunDir.value.copy(sunL.position).sub(sunL.target.position).normalize(); const k = sunL.intensity * .42; u.uSun.value.set(sunL.color.r * k, sunL.color.g * k, sunL.color.b * k); } if (tune) u.uFogP.value.set(tune.fog, tune.fogFall, tune.fogSky);
  }
  return {
    name: 'fx',
    async init() {
      const R = ctx.render; R.fxScene.add(sp.mesh); // 排序和剔除放到真正画之前做：那时机位才是最终的
      R.fxScene.onBeforeRender = (_r, _s, c) => { const a = performance.now(), main = c === R.camera; sp.end(c, main ? budget : budget * .35); cost.sort = cost.sort * .9 + (performance.now() - a) * .1; if (main) { cost.sprites = sp.drawn; cost.coverage = sp.coverage; } }; R.scene.add(rock.mesh, bits.solid, bits.glass, bits.streak, bolts.mesh, cracks.mesh, cracks.blocks, ice.mesh);
      // 几何原点都在世界原点，别让俯视高度图、环境图、水面反射把没展开的几何画进去：单独一层，只给主相机看
      R.camera.layers.enable(2); for (const m of [bits.solid, bits.glass, bits.streak, bolts.mesh, cracks.mesh, cracks.blocks, ice.mesh]) { m.layers.set(2); m.userData.reflect = false; }
      sp.mesh.onBeforeRender = r => { const t = r.getRenderTarget(), w = t ? t.width : r.domElement.width, h = t ? t.height : r.domElement.height, v = sp.u.uRes.value; if (v.x !== w || v.y !== h) { v.set(w, h); (sp.mesh.material as THREE.RawShaderMaterial).uniformsNeedUpdate = true; } };
      // 翘起的路面板要接着斑马线：路面材质编译时顺手记下它的标线贴图（只读，不改它的着色器）
      R.scene.traverse(o => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (!m || m.name !== 'ground') return; const f = m.onBeforeCompile; m.onBeforeCompile = (s, r) => { f.call(m, s, r); const t = s.uniforms.uMark?.value as THREE.Texture | undefined; if (t) { cracks.u.uMark.value = t; cracks.u.uMarkOn.value = 1; } }; });
      try { await load(); ready = true; } catch (e) { console.error('特效图集没加载成：' + e); ready = true; } listen();
      // 预热：全部设成可见编译一次，避免第一次爆炸时卡
      const all = [sp.mesh, bits.glass, bits.streak, bolts.mesh, bits.solid, cracks.mesh, cracks.blocks, ice.mesh], v = all.map(m => m.visible); all.forEach(m => m.visible = true); await Promise.all([R.renderer.compileAsync(R.fxScene, R.camera), R.renderer.compileAsync(R.scene, R.camera)]).catch(() => 0); all.forEach((m, i) => m.visible = v[i]);
    },
    spawn(kind, p) { if (!DEFS[kind]) return { set() {}, stop() {}, alive: false }; const dup = p.seed === undefined && (kind === 'fireball' || kind === 'lightningBolt' || kind === 'dustSurge') ? near(kind, kind === 'lightningBolt' && p.to ? p.to : p.pos, Math.max(p.radius * .4, .5), .06) : null; return handle(dup ?? make(kind, p)); },
    update() { const now = ctx.time.now; E.now = now; if (!ctx.time.rewinding) flush(); },
    // 按年龄求值；此时法术、破坏都更新完了
    late() {
      const a = performance.now(), now = ctx.time.now, cam = ctx.render.camera; E.now = now; E.torAlive = false; rock.mesh.visible = false; sp.begin(); for (const v of bits.u.uTor.value) v.w = 0;
      for (let n = list.length - 1; n >= 0; n--) { const i = list[n]; if (now > Math.min(i.born + i.life, i.stop + i.fade) + KEEP) { drop(n); continue; } const t = now - i.born; if (t < 0 || t > i.life || now > i.stop + i.fade) continue; const vis = now > i.stop ? 1 - (now - i.stop) / i.fade : 1, d = DEFS[i.kind]; d.sprites?.(E, i, t, vis); d.tick?.(E, i, t, vis); }
      environment(); budget = ctx.quality.level === 'high' ? 26 : ctx.quality.level === 'medium' ? 16 : 10; sp.mesh.visible = sp.n > 0;
      bits.update(now, E.torAlive); bolts.u.uNow.value = cracks.u.uNow.value = ice.u.uNow.value = now; bolts.mesh.visible = bolts.ring.live(now); cracks.mesh.visible = cracks.seg.live(now); cracks.blocks.visible = cracks.slab.live(now); ice.mesh.visible = ice.ring.live(now);
      const D = ctx.render.depth.texture; sp.u.tDepth.value = D; sp.u.uHasDepth.value = D ? 1 : 0; bits.u.uPx.value = bolts.u.uPx.value = 2 * Math.tan(cam.fov * Math.PI / 360) / Math.max(ctx.render.renderer.domElement.height * ctx.quality.scale, 270);
      if (warm > 0) { warm--; for (const m of [sp.mesh, bits.solid, bits.glass, bits.streak, bolts.mesh, cracks.mesh, cracks.blocks, ice.mesh, rock.mesh]) m.visible = true; if (!rock.mesh.position.y) rock.mesh.position.y = -500; } // 开头几帧空画一遍，把真正用到的着色器变体编译好
      cost.ms = cost.ms * .9 + (performance.now() - a) * .1; cost.insts = list.length; if (!sp.n) cost.sprites = cost.coverage = 0;
    },
    dbg: () => ({ n: sp.n, drawn: sp.drawn, layers: E.layers.length, id: E.id, d: Array.from(sp.data.slice(0, 84)).map(x => +x.toFixed(2)), l: list.map(i => ({ k: i.kind, b: i.born, dur: i.dur, r: i.r, st: i.stop, tr: i.track.slice(0, 12), n: i.track.length })) }),
    stats: () => ({ sprites: cost.sprites, insts: cost.insts, coverage: +cost.coverage.toFixed(1), ms: +(cost.ms + cost.sort).toFixed(2) }),
  };
}
const DUR: Partial<Record<FxKind, number>> = { smokeColumn: 12, heatHaze: 3, embers: 2, coldFog: 8, tornado: 10, fireTornado: 10, steam: 6, fire: 12, meteorTrail: 3, frostSpread: 8, lens: 5, scorch: 4, groundCrack: 0 };
function norm(d: V3): V3 { const l = Math.hypot(d[0], d[1], d[2]) || 1; return [d[0] / l, d[1] / l, d[2] / l]; }
