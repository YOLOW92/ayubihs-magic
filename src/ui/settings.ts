// 玩家设置：画质、旋钮、显示帧率。存 localStorage；旋钮读 ctx.tuning，谁登记了都会自动出现在面板里。
import type { Ctx, Quality } from '../core/contracts';
import { ULTRA } from '../render/quality';

export type QualityChoice = 'auto' | 'ultra' | Quality['level'];
interface Saved { q: QualityChoice; fps: boolean; t: Record<string, number> }
const KEY = 'shibuya.settings.1';
/** 能当场切的部分：[渲染比例, 特效比例, 倒影, 遮蔽]，和 render/quality.ts 的第 0、3、5 档一致 */
const LIVE: Record<Quality['level'], [number, number, boolean, boolean]> = { high: [1, 0.5, true, true], medium: [0.75, 0.45, true, true], low: [0.61, 0.38, false, false] };
/** 每次进游戏都从默认开始的旋钮 */
const FORGET = new Set(['时间.流速']);

export const saved: Saved = { q: 'auto', fps: false, t: {} };
try { const o = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Saved>; if (['auto', 'high', 'medium', 'low'].includes(o.q as string)) saved.q = o.q!; saved.fps = !!o.fps; if (o.t && typeof o.t === 'object') saved.t = o.t; } catch { /* 存坏了就当没存过 */ }
let timer = 0;
export function save() { clearTimeout(timer); timer = window.setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* 隐私模式存不了，不影响玩 */ } }, 200); }

const defaults = new Map<string, number>();
/** 扫一遍旋钮：第一次见到的记下默认值，再套上存过的值。可以反复调用 */
export function scan(ctx: Ctx) {
  for (const k in ctx.tuning) {
    if (defaults.has(k)) continue; const o = ctx.tuning[k]; defaults.set(k, o.value);
    const v = saved.t[k]; if (typeof v === 'number' && isFinite(v) && !FORGET.has(k)) o.value = Math.min(o.max, Math.max(o.min, v));
  }
}
export const defaultOf = (k: string) => defaults.get(k) ?? 1;
export function setKnob(ctx: Ctx, k: string, v: number) { const o = ctx.tuning[k]; o.value = v; if (FORGET.has(k)) return; if (Math.abs(v - defaultOf(k)) < (o.max - o.min) * 1e-4) delete saved.t[k]; else saved.t[k] = v; save(); }
export function resetAll(ctx: Ctx) { for (const [k, v] of defaults) if (ctx.tuning[k]) ctx.tuning[k].value = v; saved.t = {}; save(); }

export function setQuality(ctx: Ctx, q: QualityChoice) {
  saved.q = q; save(); const Q = ctx.quality; Q.auto = q === 'auto'; Q.ultra = q === 'ultra'; [Q.scale, Q.fxScale, Q.reflections, Q.ao] = LIVE[q === 'auto' || q === 'ultra' ? 'high' : q]; if (Q.ultra) [Q.scale, Q.fxScale] = ULTRA; Q.lite = 0;
}

const GROUPS: [RegExp, string][] = [[/^时间\./, '时间'], [/^画面\./, '画面'], [/^镜头\./, '镜头'], [/^(vol_|声音\.)/, '声音']];
export const groupOf = (k: string) => GROUPS.find(g => g[0].test(k))?.[1] ?? '法术';
export const ORDER = ['时间', '镜头', '声音', '法术', '画面'];
