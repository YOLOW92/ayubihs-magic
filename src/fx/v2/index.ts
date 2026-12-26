// 新特效的外壳：fx2=1 时包在旧特效外面。parts/ 里有谁就用谁，没接手的种类照旧走旧特效。
import * as THREE from 'three';
import type { Ctx, Fx, FxKind, FxParams, V3 } from '../../core/contracts';
import { U } from '../../render/shared';
import type { Part, Shared } from './types';

/** 旧特效要露出来的一个口子：生新特效之前先问一声，返回 true 就当没这回事 */
export type Claim = (kind: FxKind, p: FxParams, delay: number) => boolean;
/** 旧特效交给外壳的三样（hook.py 接上） */
export interface Hooks { claim(f: Claim): void; /** 法术直接 spawn、被新特效接走的，也要给旧特效的 near() 留个记号，不然紧跟着的 explosion 事件会再出一整套 */ mark(kind: FxKind, p: FxParams): void; /** 龙卷扫过 (x,z) 多久，born 以后的灰剩几成 */ swept(x: number, z: number, born: number): number }
const files = import.meta.glob<{ create(): Part }>('./parts/*.ts');

/** 可平铺的三维噪声（assets-src/fx/v2/noise3.mjs 算好的，现场算要一秒） */
async function noise3(): Promise<THREE.Data3DTexture> {
  const t = new THREE.Data3DTexture(new Uint8Array(await (await fetch('assets/fx/v2/noise3.bin')).arrayBuffer()), 64, 64, 64); t.format = THREE.RedFormat; t.type = THREE.UnsignedByteType; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true; return t;
}

export function wrap(ctx: Ctx, old: Fx, hooks: Hooks): Fx {
  const parts: Part[] = [], own = new Map<FxKind, Part>(), seen: { k: string; x: number; y: number; z: number; t: number }[] = [], want = new Map<string, number>(), odd = new Set<string>(), made: Promise<unknown>[] = []; let S: Shared, total = 0;
  /** 满屏层数的上限，和 src/fx/index.ts 的 28 是同一把尺子；步进一次按步数折算 */
  const cap = () => (ctx.quality.ultra ? 64 : ctx.quality.level === 'high' ? 28 : ctx.quality.level === 'medium' ? 17 : 10) * (1 - .2 * (ctx.quality.lite ?? 0));
  const cut = (now: number) => { for (const p of parts) p.cut(now); for (let i = seen.length - 1; i >= 0; i--) if (seen[i].t > now) seen.splice(i, 1); };
  const self: Fx = {
    name: 'fx',
    async init() {
      hooks.claim((k, p, d) => { const o = own.get(k); return !!o && !!o.spawn(k, p, d); }); await old.init?.(ctx);
      S = { ctx, layer: ctx.render.fxScene, noise3: await noise3(), dust: null, cards: null, volumes: null, swept: hooks.swept,
        u: { tDepth: { value: null }, uHasDepth: { value: 0 }, uNow: U.uNow, tSky: U.tSky, uSkyR: U.uSkyR, uFlash: U.uFlash, tSkyVis: U.tSkyVis, uSkyVisOn: U.uSkyVisOn, tLights: U.tLights, tGrid: U.tGrid, tNoise: U.tNoise },
        fill(n, w) { if (!isFinite(w)) { if (!odd.has(n)) odd.add(n), console.warn('@特效 面积算坏了：' + n, w); w = want.get(n) ?? 0; } /* 一路算出坏数，别把几路的预算全带坏 */ want.set(n, w); return Math.min(1, cap() / Math.max(total, 1e-3)); },
        // 画布要指定成线性的缓冲：空着交，整个场景会按直接上屏的那一版再白编一遍（Windows 上十几秒）
        compile(...scenes) { const R = ctx.render.renderer, at = R.getRenderTarget(), rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType }); R.setRenderTarget(rt); for (const s of scenes) made.push(R.compileAsync(s, ctx.render.camera).catch(() => 0)); R.setRenderTarget(at); rt.dispose(); },
        once(k, p: V3, dist, within) { const t = ctx.time.now; for (const s of seen) if (s.k === k && t - s.t <= within && (s.x - p[0]) ** 2 + (s.y - p[1]) ** 2 + (s.z - p[2]) ** 2 < dist * dist) return false; if (seen.length > 64) seen.shift(); seen.push({ k, x: p[0], y: p[1], z: p[2], t }); return true; } };
      S.u.tNoise3 = { value: S.noise3 };
      const L = Object.keys(files).sort().map(f => files[f]()); for (const l of L) l.catch(() => 0);
      for (const l of L) { const p = (await l).create(); await p.init(S); parts.push(p); for (const k of p.kinds) own.set(k, p); }
      performance.mark('细 新特效交编译'); await Promise.all(made); performance.mark('细 新特效编完');
      ctx.bus.on('rewind', e => { if (!e.active) cut(ctx.time.now); }); ctx.bus.on('reset', () => cut(-1e8));
    },
    spawn(k, p) { const h = own.get(k)?.spawn(k, p, 0); if (h) { hooks.mark(k, p); return h; } return old.spawn(k, p); },
    update(c, dt) { old.update?.(c, dt); },
    late(c, dt) { old.late?.(c, dt); const D = ctx.render.depth.texture; S.u.tDepth.value = D; S.u.uHasDepth.value = D ? 1 : 0; for (const p of parts) p.late(ctx.time.now); total = 0; for (const w of want.values()) total += w; },
    stats() { const o: Record<string, number | string> = { ...old.stats?.(), fx2: parts.map(p => p.name).join(' ') || '空', fill: +total.toFixed(1) }; for (const p of parts) if (p.stats) for (const [k, v] of Object.entries(p.stats())) o[p.name + '.' + k] = v; return o; },
  };
  // 冻没冻着：法术把函数挂在 ctx.fx 上（field.ts），旧特效从自己身上读，这里转一道手。火柱 inferno 旧特效是从 ctx.fx 读的，不用转
  const cold = old as unknown as { icy?: (p: V3) => boolean }; Object.defineProperty(self, 'icy', { get: () => cold.icy, set: f => { cold.icy = f; } });
  // 倒流自查（fxlab 的 __fx.check）：旧的面片数据后面接上各路自己交的
  const was = old as unknown as { probe?(now: number, back?: boolean): Float32Array; cut?(now: number): void };
  return Object.assign(self, {
    probe(now: number, back = false) { const L = [was.probe?.(now, back) ?? new Float32Array(0), ...parts.map(p => p.probe?.(now) ?? new Float32Array(0))], o = new Float32Array(L.reduce((n, a) => n + a.length, 0)); let k = 0; for (const a of L) { o.set(a, k); k += a.length; } return o; },
    cut(now: number) { was.cut?.(now); cut(now); },
  });
}
