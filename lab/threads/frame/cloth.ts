// 雨衣下摆：Skirt 原封不动，线程里另建一个一样的。上一步的布从表里进、这一步的布从表里出，线程自己不留状态，所以主线程随时能接手，倒流、瞬移、重置都不用通知它。
import { Skirt } from '../../character/skirt';
import { Rig, type ModelJson } from '../../character/rig';
import { smooth } from '../../character/qmath';
import type { F32, F64 } from './place';

export const NB = 24, NW = 6, /** 布自己的十八个标量 */ NS = 18;
/** 输入 I 的格子：气浪从 A.BLAST 起每个 5 个数（位置 3、到达时刻、强度），风从 A.WIND 起每股 5 个数（x、z、起、止、变强的时刻） */
export const A = { DT: 0, POS: 1, WIND3: 4, YAW: 7, VY: 8, KNEEL: 9, LOW: 10, NOW: 11, NBLAST: 12, NWIND: 13, BLAST: 14, WIND: 14 + NB * 5, N: 14 + NB * 5 + NW * 5 } as const;
export interface ClothState { p: F32; v: F32; s: F64 }
export interface ClothTable { I: F64; P: F32; G: F32; a: ClothState; b: ClothState; mats: F32 }
export interface ClothData { model: Pick<ModelJson, 'skirt'>; rig: { nB: number; id: Record<string, number>; bp: F32; br: F32; len: F32 }; T: ClothTable }
export function cloth({ model, rig: r, T }: ClothData) {
  const rig = Object.assign(Object.create(Rig.prototype), { ...r, P: T.P, G: T.G, t: new Float32Array(32) }) as Rig, sk = new Skirt(model as ModelJson, rig, 0), I = T.I, wind = { x: 0, y: 0, z: 0 };
  const gust = (x: number, y: number, z: number, o: F32) => {
    const now = I[A.NOW]; o[0] = o[1] = o[2] = 0;
    for (let k = 0, i = A.BLAST as number, n = I[A.NBLAST]; k < n; k++, i += 5) { const a = now - I[i + 3]; const dx = x - I[i], dy = y - I[i + 1], dz = z - I[i + 2], d = Math.sqrt(dx * dx + dy * dy + dz * dz) + .5, m = I[i + 4] * 46 / (1 + (d / 9) ** 2) * (Math.exp(-a * 5.5) - .30 * Math.exp(-((a - .52) ** 2) * 22)) / d; o[0] += dx * m; o[1] += (dy * .6 + d * .25) * m; o[2] += dz * m; }
    for (let k = 0, i = A.WIND as number, n = I[A.NWIND]; k < n; k++, i += 5) { const s = (now >= I[i + 4] ? 1 : .4) * smooth(-.05, .5, now - I[i + 2]) * (now > I[i + 3] ? 1 - (now - I[i + 3]) / .8 : 1), dx = x - I[i], dz = z - I[i + 1], d = Math.hypot(dx, dz) + .5, m = s * 11 * smooth(35, 6.6, d) / d; o[0] += (-dz - dx * .35) * m; o[1] += 2.2 * m * d / 11; o[2] += (dx - dz * .35) * m; }
  };
  return () => {
    sk.load(T.a); sk.low = I[A.LOW] > 0; wind.x = I[A.WIND3]; wind.y = I[A.WIND3 + 1]; wind.z = I[A.WIND3 + 2]; const x = I[A.POS], y = I[A.POS + 1], z = I[A.POS + 2];
    sk.step(I[A.DT], x, y, z, wind, I[A.YAW], gust, I[A.VY], I[A.KNEEL]); sk.write(T.mats, x, y, z); sk.save(T.b);
  };
}
