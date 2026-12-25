// 本方案的登记表：现状三个照旧，另加 tune（同一个 Rapier，按开关改参数、换我们编的 wasm、换我们改过的同步代码）。
import type { Engine } from '../core/flat';
import { rapier, rapierFlat, reference } from '../engines/rapier';
import * as SH from '#rjs/exports';
import * as RAW from '#rjs/raw';
import { TuneFlat } from './flat';
import { fastModule } from './fast';
import NPM from '@dimforge/rapier3d-simd-compat';
import { knobs, setKnobs } from '#src/destruction/sim/knobs';
const R: any = { ...RAW, ...SH };
let have = '', wasm: any = null; async function ours() { // wasm-bindgen 的胶水一个进程只装一份 wasm
  if (have === knobs.wasm) return; if (have) throw new Error('一个进程只能用一份 wasm'); have = knobs.wasm; let b: Uint8Array;
  if (typeof process !== 'undefined') { const { readFileSync } = await import('node:fs'); b = readFileSync(`${process.env.PHYSLAB ?? '.run/tune'}/pkg/${have}/rapier_wasm3d_bg.wasm`); } else b = new Uint8Array(await (await fetch(`pkg/${have}.wasm`)).arrayBuffer());
  wasm = await R.init(b);
}
const eng = (name: string, note: string, pre: Record<string, string>): Engine => ({ name, note, async make(o) { const M = await mod({ ...pre, ...o.extra }); return () => new TuneFlat(name, o, M); }, async native(o) { return mod({ ...pre, ...o.extra }) as never; } }), on = (s: string) => Object.fromEntries(s.split(' ').map(k => [k, '1']));
const tune = eng('tune', '现有的 Rapier 按开关榨，开关见 tune/src/knobs.ts，默认全关', {});
/** 只改我们自己的代码，npm 包照旧 */ export const tuneNpm = eng('tune-npm', '只改自己代码的那几处，引擎还是 npm 原样包', on('js refix near'));
/** 全套：自己代码 + 我们编的引擎 */ export const tuneAll = eng('tune-all', '全套，换我们编的 wasm', { wasm: 'all', ...on('fast table plane gap sat ccdgrid island near'), ext: '2' });
/** 按开关给出 RAPIER 模块 */ export async function mod(x: Record<string, string>): Promise<any> {
  setKnobs(x); if (!knobs.wasm) { await NPM.init(); return NPM; } await ours(); const S = R.set_tune; if (S) [knobs.table, knobs.gap, knobs.plane, knobs.ext, knobs.ccdgrid, knobs.sat, knobs.island].forEach((v, i) => S(i, v)); return knobs.fast ? fastModule(R, wasm!) : R;
}
export const engines: Engine[] = [rapier, rapierFlat, reference, tune, tuneNpm, tuneAll];
export const engine = (n: string) => { const e = engines.find(q => q.name === n); if (!e) throw new Error(`没有引擎 ${n}`); return e; };
/** 我们埋在引擎里的计数，每步平均 */ let N0: number[] = []; export function stat(start: boolean, steps = 1): string { if (!knobs.wasm || !R.tune_count || !wasm) return ''; const n = Array.from({ length: 16 }, (_, i) => R.tune_count(i) as number); if (start) { N0 = n; return ''; } const d = n.map((v, i) => Math.round(((v - (N0[i] ?? 0)) >>> 0) / steps)); return `查 ${d[0]} 跳 ${d[1]} 沿用 ${d[2]} 细查 ${d[3]} 全算 ${d[4]}（没碰 ${d[5]}） 扫掠 ${d[6]} 免 ${d[7]} 分离 ${d[8]}` + ` | 细查里：沿用 ${d[10]}（没存底 ${d[15]}） 滤掉 ${d[11]}（组 ${d[13]} 同体 ${d[14]}） 算 ${d[12]}`; }
export const counts = () => (knobs.wasm && R.tune_count && wasm ? Array.from({ length: 16 }, (_, i) => R.tune_count(i) as number) : []);
