// 把真动作全套跑一遍，每 step 帧存一份骨头矩阵，给 export_view.py / export_check.py 用：node export_anim.mjs dump <step>。产物 anim.bin（f4，每帧 162×16）、anim.json（每帧动作名、左右大腿抬起几成）
import { tour } from '../check_gal';
import { dbg } from '../check';
import { GU } from '../../../src/character/look_gal';
import { writeFileSync } from 'node:fs';
if (process.argv[2] === 'dump') {
  const step = +(process.argv[3] ?? 4), out: Float32Array[] = [], names: string[] = [], sit: number[][] = []; let i = 0, last = '', at = 0;
  tour(n => { if (n !== last) { last = n; at = 0; } if (i++ % step === 0) { out.push(new Float32Array(dbg.mats())); sit.push(GU.uSit.value.toArray()); names.push(`${n} ${(at / 60).toFixed(2)}秒`); } at++; });
  const n = out[0].length, b = new Float32Array(n * out.length); out.forEach((m, k) => b.set(m, k * n)); writeFileSync('anim.bin', new Uint8Array(b.buffer)); writeFileSync('anim.json', JSON.stringify({ n, names, sit })); console.log('帧', out.length, '每帧', n); process.exit(0);
}
