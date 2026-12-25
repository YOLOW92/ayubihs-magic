// 放端：真画布在这条线程里。每次屏幕要新画面时醒来，跟着写端边写边放，放到“一帧结束”就返回，画面当场交给浏览器。
import { play, type Extra } from './ops.gen';
import { nop } from './nop';
import { C, DATA, MAKE, MASK, OP, SIZE, type Shared } from './ring';
let g: WebGL2RenderingContext, cv: OffscreenCanvas, I: Int32Array, F: Float32Array, U: Uint32Array, S: Int16Array, W: Uint16Array, B: Uint8Array, Z: Int8Array, ctl: Int32Array, rep: Uint8Array, res: Float64Array, tail = 0, bad = false, busy = 0; const H: any[] = [null], objs = new Map<number, unknown>(), dec = new TextDecoder(), enc = new TextEncoder(), open = new Map<number, number>(), epoch = new Map<number, number>(), wait: { q: WebGLQuery | WebGLSync; id: number; e: number; sync: boolean; bad?: boolean }[] = [];
const un = (_k: string, v: any) => v && typeof v === 'object' && '$' in v ? H[v.$] : v, viewOf = (t: number) => t === 0x1406 ? F : t === 0x1405 || t === 0x8368 || t === 0x8c3b || t === 0x8c3e || t === 0x84fa ? U : t === 0x1403 || t === 0x140b || t === 0x8033 || t === 0x8034 || t === 0x8363 ? W : t === 0x1402 ? S : t === 0x1404 ? I : t === 0x1400 ? Z : B;
const DIV = (v: ArrayBufferView) => (v as Uint8Array).BYTES_PER_ELEMENT;
function answer(id: number, v: unknown) { const b = enc.encode(JSON.stringify({ v }, (_k, x) => x && typeof x === 'object' && ArrayBuffer.isView(x) ? [...x as unknown as number[]] : x)); rep.set(b); reply(id, b.length); }
function reply(id: number, n: number) { ctl[C.LEN] = n; Atomics.store(ctl, C.ANS, id); }
const objId = (o: unknown) => ({ $: H.indexOf(o) });
function call(m: string, a: any[]): unknown {
  const G = g as any; if (m === '@loc') { H[a[2]] = g.getUniformLocation(a[0], a[1]); return; }
  if (m === '@ext') { const e = G.getExtension(a[0]); if (!e) return null; const c: Record<string, number> = {}, f: string[] = []; for (const k in e) if (typeof e[k] === 'number') c[k] = e[k]; else if (typeof e[k] === 'function') f.push(k); return { c, f }; }
  if (m === '@call') return G.getExtension(a[0])[a[1]](...a.slice(2)); const r = G[m](...a);
  if (m === 'getAttachedShaders') return r.map(objId); if (m === 'getActiveUniform' || m === 'getActiveAttrib') return r && { name: r.name, size: r.size, type: r.type }; if (m === 'getShaderPrecisionFormat') return { rangeMin: r.rangeMin, rangeMax: r.rangeMax, precision: r.precision }; return r;
}
function data(p: number): number {
  const fn = DATA[I[p + 1]], k = I[p + 2], mode = I[p + 3], b = I[p + 4], a: any[] = []; let o: any = null, at = 0; for (let i = 0; i < k; i++) a.push(I[p + 5 + i]);
  if (mode === 2) { if (!objs.has(b)) return -1; o = objs.get(b); objs.delete(b); } const raw = p + 6 + k, G = g as any, own = mode === 2 && ArrayBuffer.isView(o);
  if (fn === 'bufferData') { if (mode === 1 && b) G.bufferData(a[0], B, a[1], raw * 4, b); else G.bufferData(a[0], mode === 2 ? o : b, a[1]); }
  else if (fn === 'bufferSubData') { if (mode === 1) { if (b) G.bufferSubData(a[0], a[1], B, raw * 4, b); } else G.bufferSubData(a[0], a[1], o); }
  else if (fn[0] === 'c') { if (mode === 1) G[fn](...a, B, raw * 4, b); else G[fn](...a, o); }
  else if (mode === 3) G[fn](...a, b); else if (mode === 0) G[fn](...a, null); else if (mode === 1) { const v = viewOf(a[k - 1]); G[fn](...a, v, raw * 4 / DIV(v)); } else if (own) { const V = viewOf(a[k - 1]) as any; G[fn](...a, new V.constructor(o.buffer, 0, o.byteLength / DIV(V))); } else { G[fn](...a, o); if (o.close) o.close(); }
  return raw + (mode === 1 ? b + 3 >> 2 : 0);
}
const X: Extra & { frame: boolean } = {
  frame: false, began(t, id) { open.set(t, id); }, ended(t) { const id = open.get(t)!, e = (epoch.get(id) ?? 0) + 1; epoch.set(id, e); wait.push({ q: H[id], id, e, sync: false }); },
  more(op, p) {
    switch (op) {
      case OP.WRAP: return 1e9 + SIZE; case OP.FRAME: X.frame = true; return 1e9 + p + 1;
      case OP.CREATE: { const id = I[p + 2]; H[id] = (g as any)[MAKE[I[p + 1]]](I[p + 3]); return p + 4; }
      case OP.COLD: case OP.ASK: { const n = I[p + 1], id = I[p + 2], { m, a } = JSON.parse(dec.decode(B.slice((p + 3) * 4, (p + 3) * 4 + n)), un); let v: unknown; try { v = call(m, a); } catch (e) { fail(m + ' ' + e); } if (op === OP.ASK) answer(id, v ?? null); return p + 3 + (n + 3 >> 2); }
      case OP.DATA: return data(p); case OP.SIZE: cv.width = I[p + 1]; cv.height = I[p + 2]; return p + 3;
      case OP.READ: { const v = viewOf(I[p + 6]) as any; g.readPixels(I[p + 1], I[p + 2], I[p + 3], I[p + 4], I[p + 5], I[p + 6], new v.constructor(rep.buffer, 0, I[p + 7] / DIV(v))); reply(ctl[C.ASK], I[p + 7]); return p + 8; }
      case OP.FENCE: wait.push({ q: g.fenceSync(g.SYNC_GPU_COMMANDS_COMPLETE, 0)!, id: I[p + 1], e: I[p + 2], sync: true }); g.flush(); return p + 3;
      case OP.MULTI: { const k = I[p + 1], m = I[p + 2], t = I[p + 3], n = I[p + 4], a = p + 6, x = md!; if (k === 1) x.multiDrawElementsWEBGL(m, I, a, t, I, a + n, n); else if (k === 3) x.multiDrawElementsInstancedWEBGL(m, I, a, t, I, a + n, I, a + n * 2, n); else if (k === 0) x.multiDrawArraysWEBGL(m, I, a, I, a + n, n); else x.multiDrawArraysInstancedWEBGL(m, I, a, I, a + n, I, a + n * 2, n); return a + n * I[p + 5]; }
    } throw new Error('不认识的命令 ' + op + ' 在 ' + p);
  },
}; let md: any = null;
const fail = (e: unknown) => { bad = true; ctl[C.FAIL] = 1; postMessage(String(e)); };
/** 有多少放多少，到一帧结束或者缺图片就停。返回还能不能接着放 */
function drain(): boolean {
  if (bad) { tail = Atomics.load(ctl, C.HEAD); Atomics.store(ctl, C.TAIL, tail); Atomics.store(ctl, C.DONE, 1e9); return false; } X.frame = false; const t = performance.now();
  try { for (;;) { const head = Atomics.load(ctl, C.HEAD); if (head === tail) break; const p = tail & MASK, end = Math.min(SIZE, p + (head - tail | 0)), q = play(g, H, I, F, U, p, end, X); tail = tail + q - p | 0; Atomics.store(ctl, C.TAIL, tail); if (X.frame) { Atomics.add(ctl, C.DONE, 1); break; } if (q === p) { busy += performance.now() - t; return false; } } } catch (e) { fail((e as Error).stack ?? e); }
  busy += performance.now() - t; ctl[C.BUSY] = busy * 1000 | 0; return true;
}
/** 计时查询、栅栏：好了就写回表里 */
function poll() { if (++polls % 64 === 0 && g.getParameter(0x8fbb)) { for (const w of wait) w.bad = true; } /* 断过档的不能信，用上一次好的顶上，不然主线程一直等不到它 */ for (let i = 0; i < wait.length;) { const w = wait[i]; if (w.sync ? g.getSyncParameter(w.q as WebGLSync, g.SYNC_STATUS) !== g.SIGNALED : !g.getQueryParameter(w.q as WebGLQuery, g.QUERY_RESULT_AVAILABLE)) { i++; if (!w.sync) break; continue; } if (!w.sync) { const v = g.getQueryParameter(w.q as WebGLQuery, g.QUERY_RESULT); if (!w.bad) good = v; res[w.id * 2 + 1] = good; } res[w.id * 2] = w.e; wait.splice(i, 1); } }
let turn = 0, polls = 0, good = 0;
function frame() {
  requestAnimationFrame(frame); const t = performance.now(); let got = false;
  for (;;) { // 主线程这一帧还没画完就睡在环上，边来边放；一直没动静就让开，下次屏幕刷新再来
    if (!drain()) break; if (X.frame) { got = true; if (Atomics.load(ctl, C.HEAD) === tail || Atomics.load(ctl, C.INFRAME)) break; continue; } if (got && !ctl[C.INFRAME]) break;
    const left = (ctl[C.INFRAME] ? 60 : 7) - (performance.now() - t); if (left <= 0) break; Atomics.store(ctl, C.SLEEP, 1); ctl[C.WAKE]++; Atomics.wait(ctl, C.HEAD, tail, left); Atomics.store(ctl, C.SLEEP, 0);
  }
  if (got && ++turn % 3 === 0 && wait.length) poll();
}
onmessage = e => {
  const m = e.data; if (m === 0) { while (drain() && X.frame); if (wait.length) poll(); return; }
  if (m.id) { objs.set(m.id, m.o); drain(); return; }
  if (m.nop) nop(); const s = m.s as Shared; cv = m.off; g = cv.getContext('webgl2', m.attrs) as WebGL2RenderingContext; if (!g) { postMessage('打不开 WebGL2'); return; } md = g.getExtension('WEBGL_multi_draw'); cv.addEventListener('webglcontextlost', () => postMessage('lost'));
  ctl = new Int32Array(s.ctl); I = new Int32Array(s.ring); F = new Float32Array(s.ring); U = new Uint32Array(s.ring); S = new Int16Array(s.ring); W = new Uint16Array(s.ring); B = new Uint8Array(s.ring); Z = new Int8Array(s.ring); rep = new Uint8Array(s.reply); res = new Float64Array(s.res); postMessage('ok'); requestAnimationFrame(frame);
};
