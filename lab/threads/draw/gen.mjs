// 生成 ops.gen.ts：一张签名表，写端和放端两份代码都从它来，不会对不上。node lab/threads/draw/gen.mjs
// i 整数或布尔，f 小数，h 对象（贴图、程序、uniform 位置……），F/I/U 一串数（只传前面这一串，长度跟着写）
import fs from 'node:fs';
const S = `activeTexture i|attachShader hh|beginQuery ih|bindBuffer ih|bindBufferBase iih|bindFramebuffer ih|bindRenderbuffer ih|bindSampler ih|bindTexture ih|bindVertexArray h|blendColor ffff|blendEquation i|blendEquationSeparate ii|blendFunc ii|blendFuncSeparate iiii|blitFramebuffer iiiiiiiiii|clear i|clearBufferfv iiF|clearBufferiv iiI|clearBufferuiv iiU|clearColor ffff|clearDepth f|clearStencil i|colorMask iiii|compileShader h|copyBufferSubData iiiii|copyTexSubImage2D iiiiiiii|copyTexSubImage3D iiiiiiiii|cullFace i|deleteBuffer h|deleteFramebuffer h|deleteProgram h|deleteQuery h|deleteRenderbuffer h|deleteShader h|deleteSync h|deleteTexture h|deleteVertexArray h|depthFunc i|depthMask i|detachShader hh|disable i|disableVertexAttribArray i|drawArrays iii|drawArraysInstanced iiii|drawBuffers I|drawElements iiii|drawElementsInstanced iiiii|enable i|enableVertexAttribArray i|endQuery i|finish |flush |framebufferRenderbuffer iiih|framebufferTexture2D iiihi|framebufferTextureLayer iihii|frontFace i|generateMipmap i|invalidateFramebuffer iI|lineWidth f|linkProgram h|pixelStorei ii|polygonOffset ff|readBuffer i|renderbufferStorage iiii|renderbufferStorageMultisample iiiii|scissor iiii|stencilFunc iii|stencilMask i|stencilOp iii|texParameterf iif|texParameteri iii|texStorage2D iiiii|texStorage3D iiiiii|uniformBlockBinding hii|useProgram h|vertexAttrib1fv iF|vertexAttrib2fv iF|vertexAttrib3fv iF|vertexAttrib4fv iF|vertexAttribDivisor ii|vertexAttribIPointer iiiii|vertexAttribPointer iiiiii|viewport iiii|${[1, 2, 3, 4].map(n => `uniform${n}f h${'f'.repeat(n)}|uniform${n}i h${'i'.repeat(n)}|uniform${n}ui h${'i'.repeat(n)}|uniform${n}fv hF|uniform${n}iv hI|uniform${n}uiv hU`).join('|')}|uniformMatrix2fv hiF|uniformMatrix3fv hiF|uniformMatrix4fv hiF`.split('|').map(x => x.split(' '));
const MANUAL = new Set(['pixelStorei', 'endQuery', 'beginQuery']), BY_OFFSET = /^(uniform\w+v|clearBuffer)/; // 这些能直接从共享内存那一段读，不用切小数组
const FIRST = 20; let w = '', r = '', codes = '';
S.forEach(([n, sig = ''], k) => {
  const op = FIRST + k, a = [...sig], L = a.findIndex(c => 'FIU'.includes(c)), head = L < 0 ? a.length : L; codes += `  ${n}: ${op},\n`;
  const p = a.map((_, i) => 'abcdefghij'[i]), T = { i: 'number | boolean', f: 'number', h: 'Hnd | null', F: 'ArrayLike<number>', I: 'ArrayLike<number>', U: 'ArrayLike<number>' };
  const name = MANUAL.has(n) ? '_' + n : n, put = a.slice(0, head).map((c, i) => c === 'f' ? `F[p + ${i + 1}] = ${p[i]};` : c === 'h' ? `I[p + ${i + 1}] = ${p[i]} === null ? 0 : ${p[i]}.id;` : `I[p + ${i + 1}] = ${p[i]} as number;`).join(' ');
  const V = L < 0 ? '' : a[L]; w += `  ${name}(${a.map((c, i) => `${p[i]}: ${T[c]}`).join(', ')}) { ${V ? `const n = ${p[L]}.length, p = this.take(${head + 2} + n)` : `const p = this.take(${head + 1})`}${put || V ? ', I = this.I' + (a.includes('f') || V === 'F' ? ', F = this.F' : '') : ''}; ${put || V ? '' : 'this.'}I[p] = ${op}; ${put}${V ? ` I[p + ${head + 1}] = n; for (let k = 0; k < n; k++) ${V === 'F' ? 'F' : 'I'}[p + ${head + 2} + k] = ${p[L]}[k];` : ''} }\n`;
  const get = a.slice(0, head).map((c, i) => c === 'f' ? `F[p + ${i + 1}]` : c === 'h' ? `H[I[p + ${i + 1}]]` : `I[p + ${i + 1}]`), len = `I[p + ${head + 1}]`, at = `p + ${head + 2}`, arr = V === 'F' ? 'F' : V === 'U' ? 'U' : 'I';
  if (V) get.push(/^(uniform|clearBuffer)/.test(n) ? (n.startsWith('clearBuffer') ? `${arr}, ${at}` : `${arr}, ${at}, ${len}`) : `${arr}.slice(${at}, ${at} + ${len})`);
  r += `      case ${op}: ${n.startsWith('delete') ? `g.${n}(${get.join(', ')}); H[I[p + 1]] = null;` : n === 'endQuery' ? 'g.endQuery(I[p + 1]); x.ended(I[p + 1]);' : n === 'beginQuery' ? 'g.beginQuery(I[p + 1], H[I[p + 2]]); x.began(I[p + 1], I[p + 2]);' : `g.${n}(${get.join(', ')});`} p += ${V ? `${head + 2} + ${len}` : head + 1}; break;\n`;
});
fs.writeFileSync(new URL('./ops.gen.ts', import.meta.url), `// 由 gen.mjs 生成，别手改
/* eslint-disable */
export class Hnd { epoch = 0; constructor(public id: number) {} }
/** 写端：每个 GL 调用变成几个整数写进共享内存 */
export abstract class Writer {
  I!: Int32Array; F!: Float32Array; abstract take(n: number): number;
${w}}
export interface Extra { began(t: number, id: number): void; ended(t: number): void; /** 签名表以外的几种。返回新位置，-1 是缺东西先停下 */ more(op: number, p: number): number }
/** 放端：从 p 放到 end，遇到一帧结束就停。返回停在哪 */
export function play(g: any, H: any[], I: Int32Array, F: Float32Array, U: Uint32Array, p: number, end: number, x: Extra): number {
  while (p !== end) {
    switch (I[p]) {
${r}      default: { const q = x.more(I[p], p); if (q < 0) return p; if (q >= 1e9) return q - 1e9; p = q; }
    }
  }
  return p;
}
`);
console.log(S.length, '个调用');
