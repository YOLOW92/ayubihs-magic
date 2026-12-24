// 不用显卡看塌落形状：把每块当盒子，软件光栅化成一张连拍图（PPM）。shot <打法> <张数> <间隔秒> <机位 front|side|iso|top>
declare const process: { argv: string[]; env: Record<string, string | undefined> };
import { writeFileSync } from 'node:fs';
import { HIDDEN, REST } from '../defs';
import { qrot } from '../sim/math';
import { GONE, INTACT, type State } from '../sim/state';
import { cut, make, report, run } from './harness';

const [mode = 'half', N = '12', every = '0.5', cam = 'iso'] = process.argv.slice(2), W = 480, H = 360, cols = 4, n = +N;
const sim = await make(), s0 = sim.s, B = s0.blds[0], hx = B.def.size[0] / 2, hz = B.def.size[2] / 2, hy = B.def.size[1];
const picks: Record<string, (x: number, z: number, f: number) => boolean> = {
  half: (_x, z, f) => f === 0 && z > 0, all: (_x, _z, f) => f === 0, row: (_x, z, f) => f === 0 && z > hz * 0.55, back: (_x, z, f) => f === 0 && z < 0, left: (x, _z, f) => f === 0 && x < 0, right: (x, _z, f) => f === 0 && x > 0,
  mid: (_x, _z, f) => f === 3, corner: (x, z, f) => f === 0 && z > hz * 0.55 && Math.abs(x) > hx * 0.6,
};
const V: Record<string, [number, number, number]> = { front: [0, 0.12, 1], side: [1, 0.12, 0], iso: [0.75, 0.42, 1], top: [0.001, 1, 0.2] }, d = V[cam] ?? V.iso, l = Math.hypot(...d), F = d.map(v => -v / l), dist = hy * 2.1, tgt = [0, hy * 0.33, 0], eye = tgt.map((v, i) => v - F[i] * dist);
const R = [-F[2], 0, F[0]], rl = Math.hypot(...R); for (let k = 0; k < 3; k++) R[k] /= rl; const U = [R[1] * F[2] - R[2] * F[1], R[2] * F[0] - R[0] * F[2], R[0] * F[1] - R[1] * F[0]], fo = 1.15 * H;
const img = new Uint8Array(W * cols * H * Math.ceil(n / cols) * 3), Z = new Float32Array(W * H);
const COL: Record<number, number[]> = { 0: [150, 145, 138], 1: [150, 120, 110], 2: [175, 172, 165], 3: [205, 196, 178], 4: [90, 130, 160], 5: [90, 90, 95], 6: [150, 110, 70], 7: [230, 180, 40], 8: [170, 160, 150] };
function tri(ix: number, iy: number, a: number[], b: number[], c: number[], col: number[]) {
  const x0 = Math.max(0, Math.ceil(Math.min(a[0], b[0], c[0]))), x1 = Math.min(W - 1, Math.floor(Math.max(a[0], b[0], c[0]))), y0 = Math.max(0, Math.ceil(Math.min(a[1], b[1], c[1]))), y1 = Math.min(H - 1, Math.floor(Math.max(a[1], b[1], c[1]))), A = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); if (Math.abs(A) < 1e-6) return;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const u = ((b[0] - x) * (c[1] - y) - (b[1] - y) * (c[0] - x)) / A, v = ((c[0] - x) * (a[1] - y) - (c[1] - y) * (a[0] - x)) / A, w = 1 - u - v; if (u < 0 || v < 0 || w < 0) continue; const z = u * a[2] + v * b[2] + w * c[2]; if (z <= Z[y * W + x]) continue; Z[y * W + x] = z; const o = ((iy * H + y) * W * cols + ix * W + x) * 3; img[o] = col[0]; img[o + 1] = col[1]; img[o + 2] = col[2]; }
}
const P = new Float64Array(7), T = new Float64Array(3), proj = (x: number, y: number, z: number) => { const a = x - eye[0], b = y - eye[1], c = z - eye[2], f = a * F[0] + b * F[1] + c * F[2], q = 1 / Math.max(0.5, f); return [W / 2 + (a * R[0] + b * R[1] + c * R[2]) * q * fo, H / 2 - (a * U[0] + b * U[1] + c * U[2]) * q * fo, q]; };
function box(ix: number, iy: number, p: ArrayLike<number>, h: number[], c: number[]) {
  for (let ax = 0; ax < 3; ax++) for (const sg of [-1, 1]) {
    const nn = [0, 0, 0]; nn[ax] = sg; qrot(T, 0, p as never, 3, nn[0], nn[1], nn[2]); const nx = T[0], ny = T[1], nz = T[2], a1 = (ax + 1) % 3, a2 = (ax + 2) % 3, q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => { const L = [0, 0, 0]; L[ax] = sg * h[ax]; L[a1] = u * h[a1]; L[a2] = v * h[a2]; qrot(T, 0, p as never, 3, L[0], L[1], L[2]); return proj(T[0] + p[0], T[1] + p[1], T[2] + p[2]); });
    const li = 0.45 + 0.55 * Math.max(0, nx * 0.35 + ny * 0.8 + nz * 0.5), k = c.map(v => Math.min(255, v * li)); tri(ix, iy, q[0], q[1], q[2], k); tri(ix, iy, q[0], q[2], q[3], k);
  }
}
function frame(i: number) {
  const ix = i % cols, iy = Math.floor(i / cols), s: State = sim.s; Z.fill(0); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const o = ((iy * H + y) * W * cols + ix * W + x) * 3; img[o] = 40; img[o + 1] = 44; img[o + 2] = 52; }
  for (let gx = -30; gx < 30; gx += 4) for (let gz = -30; gz < 30; gz += 4) { const c = ((gx + gz) / 4) & 1 ? [70, 72, 76] : [60, 62, 66], q = [proj(gx, 0, gz), proj(gx + 4, 0, gz), proj(gx + 4, 0, gz + 4), proj(gx, 0, gz + 4)]; tri(ix, iy, q[0], q[1], q[2], c); tri(ix, iy, q[0], q[2], q[3], c); }
  const heap = (s as unknown as { heap?: { fine(x: number, z: number): number } }).heap; if (heap) for (let gx = -22; gx < 22; gx++) for (let gz = -22; gz < 22; gz++) { const h = [heap.fine(gx, gz), heap.fine(gx + 1, gz), heap.fine(gx + 1, gz + 1), heap.fine(gx, gz + 1)]; if (Math.max(...h) < 0.04) continue; const c = ((gx * 7 + gz * 13) & 3) * 6, q = [proj(gx, h[0], gz), proj(gx + 1, h[1], gz), proj(gx + 1, h[2], gz + 1), proj(gx, h[3], gz + 1)], k = [118 + c, 112 + c, 102 + c]; tri(ix, iy, q[0], q[1], q[2], k); tri(ix, iy, q[0], q[2], q[3], k); }
  for (let p = 0; p < s.nParts; p++) { const o = s.owner[p]; if (o === HIDDEN || s.st[p] !== INTACT || (s.kind[p] === 4 && o !== REST && s.st[p] === GONE)) continue; s.partPose(p, P); box(ix, iy, P, [s.half[p * 3], s.half[p * 3 + 1], s.half[p * 3 + 2]], (s.parent[p] >= 0 ? [165, 160, 150] : COL[s.kind[p]] ?? [200, 60, 60]).map(v => v * (0.82 + 0.18 * ((p * 37) % 11) / 10))); }
}
run(sim, 0.2); cut(sim, picks[mode]); let peak = 0, slow = 0;
for (let i = 0; i < n; i++) { if (i) { const r = run(sim, +every, () => { peak = Math.max(peak, sim.s.act.length); }); slow = Math.max(slow, r.avg); } frame(i); }
writeFileSync(`shot-${process.env.A || 'test'}-${mode}-${cam}.ppm`, Buffer.concat([Buffer.from(`P6 ${W * cols} ${H * Math.ceil(n / cols)} 255\n`), Buffer.from(img)])); console.log(JSON.stringify({ ...report(sim), peak, 最慢半秒平均: slow }));
