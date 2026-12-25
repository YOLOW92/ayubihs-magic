// 由 gen.mjs 生成，别手改
/* eslint-disable */
export class Hnd { epoch = 0; constructor(public id: number) {} }
/** 写端：每个 GL 调用变成几个整数写进共享内存 */
export abstract class Writer {
  I!: Int32Array; F!: Float32Array; abstract take(n: number): number;
  activeTexture(a: number | boolean) { const p = this.take(2), I = this.I; I[p] = 20; I[p + 1] = a as number; }
  attachShader(a: Hnd | null, b: Hnd | null) { const p = this.take(3), I = this.I; I[p] = 21; I[p + 1] = a === null ? 0 : a.id; I[p + 2] = b === null ? 0 : b.id; }
  _beginQuery(a: number | boolean, b: Hnd | null) { const p = this.take(3), I = this.I; I[p] = 22; I[p + 1] = a as number; I[p + 2] = b === null ? 0 : b.id; }
  bindBuffer(a: number | boolean, b: Hnd | null) { const p = this.take(3), I = this.I; I[p] = 23; I[p + 1] = a as number; I[p + 2] = b === null ? 0 : b.id; }
  bindBufferBase(a: number | boolean, b: number | boolean, c: Hnd | null) { const p = this.take(4), I = this.I; I[p] = 24; I[p + 1] = a as number; I[p + 2] = b as number; I[p + 3] = c === null ? 0 : c.id; }
  bindFramebuffer(a: number | boolean, b: Hnd | null) { const p = this.take(3), I = this.I; I[p] = 25; I[p + 1] = a as number; I[p + 2] = b === null ? 0 : b.id; }
  bindRenderbuffer(a: number | boolean, b: Hnd | null) { const p = this.take(3), I = this.I; I[p] = 26; I[p + 1] = a as number; I[p + 2] = b === null ? 0 : b.id; }
  bindSampler(a: number | boolean, b: Hnd | null) { const p = this.take(3), I = this.I; I[p] = 27; I[p + 1] = a as number; I[p + 2] = b === null ? 0 : b.id; }
  bindTexture(a: number | boolean, b: Hnd | null) { const p = this.take(3), I = this.I; I[p] = 28; I[p + 1] = a as number; I[p + 2] = b === null ? 0 : b.id; }
  bindVertexArray(a: Hnd | null) { const p = this.take(2), I = this.I; I[p] = 29; I[p + 1] = a === null ? 0 : a.id; }
  blendColor(a: number, b: number, c: number, d: number) { const p = this.take(5), I = this.I, F = this.F; I[p] = 30; F[p + 1] = a; F[p + 2] = b; F[p + 3] = c; F[p + 4] = d; }
  blendEquation(a: number | boolean) { const p = this.take(2), I = this.I; I[p] = 31; I[p + 1] = a as number; }
  blendEquationSeparate(a: number | boolean, b: number | boolean) { const p = this.take(3), I = this.I; I[p] = 32; I[p + 1] = a as number; I[p + 2] = b as number; }
  blendFunc(a: number | boolean, b: number | boolean) { const p = this.take(3), I = this.I; I[p] = 33; I[p + 1] = a as number; I[p + 2] = b as number; }
  blendFuncSeparate(a: number | boolean, b: number | boolean, c: number | boolean, d: number | boolean) { const p = this.take(5), I = this.I; I[p] = 34; I[p + 1] = a as number; I[p + 2] = b as number; I[p + 3] = c as number; I[p + 4] = d as number; }
  blitFramebuffer(a: number | boolean, b: number | boolean, c: number | boolean, d: number | boolean, e: number | boolean, f: number | boolean, g: number | boolean, h: number | boolean, i: number | boolean, j: number | boolean) { const p = this.take(11), I = this.I; I[p] = 35; I[p + 1] = a as number; I[p + 2] = b as number; I[p + 3] = c as number; I[p + 4] = d as number; I[p + 5] = e as number; I[p + 6] = f as number; I[p + 7] = g as number; I[p + 8] = h as number; I[p + 9] = i as number; I[p + 10] = j as number; }
  clear(a: number | boolean) { const p = this.take(2), I = this.I; I[p] = 36; I[p + 1] = a as number; }
  clearBufferfv(a: number | boolean, b: number | boolean, c: ArrayLike<number>) { const n = c.length, p = this.take(4 + n), I = this.I, F = this.F; I[p] = 37; I[p + 1] = a as number; I[p + 2] = b as number; I[p + 3] = n; for (let k = 0; k < n; k++) F[p + 4 + k] = c[k]; }
  clearBufferiv(a: number | boolean, b: number | boolean, c: ArrayLike<number>) { const n = c.length, p = this.take(4 + n), I = this.I; I[p] = 38; I[p + 1] = a as number; I[p + 2] = b as number; I[p + 3] = n; for (let k = 0; k < n; k++) I[p + 4 + k] = c[k]; }
  clearBufferuiv(a: number | boolean, b: number | boolean, c: ArrayLike<number>) { const n = c.length, p = this.take(4 + n), I = this.I; I[p] = 39; I[p + 1] = a as number; I[p + 2] = b as number; I[p + 3] = n; for (let k = 0; k < n; k++) I[p + 4 + k] = c[k]; }
  clearColor(a: number, b: number, c: number, d: number) { const p = this.take(5), I = this.I, F = this.F; I[p] = 40; F[p + 1] = a; F[p + 2] = b; F[p + 3] = c; F[p + 4] = d; }
  clearDepth(a: number) { const p = this.take(2), I = this.I, F = this.F; I[p] = 41; F[p + 1] = a; }
  clearStencil(a: number | boolean) { const p = this.take(2), I = this.I; I[p] = 42; I[p + 1] = a as number; }
  colorMask(a: number | boolean, b: number | boolean, c: number | boolean, d: number | boolean) { const p = this.take(5), I = this.I; I[p] = 43; I[p + 1] = a as number; I[p + 2] = b as number; I[p + 3] = c as number; I[p + 4] = d as number; }
  compileShader(a: Hnd | null) { const p = this.take(2), I = this.I; I[p] = 44; I[p + 1] = a === null ? 0 : a.id; }
  copyBufferSubData(a: number | boolean, b: number | boolean, c: number | boolean, d: number | boolean, e: number | boolean) { const p = this.take(6), I = this.I; I[p] = 45; I[p + 1] = a as number; I[p + 2] = b as number; I[p + 3] = c as number; I[p + 4] = d as number; I[p + 5] = e as number; }
  copyTexSubImage2D(a: number | boolean, b: number | boolean, c: number | boolean, d: number | boolean, e: number | boolean, f: number | boolean, g: number | boolean, h: number | boolean) { const p = this.take(9), I = this.I; I[p] = 46; I[p + 1] = a as number; I[p + 2] = b as number; I[p + 3] = c as number; I[p + 4] = d as number; I[p + 5] = e as number; I[p + 6] = f as number; I[p + 7] = g as number; I[p + 8] = h as number; }
  copyTexSubImage3D(a: number | boolean, b: number | boolean, c: number | boolean, d: number | boolean, e: number | boolean, f: number | boolean, g: number | boolean, h: number | boolean, i: number | boolean) { const p = this.take(10), I = this.I; I[p] = 47; I[p + 1] = a as number; I[p + 2] = b as number; I[p + 3] = c as number; I[p + 4] = d as number; I[p + 5] = e as number; I[p + 6] = f as number; I[p + 7] = g as number; I[p + 8] = h as number; I[p + 9] = i as number; }
  cullFace(a: number | boolean) { const p = this.take(2), I = this.I; I[p] = 48; I[p + 1] = a as number; }
  deleteBuffer(a: Hnd | null) { const p = this.take(2), I = this.I; I[p] = 49; I[p + 1] = a === null ? 0 : a.id; }
  deleteFramebuffer(a: Hnd | null) { const p = this.take(2), I = this.I; I[p] = 50; I[p + 1] = a === null ? 0 : a.id; }
  deleteProgram(a: Hnd | null) { const p = this.take(2), I = this.I; I[p] = 51; I[p + 1] = a === null ? 0 : a.id; }
  deleteQuery(a: Hnd | null) { const p = this.take(2), I = this.I; I[p] = 52; I[p + 1] = a === null ? 0 : a.id; }
  deleteRenderbuffer(a: Hnd | null) { const p = this.take(2), I = this.I; I[p] = 53; I[p + 1] = a === null ? 0 : a.id; }
  deleteShader(a: Hnd | null) { const p = this.take(2), I = this.I; I[p] = 54; I[p + 1] = a === null ? 0 : a.id; }
  deleteSync(a: Hnd | null) { const p = this.take(2), I = this.I; I[p] = 55; I[p + 1] = a === null ? 0 : a.id; }
  deleteTexture(a: Hnd | null) { const p = this.take(2), I = this.I; I[p] = 56; I[p + 1] = a === null ? 0 : a.id; }
  deleteVertexArray(a: Hnd | null) { const p = this.take(2), I = this.I; I[p] = 57; I[p + 1] = a === null ? 0 : a.id; }
  depthFunc(a: number | boolean) { const p = this.take(2), I = this.I; I[p] = 58; I[p + 1] = a as number; }
  depthMask(a: number | boolean) { const p = this.take(2), I = this.I; I[p] = 59; I[p + 1] = a as number; }
  detachShader(a: Hnd | null, b: Hnd | null) { const p = this.take(3), I = this.I; I[p] = 60; I[p + 1] = a === null ? 0 : a.id; I[p + 2] = b === null ? 0 : b.id; }
  disable(a: number | boolean) { const p = this.take(2), I = this.I; I[p] = 61; I[p + 1] = a as number; }
  disableVertexAttribArray(a: number | boolean) { const p = this.take(2), I = this.I; I[p] = 62; I[p + 1] = a as number; }
  drawArrays(a: number | boolean, b: number | boolean, c: number | boolean) { const p = this.take(4), I = this.I; I[p] = 63; I[p + 1] = a as number; I[p + 2] = b as number; I[p + 3] = c as number; }
  drawArraysInstanced(a: number | boolean, b: number | boolean, c: number | boolean, d: number | boolean) { const p = this.take(5), I = this.I; I[p] = 64; I[p + 1] = a as number; I[p + 2] = b as number; I[p + 3] = c as number; I[p + 4] = d as number; }
  drawBuffers(a: ArrayLike<number>) { const n = a.length, p = this.take(2 + n), I = this.I; I[p] = 65;  I[p + 1] = n; for (let k = 0; k < n; k++) I[p + 2 + k] = a[k]; }
  drawElements(a: number | boolean, b: number | boolean, c: number | boolean, d: number | boolean) { const p = this.take(5), I = this.I; I[p] = 66; I[p + 1] = a as number; I[p + 2] = b as number; I[p + 3] = c as number; I[p + 4] = d as number; }
  drawElementsInstanced(a: number | boolean, b: number | boolean, c: number | boolean, d: number | boolean, e: number | boolean) { const p = this.take(6), I = this.I; I[p] = 67; I[p + 1] = a as number; I[p + 2] = b as number; I[p + 3] = c as number; I[p + 4] = d as number; I[p + 5] = e as number; }
  enable(a: number | boolean) { const p = this.take(2), I = this.I; I[p] = 68; I[p + 1] = a as number; }
  enableVertexAttribArray(a: number | boolean) { const p = this.take(2), I = this.I; I[p] = 69; I[p + 1] = a as number; }
  _endQuery(a: number | boolean) { const p = this.take(2), I = this.I; I[p] = 70; I[p + 1] = a as number; }
  finish() { const p = this.take(1); this.I[p] = 71;  }
  flush() { const p = this.take(1); this.I[p] = 72;  }
  framebufferRenderbuffer(a: number | boolean, b: number | boolean, c: number | boolean, d: Hnd | null) { const p = this.take(5), I = this.I; I[p] = 73; I[p + 1] = a as number; I[p + 2] = b as number; I[p + 3] = c as number; I[p + 4] = d === null ? 0 : d.id; }
  framebufferTexture2D(a: number | boolean, b: number | boolean, c: number | boolean, d: Hnd | null, e: number | boolean) { const p = this.take(6), I = this.I; I[p] = 74; I[p + 1] = a as number; I[p + 2] = b as number; I[p + 3] = c as number; I[p + 4] = d === null ? 0 : d.id; I[p + 5] = e as number; }
  framebufferTextureLayer(a: number | boolean, b: number | boolean, c: Hnd | null, d: number | boolean, e: number | boolean) { const p = this.take(6), I = this.I; I[p] = 75; I[p + 1] = a as number; I[p + 2] = b as number; I[p + 3] = c === null ? 0 : c.id; I[p + 4] = d as number; I[p + 5] = e as number; }
  frontFace(a: number | boolean) { const p = this.take(2), I = this.I; I[p] = 76; I[p + 1] = a as number; }
  generateMipmap(a: number | boolean) { const p = this.take(2), I = this.I; I[p] = 77; I[p + 1] = a as number; }
  invalidateFramebuffer(a: number | boolean, b: ArrayLike<number>) { const n = b.length, p = this.take(3 + n), I = this.I; I[p] = 78; I[p + 1] = a as number; I[p + 2] = n; for (let k = 0; k < n; k++) I[p + 3 + k] = b[k]; }
  lineWidth(a: number) { const p = this.take(2), I = this.I, F = this.F; I[p] = 79; F[p + 1] = a; }
  linkProgram(a: Hnd | null) { const p = this.take(2), I = this.I; I[p] = 80; I[p + 1] = a === null ? 0 : a.id; }
  _pixelStorei(a: number | boolean, b: number | boolean) { const p = this.take(3), I = this.I; I[p] = 81; I[p + 1] = a as number; I[p + 2] = b as number; }
  polygonOffset(a: number, b: number) { const p = this.take(3), I = this.I, F = this.F; I[p] = 82; F[p + 1] = a; F[p + 2] = b; }
  readBuffer(a: number | boolean) { const p = this.take(2), I = this.I; I[p] = 83; I[p + 1] = a as number; }
  renderbufferStorage(a: number | boolean, b: number | boolean, c: number | boolean, d: number | boolean) { const p = this.take(5), I = this.I; I[p] = 84; I[p + 1] = a as number; I[p + 2] = b as number; I[p + 3] = c as number; I[p + 4] = d as number; }
  renderbufferStorageMultisample(a: number | boolean, b: number | boolean, c: number | boolean, d: number | boolean, e: number | boolean) { const p = this.take(6), I = this.I; I[p] = 85; I[p + 1] = a as number; I[p + 2] = b as number; I[p + 3] = c as number; I[p + 4] = d as number; I[p + 5] = e as number; }
  scissor(a: number | boolean, b: number | boolean, c: number | boolean, d: number | boolean) { const p = this.take(5), I = this.I; I[p] = 86; I[p + 1] = a as number; I[p + 2] = b as number; I[p + 3] = c as number; I[p + 4] = d as number; }
  stencilFunc(a: number | boolean, b: number | boolean, c: number | boolean) { const p = this.take(4), I = this.I; I[p] = 87; I[p + 1] = a as number; I[p + 2] = b as number; I[p + 3] = c as number; }
  stencilMask(a: number | boolean) { const p = this.take(2), I = this.I; I[p] = 88; I[p + 1] = a as number; }
  stencilOp(a: number | boolean, b: number | boolean, c: number | boolean) { const p = this.take(4), I = this.I; I[p] = 89; I[p + 1] = a as number; I[p + 2] = b as number; I[p + 3] = c as number; }
  texParameterf(a: number | boolean, b: number | boolean, c: number) { const p = this.take(4), I = this.I, F = this.F; I[p] = 90; I[p + 1] = a as number; I[p + 2] = b as number; F[p + 3] = c; }
  texParameteri(a: number | boolean, b: number | boolean, c: number | boolean) { const p = this.take(4), I = this.I; I[p] = 91; I[p + 1] = a as number; I[p + 2] = b as number; I[p + 3] = c as number; }
  texStorage2D(a: number | boolean, b: number | boolean, c: number | boolean, d: number | boolean, e: number | boolean) { const p = this.take(6), I = this.I; I[p] = 92; I[p + 1] = a as number; I[p + 2] = b as number; I[p + 3] = c as number; I[p + 4] = d as number; I[p + 5] = e as number; }
  texStorage3D(a: number | boolean, b: number | boolean, c: number | boolean, d: number | boolean, e: number | boolean, f: number | boolean) { const p = this.take(7), I = this.I; I[p] = 93; I[p + 1] = a as number; I[p + 2] = b as number; I[p + 3] = c as number; I[p + 4] = d as number; I[p + 5] = e as number; I[p + 6] = f as number; }
  uniformBlockBinding(a: Hnd | null, b: number | boolean, c: number | boolean) { const p = this.take(4), I = this.I; I[p] = 94; I[p + 1] = a === null ? 0 : a.id; I[p + 2] = b as number; I[p + 3] = c as number; }
  useProgram(a: Hnd | null) { const p = this.take(2), I = this.I; I[p] = 95; I[p + 1] = a === null ? 0 : a.id; }
  vertexAttrib1fv(a: number | boolean, b: ArrayLike<number>) { const n = b.length, p = this.take(3 + n), I = this.I, F = this.F; I[p] = 96; I[p + 1] = a as number; I[p + 2] = n; for (let k = 0; k < n; k++) F[p + 3 + k] = b[k]; }
  vertexAttrib2fv(a: number | boolean, b: ArrayLike<number>) { const n = b.length, p = this.take(3 + n), I = this.I, F = this.F; I[p] = 97; I[p + 1] = a as number; I[p + 2] = n; for (let k = 0; k < n; k++) F[p + 3 + k] = b[k]; }
  vertexAttrib3fv(a: number | boolean, b: ArrayLike<number>) { const n = b.length, p = this.take(3 + n), I = this.I, F = this.F; I[p] = 98; I[p + 1] = a as number; I[p + 2] = n; for (let k = 0; k < n; k++) F[p + 3 + k] = b[k]; }
  vertexAttrib4fv(a: number | boolean, b: ArrayLike<number>) { const n = b.length, p = this.take(3 + n), I = this.I, F = this.F; I[p] = 99; I[p + 1] = a as number; I[p + 2] = n; for (let k = 0; k < n; k++) F[p + 3 + k] = b[k]; }
  vertexAttribDivisor(a: number | boolean, b: number | boolean) { const p = this.take(3), I = this.I; I[p] = 100; I[p + 1] = a as number; I[p + 2] = b as number; }
  vertexAttribIPointer(a: number | boolean, b: number | boolean, c: number | boolean, d: number | boolean, e: number | boolean) { const p = this.take(6), I = this.I; I[p] = 101; I[p + 1] = a as number; I[p + 2] = b as number; I[p + 3] = c as number; I[p + 4] = d as number; I[p + 5] = e as number; }
  vertexAttribPointer(a: number | boolean, b: number | boolean, c: number | boolean, d: number | boolean, e: number | boolean, f: number | boolean) { const p = this.take(7), I = this.I; I[p] = 102; I[p + 1] = a as number; I[p + 2] = b as number; I[p + 3] = c as number; I[p + 4] = d as number; I[p + 5] = e as number; I[p + 6] = f as number; }
  viewport(a: number | boolean, b: number | boolean, c: number | boolean, d: number | boolean) { const p = this.take(5), I = this.I; I[p] = 103; I[p + 1] = a as number; I[p + 2] = b as number; I[p + 3] = c as number; I[p + 4] = d as number; }
  uniform1f(a: Hnd | null, b: number) { const p = this.take(3), I = this.I, F = this.F; I[p] = 104; I[p + 1] = a === null ? 0 : a.id; F[p + 2] = b; }
  uniform1i(a: Hnd | null, b: number | boolean) { const p = this.take(3), I = this.I; I[p] = 105; I[p + 1] = a === null ? 0 : a.id; I[p + 2] = b as number; }
  uniform1ui(a: Hnd | null, b: number | boolean) { const p = this.take(3), I = this.I; I[p] = 106; I[p + 1] = a === null ? 0 : a.id; I[p + 2] = b as number; }
  uniform1fv(a: Hnd | null, b: ArrayLike<number>) { const n = b.length, p = this.take(3 + n), I = this.I, F = this.F; I[p] = 107; I[p + 1] = a === null ? 0 : a.id; I[p + 2] = n; for (let k = 0; k < n; k++) F[p + 3 + k] = b[k]; }
  uniform1iv(a: Hnd | null, b: ArrayLike<number>) { const n = b.length, p = this.take(3 + n), I = this.I; I[p] = 108; I[p + 1] = a === null ? 0 : a.id; I[p + 2] = n; for (let k = 0; k < n; k++) I[p + 3 + k] = b[k]; }
  uniform1uiv(a: Hnd | null, b: ArrayLike<number>) { const n = b.length, p = this.take(3 + n), I = this.I; I[p] = 109; I[p + 1] = a === null ? 0 : a.id; I[p + 2] = n; for (let k = 0; k < n; k++) I[p + 3 + k] = b[k]; }
  uniform2f(a: Hnd | null, b: number, c: number) { const p = this.take(4), I = this.I, F = this.F; I[p] = 110; I[p + 1] = a === null ? 0 : a.id; F[p + 2] = b; F[p + 3] = c; }
  uniform2i(a: Hnd | null, b: number | boolean, c: number | boolean) { const p = this.take(4), I = this.I; I[p] = 111; I[p + 1] = a === null ? 0 : a.id; I[p + 2] = b as number; I[p + 3] = c as number; }
  uniform2ui(a: Hnd | null, b: number | boolean, c: number | boolean) { const p = this.take(4), I = this.I; I[p] = 112; I[p + 1] = a === null ? 0 : a.id; I[p + 2] = b as number; I[p + 3] = c as number; }
  uniform2fv(a: Hnd | null, b: ArrayLike<number>) { const n = b.length, p = this.take(3 + n), I = this.I, F = this.F; I[p] = 113; I[p + 1] = a === null ? 0 : a.id; I[p + 2] = n; for (let k = 0; k < n; k++) F[p + 3 + k] = b[k]; }
  uniform2iv(a: Hnd | null, b: ArrayLike<number>) { const n = b.length, p = this.take(3 + n), I = this.I; I[p] = 114; I[p + 1] = a === null ? 0 : a.id; I[p + 2] = n; for (let k = 0; k < n; k++) I[p + 3 + k] = b[k]; }
  uniform2uiv(a: Hnd | null, b: ArrayLike<number>) { const n = b.length, p = this.take(3 + n), I = this.I; I[p] = 115; I[p + 1] = a === null ? 0 : a.id; I[p + 2] = n; for (let k = 0; k < n; k++) I[p + 3 + k] = b[k]; }
  uniform3f(a: Hnd | null, b: number, c: number, d: number) { const p = this.take(5), I = this.I, F = this.F; I[p] = 116; I[p + 1] = a === null ? 0 : a.id; F[p + 2] = b; F[p + 3] = c; F[p + 4] = d; }
  uniform3i(a: Hnd | null, b: number | boolean, c: number | boolean, d: number | boolean) { const p = this.take(5), I = this.I; I[p] = 117; I[p + 1] = a === null ? 0 : a.id; I[p + 2] = b as number; I[p + 3] = c as number; I[p + 4] = d as number; }
  uniform3ui(a: Hnd | null, b: number | boolean, c: number | boolean, d: number | boolean) { const p = this.take(5), I = this.I; I[p] = 118; I[p + 1] = a === null ? 0 : a.id; I[p + 2] = b as number; I[p + 3] = c as number; I[p + 4] = d as number; }
  uniform3fv(a: Hnd | null, b: ArrayLike<number>) { const n = b.length, p = this.take(3 + n), I = this.I, F = this.F; I[p] = 119; I[p + 1] = a === null ? 0 : a.id; I[p + 2] = n; for (let k = 0; k < n; k++) F[p + 3 + k] = b[k]; }
  uniform3iv(a: Hnd | null, b: ArrayLike<number>) { const n = b.length, p = this.take(3 + n), I = this.I; I[p] = 120; I[p + 1] = a === null ? 0 : a.id; I[p + 2] = n; for (let k = 0; k < n; k++) I[p + 3 + k] = b[k]; }
  uniform3uiv(a: Hnd | null, b: ArrayLike<number>) { const n = b.length, p = this.take(3 + n), I = this.I; I[p] = 121; I[p + 1] = a === null ? 0 : a.id; I[p + 2] = n; for (let k = 0; k < n; k++) I[p + 3 + k] = b[k]; }
  uniform4f(a: Hnd | null, b: number, c: number, d: number, e: number) { const p = this.take(6), I = this.I, F = this.F; I[p] = 122; I[p + 1] = a === null ? 0 : a.id; F[p + 2] = b; F[p + 3] = c; F[p + 4] = d; F[p + 5] = e; }
  uniform4i(a: Hnd | null, b: number | boolean, c: number | boolean, d: number | boolean, e: number | boolean) { const p = this.take(6), I = this.I; I[p] = 123; I[p + 1] = a === null ? 0 : a.id; I[p + 2] = b as number; I[p + 3] = c as number; I[p + 4] = d as number; I[p + 5] = e as number; }
  uniform4ui(a: Hnd | null, b: number | boolean, c: number | boolean, d: number | boolean, e: number | boolean) { const p = this.take(6), I = this.I; I[p] = 124; I[p + 1] = a === null ? 0 : a.id; I[p + 2] = b as number; I[p + 3] = c as number; I[p + 4] = d as number; I[p + 5] = e as number; }
  uniform4fv(a: Hnd | null, b: ArrayLike<number>) { const n = b.length, p = this.take(3 + n), I = this.I, F = this.F; I[p] = 125; I[p + 1] = a === null ? 0 : a.id; I[p + 2] = n; for (let k = 0; k < n; k++) F[p + 3 + k] = b[k]; }
  uniform4iv(a: Hnd | null, b: ArrayLike<number>) { const n = b.length, p = this.take(3 + n), I = this.I; I[p] = 126; I[p + 1] = a === null ? 0 : a.id; I[p + 2] = n; for (let k = 0; k < n; k++) I[p + 3 + k] = b[k]; }
  uniform4uiv(a: Hnd | null, b: ArrayLike<number>) { const n = b.length, p = this.take(3 + n), I = this.I; I[p] = 127; I[p + 1] = a === null ? 0 : a.id; I[p + 2] = n; for (let k = 0; k < n; k++) I[p + 3 + k] = b[k]; }
  uniformMatrix2fv(a: Hnd | null, b: number | boolean, c: ArrayLike<number>) { const n = c.length, p = this.take(4 + n), I = this.I, F = this.F; I[p] = 128; I[p + 1] = a === null ? 0 : a.id; I[p + 2] = b as number; I[p + 3] = n; for (let k = 0; k < n; k++) F[p + 4 + k] = c[k]; }
  uniformMatrix3fv(a: Hnd | null, b: number | boolean, c: ArrayLike<number>) { const n = c.length, p = this.take(4 + n), I = this.I, F = this.F; I[p] = 129; I[p + 1] = a === null ? 0 : a.id; I[p + 2] = b as number; I[p + 3] = n; for (let k = 0; k < n; k++) F[p + 4 + k] = c[k]; }
  uniformMatrix4fv(a: Hnd | null, b: number | boolean, c: ArrayLike<number>) { const n = c.length, p = this.take(4 + n), I = this.I, F = this.F; I[p] = 130; I[p + 1] = a === null ? 0 : a.id; I[p + 2] = b as number; I[p + 3] = n; for (let k = 0; k < n; k++) F[p + 4 + k] = c[k]; }
}
export interface Extra { began(t: number, id: number): void; ended(t: number): void; /** 签名表以外的几种。返回新位置，-1 是缺东西先停下 */ more(op: number, p: number): number }
/** 放端：从 p 放到 end，遇到一帧结束就停。返回停在哪 */
export function play(g: any, H: any[], I: Int32Array, F: Float32Array, U: Uint32Array, p: number, end: number, x: Extra): number {
  while (p !== end) {
    switch (I[p]) {
      case 20: g.activeTexture(I[p + 1]); p += 2; break;
      case 21: g.attachShader(H[I[p + 1]], H[I[p + 2]]); p += 3; break;
      case 22: g.beginQuery(I[p + 1], H[I[p + 2]]); x.began(I[p + 1], I[p + 2]); p += 3; break;
      case 23: g.bindBuffer(I[p + 1], H[I[p + 2]]); p += 3; break;
      case 24: g.bindBufferBase(I[p + 1], I[p + 2], H[I[p + 3]]); p += 4; break;
      case 25: g.bindFramebuffer(I[p + 1], H[I[p + 2]]); p += 3; break;
      case 26: g.bindRenderbuffer(I[p + 1], H[I[p + 2]]); p += 3; break;
      case 27: g.bindSampler(I[p + 1], H[I[p + 2]]); p += 3; break;
      case 28: g.bindTexture(I[p + 1], H[I[p + 2]]); p += 3; break;
      case 29: g.bindVertexArray(H[I[p + 1]]); p += 2; break;
      case 30: g.blendColor(F[p + 1], F[p + 2], F[p + 3], F[p + 4]); p += 5; break;
      case 31: g.blendEquation(I[p + 1]); p += 2; break;
      case 32: g.blendEquationSeparate(I[p + 1], I[p + 2]); p += 3; break;
      case 33: g.blendFunc(I[p + 1], I[p + 2]); p += 3; break;
      case 34: g.blendFuncSeparate(I[p + 1], I[p + 2], I[p + 3], I[p + 4]); p += 5; break;
      case 35: g.blitFramebuffer(I[p + 1], I[p + 2], I[p + 3], I[p + 4], I[p + 5], I[p + 6], I[p + 7], I[p + 8], I[p + 9], I[p + 10]); p += 11; break;
      case 36: g.clear(I[p + 1]); p += 2; break;
      case 37: g.clearBufferfv(I[p + 1], I[p + 2], F, p + 4); p += 4 + I[p + 3]; break;
      case 38: g.clearBufferiv(I[p + 1], I[p + 2], I, p + 4); p += 4 + I[p + 3]; break;
      case 39: g.clearBufferuiv(I[p + 1], I[p + 2], U, p + 4); p += 4 + I[p + 3]; break;
      case 40: g.clearColor(F[p + 1], F[p + 2], F[p + 3], F[p + 4]); p += 5; break;
      case 41: g.clearDepth(F[p + 1]); p += 2; break;
      case 42: g.clearStencil(I[p + 1]); p += 2; break;
      case 43: g.colorMask(I[p + 1], I[p + 2], I[p + 3], I[p + 4]); p += 5; break;
      case 44: g.compileShader(H[I[p + 1]]); p += 2; break;
      case 45: g.copyBufferSubData(I[p + 1], I[p + 2], I[p + 3], I[p + 4], I[p + 5]); p += 6; break;
      case 46: g.copyTexSubImage2D(I[p + 1], I[p + 2], I[p + 3], I[p + 4], I[p + 5], I[p + 6], I[p + 7], I[p + 8]); p += 9; break;
      case 47: g.copyTexSubImage3D(I[p + 1], I[p + 2], I[p + 3], I[p + 4], I[p + 5], I[p + 6], I[p + 7], I[p + 8], I[p + 9]); p += 10; break;
      case 48: g.cullFace(I[p + 1]); p += 2; break;
      case 49: g.deleteBuffer(H[I[p + 1]]); H[I[p + 1]] = null; p += 2; break;
      case 50: g.deleteFramebuffer(H[I[p + 1]]); H[I[p + 1]] = null; p += 2; break;
      case 51: g.deleteProgram(H[I[p + 1]]); H[I[p + 1]] = null; p += 2; break;
      case 52: g.deleteQuery(H[I[p + 1]]); H[I[p + 1]] = null; p += 2; break;
      case 53: g.deleteRenderbuffer(H[I[p + 1]]); H[I[p + 1]] = null; p += 2; break;
      case 54: g.deleteShader(H[I[p + 1]]); H[I[p + 1]] = null; p += 2; break;
      case 55: g.deleteSync(H[I[p + 1]]); H[I[p + 1]] = null; p += 2; break;
      case 56: g.deleteTexture(H[I[p + 1]]); H[I[p + 1]] = null; p += 2; break;
      case 57: g.deleteVertexArray(H[I[p + 1]]); H[I[p + 1]] = null; p += 2; break;
      case 58: g.depthFunc(I[p + 1]); p += 2; break;
      case 59: g.depthMask(I[p + 1]); p += 2; break;
      case 60: g.detachShader(H[I[p + 1]], H[I[p + 2]]); p += 3; break;
      case 61: g.disable(I[p + 1]); p += 2; break;
      case 62: g.disableVertexAttribArray(I[p + 1]); p += 2; break;
      case 63: g.drawArrays(I[p + 1], I[p + 2], I[p + 3]); p += 4; break;
      case 64: g.drawArraysInstanced(I[p + 1], I[p + 2], I[p + 3], I[p + 4]); p += 5; break;
      case 65: g.drawBuffers(I.slice(p + 2, p + 2 + I[p + 1])); p += 2 + I[p + 1]; break;
      case 66: g.drawElements(I[p + 1], I[p + 2], I[p + 3], I[p + 4]); p += 5; break;
      case 67: g.drawElementsInstanced(I[p + 1], I[p + 2], I[p + 3], I[p + 4], I[p + 5]); p += 6; break;
      case 68: g.enable(I[p + 1]); p += 2; break;
      case 69: g.enableVertexAttribArray(I[p + 1]); p += 2; break;
      case 70: g.endQuery(I[p + 1]); x.ended(I[p + 1]); p += 2; break;
      case 71: g.finish(); p += 1; break;
      case 72: g.flush(); p += 1; break;
      case 73: g.framebufferRenderbuffer(I[p + 1], I[p + 2], I[p + 3], H[I[p + 4]]); p += 5; break;
      case 74: g.framebufferTexture2D(I[p + 1], I[p + 2], I[p + 3], H[I[p + 4]], I[p + 5]); p += 6; break;
      case 75: g.framebufferTextureLayer(I[p + 1], I[p + 2], H[I[p + 3]], I[p + 4], I[p + 5]); p += 6; break;
      case 76: g.frontFace(I[p + 1]); p += 2; break;
      case 77: g.generateMipmap(I[p + 1]); p += 2; break;
      case 78: g.invalidateFramebuffer(I[p + 1], I.slice(p + 3, p + 3 + I[p + 2])); p += 3 + I[p + 2]; break;
      case 79: g.lineWidth(F[p + 1]); p += 2; break;
      case 80: g.linkProgram(H[I[p + 1]]); p += 2; break;
      case 81: g.pixelStorei(I[p + 1], I[p + 2]); p += 3; break;
      case 82: g.polygonOffset(F[p + 1], F[p + 2]); p += 3; break;
      case 83: g.readBuffer(I[p + 1]); p += 2; break;
      case 84: g.renderbufferStorage(I[p + 1], I[p + 2], I[p + 3], I[p + 4]); p += 5; break;
      case 85: g.renderbufferStorageMultisample(I[p + 1], I[p + 2], I[p + 3], I[p + 4], I[p + 5]); p += 6; break;
      case 86: g.scissor(I[p + 1], I[p + 2], I[p + 3], I[p + 4]); p += 5; break;
      case 87: g.stencilFunc(I[p + 1], I[p + 2], I[p + 3]); p += 4; break;
      case 88: g.stencilMask(I[p + 1]); p += 2; break;
      case 89: g.stencilOp(I[p + 1], I[p + 2], I[p + 3]); p += 4; break;
      case 90: g.texParameterf(I[p + 1], I[p + 2], F[p + 3]); p += 4; break;
      case 91: g.texParameteri(I[p + 1], I[p + 2], I[p + 3]); p += 4; break;
      case 92: g.texStorage2D(I[p + 1], I[p + 2], I[p + 3], I[p + 4], I[p + 5]); p += 6; break;
      case 93: g.texStorage3D(I[p + 1], I[p + 2], I[p + 3], I[p + 4], I[p + 5], I[p + 6]); p += 7; break;
      case 94: g.uniformBlockBinding(H[I[p + 1]], I[p + 2], I[p + 3]); p += 4; break;
      case 95: g.useProgram(H[I[p + 1]]); p += 2; break;
      case 96: g.vertexAttrib1fv(I[p + 1], F.slice(p + 3, p + 3 + I[p + 2])); p += 3 + I[p + 2]; break;
      case 97: g.vertexAttrib2fv(I[p + 1], F.slice(p + 3, p + 3 + I[p + 2])); p += 3 + I[p + 2]; break;
      case 98: g.vertexAttrib3fv(I[p + 1], F.slice(p + 3, p + 3 + I[p + 2])); p += 3 + I[p + 2]; break;
      case 99: g.vertexAttrib4fv(I[p + 1], F.slice(p + 3, p + 3 + I[p + 2])); p += 3 + I[p + 2]; break;
      case 100: g.vertexAttribDivisor(I[p + 1], I[p + 2]); p += 3; break;
      case 101: g.vertexAttribIPointer(I[p + 1], I[p + 2], I[p + 3], I[p + 4], I[p + 5]); p += 6; break;
      case 102: g.vertexAttribPointer(I[p + 1], I[p + 2], I[p + 3], I[p + 4], I[p + 5], I[p + 6]); p += 7; break;
      case 103: g.viewport(I[p + 1], I[p + 2], I[p + 3], I[p + 4]); p += 5; break;
      case 104: g.uniform1f(H[I[p + 1]], F[p + 2]); p += 3; break;
      case 105: g.uniform1i(H[I[p + 1]], I[p + 2]); p += 3; break;
      case 106: g.uniform1ui(H[I[p + 1]], I[p + 2]); p += 3; break;
      case 107: g.uniform1fv(H[I[p + 1]], F, p + 3, I[p + 2]); p += 3 + I[p + 2]; break;
      case 108: g.uniform1iv(H[I[p + 1]], I, p + 3, I[p + 2]); p += 3 + I[p + 2]; break;
      case 109: g.uniform1uiv(H[I[p + 1]], U, p + 3, I[p + 2]); p += 3 + I[p + 2]; break;
      case 110: g.uniform2f(H[I[p + 1]], F[p + 2], F[p + 3]); p += 4; break;
      case 111: g.uniform2i(H[I[p + 1]], I[p + 2], I[p + 3]); p += 4; break;
      case 112: g.uniform2ui(H[I[p + 1]], I[p + 2], I[p + 3]); p += 4; break;
      case 113: g.uniform2fv(H[I[p + 1]], F, p + 3, I[p + 2]); p += 3 + I[p + 2]; break;
      case 114: g.uniform2iv(H[I[p + 1]], I, p + 3, I[p + 2]); p += 3 + I[p + 2]; break;
      case 115: g.uniform2uiv(H[I[p + 1]], U, p + 3, I[p + 2]); p += 3 + I[p + 2]; break;
      case 116: g.uniform3f(H[I[p + 1]], F[p + 2], F[p + 3], F[p + 4]); p += 5; break;
      case 117: g.uniform3i(H[I[p + 1]], I[p + 2], I[p + 3], I[p + 4]); p += 5; break;
      case 118: g.uniform3ui(H[I[p + 1]], I[p + 2], I[p + 3], I[p + 4]); p += 5; break;
      case 119: g.uniform3fv(H[I[p + 1]], F, p + 3, I[p + 2]); p += 3 + I[p + 2]; break;
      case 120: g.uniform3iv(H[I[p + 1]], I, p + 3, I[p + 2]); p += 3 + I[p + 2]; break;
      case 121: g.uniform3uiv(H[I[p + 1]], U, p + 3, I[p + 2]); p += 3 + I[p + 2]; break;
      case 122: g.uniform4f(H[I[p + 1]], F[p + 2], F[p + 3], F[p + 4], F[p + 5]); p += 6; break;
      case 123: g.uniform4i(H[I[p + 1]], I[p + 2], I[p + 3], I[p + 4], I[p + 5]); p += 6; break;
      case 124: g.uniform4ui(H[I[p + 1]], I[p + 2], I[p + 3], I[p + 4], I[p + 5]); p += 6; break;
      case 125: g.uniform4fv(H[I[p + 1]], F, p + 3, I[p + 2]); p += 3 + I[p + 2]; break;
      case 126: g.uniform4iv(H[I[p + 1]], I, p + 3, I[p + 2]); p += 3 + I[p + 2]; break;
      case 127: g.uniform4uiv(H[I[p + 1]], U, p + 3, I[p + 2]); p += 3 + I[p + 2]; break;
      case 128: g.uniformMatrix2fv(H[I[p + 1]], I[p + 2], F, p + 4, I[p + 3]); p += 4 + I[p + 3]; break;
      case 129: g.uniformMatrix3fv(H[I[p + 1]], I[p + 2], F, p + 4, I[p + 3]); p += 4 + I[p + 3]; break;
      case 130: g.uniformMatrix4fv(H[I[p + 1]], I[p + 2], F, p + 4, I[p + 3]); p += 4 + I[p + 3]; break;
      default: { const q = x.more(I[p], p); if (q < 0) return p; if (q >= 1e9) return q - 1e9; p = q; }
    }
  }
  return p;
}
