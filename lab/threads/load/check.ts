// 核对：现在的转码结果和“打包时转好”的，逐字节比、解出来的颜色比，再各传一次显卡回读。由 check.sh 打包后在无头 Chrome 里跑
import * as THREE from 'three';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { ktxw } from './ktxw';
const R: Record<string, unknown> = (window as unknown as { R: Record<string, unknown> }).R = {};
try {
  const r = new THREE.WebGLRenderer(), gl = r.getContext() as WebGL2RenderingContext, k = new KTX2Loader().detectSupport(r); gl.getExtension('EXT_texture_compression_bptc');
  /** 画一层的一角回读，得到显卡真正解出来的颜色 */
  const peek = (t: THREE.Texture, layer: number, lod: number) => { const m = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { t: { value: t }, l: { value: layer }, o: { value: lod } }, vertexShader: 'in vec3 position; void main(){ gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: 'precision highp float; precision highp sampler2DArray; uniform sampler2DArray t; uniform float l; uniform int o; out vec4 c; void main(){ c=texelFetch(t,ivec3(ivec2(gl_FragCoord.xy),int(l)),o); }' }), s = Math.min(1024, 2048 >> lod), rt = new THREE.WebGLRenderTarget(s, s), g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)), q = new THREE.Mesh(g, m); q.frustumCulled = false; r.setRenderTarget(rt); r.render(q, new THREE.Camera()); const b = new Uint8Array(s * s * 4); r.readRenderTargetPixels(rt, 0, 0, s, s, b); r.setRenderTarget(null); rt.dispose(); return b; };
  for (const f of ['a', 'b']) {
    let t = performance.now(); const x = await k.loadAsync(`old/${f}.ktx2`) as THREE.CompressedArrayTexture, t1 = performance.now() - t; t = performance.now(); const y = await ktxw(`new/${f}.ktx2`), t2 = performance.now() - t; let same = 0, all = 0; const lv = x.mipmaps!.map((m, i) => { const a = m.data as Uint8Array, b = y.mipmaps![i].data as Uint8Array; let n = 0; for (let j = 0; j < a.length; j += 16) { let ok = true; for (let q = 0; q < 16; q++) if (a[j + q] !== b[j + q]) { ok = false; break; } if (ok) n++; } same += n; all += a.length / 16; return a.length === b.length; });
    let sum = 0, max = 0, cnt = 0, lit = 0; for (const [l, o] of [[0, 0], [3, 1], [7, 0], [10, 2]]) { const a = peek(x, l, o), b = peek(y, l, o); for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i] - b[i]); sum += d; if (d > max) max = d; cnt++; if (a[i]) lit++; } }
    R[f] = { 转码毫秒: Math.round(t1), 读现成毫秒: Math.round(t2), 大小都一样: lv.every(Boolean), 相同的块: +(same / all).toFixed(4), 颜色平均差: +(sum / cnt).toFixed(4), 颜色最大差: max, 不是全黑: +(lit / cnt).toFixed(3), gl错误: gl.getError() };
  }
} catch (e) { R.错 = String((e as Error).stack ?? e); } R.done = true;
