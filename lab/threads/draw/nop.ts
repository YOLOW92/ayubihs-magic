// 测试用（?nop=1）：真上下文的画图命令换成空操作，软件显卡的机器上也能按 60 帧跑，只看各线程要多久。量延迟的那块 80×80 照画
export function nop() {
  const P = WebGL2RenderingContext.prototype as any, n = () => { }; for (const k of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'clearBufferfv', 'clearBufferiv', 'clearBufferuiv', 'blitFramebuffer', 'generateMipmap']) P[k] = n;
  const c = P.clear, s = P.scissor; let mark = false; P.scissor = function (x: number, y: number, w: number, h: number) { mark = w === 80 && h === 80; s.call(this, x, y, w, h); }; P.clear = function (b: number) { if (mark) c.call(this, b); };
  const G = P.getExtension; P.getExtension = function (x: string) { const e = G.call(this, x); if (e && x === 'WEBGL_multi_draw') { const Q = Object.getPrototypeOf(e); for (const k of Object.getOwnPropertyNames(Q)) if (/^multiDraw/.test(k)) Q[k] = n; } return e; };
}
