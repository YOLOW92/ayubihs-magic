import { scene, upload, ext } from './gl.js';
const chew = (A, B, i0, i1) => { for (let i = i0; i < i1; i++) { const j = i * 8, o = i * 16; let x = A[j + 3], y = A[j + 4], z = A[j + 5], w = A[j + 6]; const l = 1 / Math.sqrt(x * x + y * y + z * z + w * w || 1); x *= l; y *= l; z *= l; w *= l; B[o] = 1 - 2 * (y * y + z * z); B[o + 1] = 2 * (x * y + z * w); B[o + 2] = 2 * (x * z - y * w); B[o + 4] = 2 * (x * y - z * w); B[o + 5] = 1 - 2 * (x * x + z * z); B[o + 6] = 2 * (y * z + x * w); B[o + 8] = 2 * (x * z + y * w); B[o + 9] = 2 * (y * z - x * w); B[o + 10] = 1 - 2 * (x * x + y * y); B[o + 12] = A[j]; B[o + 13] = A[j + 1]; B[o + 14] = A[j + 2]; } };
onmessage = async e => {
  const m = e.data;
  if (m.k === 'hi') postMessage({ iso: self.crossOriginIsolated, sab: typeof SharedArrayBuffer !== 'undefined', raf: typeof requestAnimationFrame, waitAsync: typeof Atomics.waitAsync, nested: typeof Worker, simd: WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])) });
  else if (m.k === 'echo') postMessage(0);
  else if (m.k === 'gl') { const gl = new OffscreenCanvas(64, 64).getContext('webgl2'); postMessage(gl ? { ...ext(gl), 上传: upload(gl, typeof SharedArrayBuffer !== 'undefined') } : null); }
  else if (m.k === 'canvas') { const gl = m.c.getContext('webgl2', { antialias: false }), d = scene(gl, m.calls); let n = 0, busy = 0; const t0 = performance.now(), f = () => { const a = performance.now(); d(n++); busy += performance.now() - a; if (n < m.frames) requestAnimationFrame(f); else postMessage({ 每帧脚本毫秒: +(busy / n).toFixed(3), 帧间隔: +((performance.now() - t0) / n).toFixed(2) }); }; requestAnimationFrame(f); }
  else if (m.k === 'pool') { // 睡着等号令；可以先空转一小会儿再睡
    const c = new Int32Array(m.ctl), A = new Float32Array(m.A), B = new Float32Array(m.B); let seq = 0; postMessage(1);
    for (;;) { const t = performance.now() + m.spin; while (Atomics.load(c, 0) === seq && performance.now() < t); while (Atomics.load(c, 0) === seq) Atomics.wait(c, 0, seq); seq = Atomics.load(c, 0); if (c[4]) break; const n = c[2], g = c[3]; for (;;) { const i = Atomics.add(c, 1, g); if (i >= n) break; chew(A, B, i, Math.min(n, i + g)); } Atomics.sub(c, 5, 1); }
    postMessage(2);
  } else if (m.k === 'decode') { const t = performance.now(), b = await createImageBitmap(m.b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); postMessage({ ms: performance.now() - t, b }, [b]); }
};

