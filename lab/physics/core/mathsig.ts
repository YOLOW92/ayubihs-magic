/** 各个 Math 函数在同一串输入上的指纹。不同版本的脚本引擎对不上的，就是整局结果跨环境对不上的来源 */
export function mathSig(): Record<string, string> {
  const F: Record<string, (x: number, y: number) => number> = { sqrt: x => Math.sqrt(x), sin: x => Math.sin(x), cos: x => Math.cos(x), acos: x => Math.acos(x / 50 % 1), atan2: (x, y) => Math.atan2(x, y), exp: x => Math.exp(-x), cbrt: x => Math.cbrt(x), pow: (x, y) => Math.pow(x, y / 40), pow2: x => x ** 1.5, hypot: (x, y) => Math.hypot(x, y) }, out: Record<string, string> = {}, D = new Float64Array(1), I = new Int32Array(D.buffer);
  for (const [k, f] of Object.entries(F)) { let h = 2166136261, a = 12345; const r = () => (a = Math.imul(a, 1103515245) + 12345 & 0x7fffffff) / 0x7fffffff * 50; for (let i = 0; i < 200000; i++) { D[0] = f(r(), r()); h = Math.imul(h ^ I[0], 16777619); h = Math.imul(h ^ I[1], 16777619); } out[k] = (h >>> 0).toString(16); } return out;
}
