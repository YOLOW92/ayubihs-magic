// 电线轻摆、地上的落叶、花坛
import * as THREE from 'three';
import type { Ctx, V3 } from '../core/contracts';
import { mulberry } from '../core/bus';
import { groundY, groundUniforms, LAMPS } from './ground';
import { powerGLSL, powerUniforms } from './power';
/** 悬链电线：每根线一条细扁带，朝相机展开，顶点着色器里摆 */
export function buildWires(ctx: Ctx, spans: { a: V3; b: V3; sag: number; r: number }[]) {
  if (!spans.length) return; const N = 18, pos: number[] = [], a1: number[] = [], ix: number[] = [], tan: number[] = [];
  spans.forEach((s, k) => { const d = [s.b[0] - s.a[0], s.b[1] - s.a[1], s.b[2] - s.a[2]], l = Math.hypot(...d); for (let i = 0; i <= N; i++) { const t = i / N, h = 4 * t * (1 - t), o = pos.length / 3; for (const e of [-1, 1]) { pos.push(s.a[0] + d[0] * t, s.a[1] + d[1] * t - s.sag * h, s.a[2] + d[2] * t); a1.push(e, h * s.sag, k * 1.7, s.r); tan.push(d[0] / l, d[1] / l + s.sag * 4 * (2 * t - 1) / l, d[2] / l); } if (i < N) ix.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); } });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('wa', new THREE.Float32BufferAttribute(a1, 4)); g.setAttribute('wt', new THREE.Float32BufferAttribute(tan, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(tan, 3)); g.setIndex(ix); g.computeBoundingSphere();
  const m = new THREE.MeshStandardMaterial({ color: 0x0b0c0d, roughness: 0.6, side: THREE.DoubleSide }); m.name = 'wires';
  m.onBeforeCompile = s => { Object.assign(s.uniforms, powerUniforms); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uNow; attribute vec4 wa; attribute vec3 wt;').replace('#include <begin_vertex>', `vec3 transformed=position; { float sw=sin(uNow*1.35+wa.z)*.6+sin(uNow*2.17+wa.z*2.1)*.25; vec3 side=normalize(cross(wt,vec3(0.,1.,0.))); transformed+=side*sw*wa.y*.16; transformed.y+=abs(sw)*wa.y*.02;
 vec3 vd=normalize(cameraPosition-transformed); vec3 w=normalize(cross(wt,vd)); float dist=distance(cameraPosition,transformed); transformed+=w*wa.x*max(wa.w,dist*.00042); }`); };
  const w = new THREE.Mesh(g, m); w.name = 'wires'; w.matrixAutoUpdate = false; ctx.render.scene.add(w); return w;
}
/** 被雨水冲到路边、贴在湿地上的落叶 */
export function buildLitter(ctx: Ctx, map: THREE.Texture, trees: [number, number, number][]) {
  const r = mulberry(5), pos: number[] = [], uv: number[] = [], c: number[] = [], ix: number[] = [];
  for (const [tx, tz] of trees) for (let i = 0; i < 46; i++) {
    const a = r() * 6.283, d = 0.4 + Math.pow(r(), 0.7) * 4.6, x = tx + Math.cos(a) * d, z = tz + Math.sin(a) * d, y = groundY(x, z) + 0.006 + r() * 0.004, w = 0.03 + r() * 0.025, l = w * 1.7, q = r() * 6.283, cs = Math.cos(q), sn = Math.sin(q), o = pos.length / 3, tl = (r() - 0.5) * 0.012;
    for (const [i1, j1] of [[-1, 1], [1, 1], [1, -1], [-1, -1]]) { pos.push(x + i1 * w * cs + j1 * l * sn, y + Math.abs(tl) * (i1 + 1), z - i1 * w * sn + j1 * l * cs); uv.push(i1, j1); c.push(r() * 0.0 + (i % 7) / 7, 0); } ix.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => +(i % 3 === 1)), 3)); g.setAttribute('luv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('lc', new THREE.Float32BufferAttribute(c, 2)); g.setIndex(ix); void map;
  const m = new THREE.MeshStandardMaterial({ roughness: 0.3, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, alphaTest: 0.5 }); m.name = 'litter';
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, powerUniforms, groundUniforms); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 luv,lc; varying vec2 vL,vK; varying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvL=luv; vK=lc; vW=position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vL,vK; varying vec3 vW; uniform vec4 uLamp[${LAMPS}]; uniform vec3 uLampC[${LAMPS}];\n${powerGLSL}`)
      .replace('#include <color_fragment>', 'float y1=vL.y*.5+.5; float hw=sin(3.1416*pow(y1,.8))*(1.-.12*y1); float e=abs(vL.x)/max(hw,.01); float rib=smoothstep(.05,.0,abs(vL.x))*.5; vec3 lc3=vK.x<.35?vec3(.30,.17,.035):vK.x<.7?vec3(.20,.10,.03):vec3(.14,.13,.035); diffuseColor=vec4(lc3*(.65+rib),e<1.?1.:0.);')
      .replace('#include <emissivemap_fragment>', `for(int i=0;i<${LAMPS};i++){ vec4 L=uLamp[i]; vec3 l=L.xyz-vW; float d2=dot(l,l); if(L.w<=0.||d2>400.) continue; totalEmissiveRadiance+=diffuseColor.rgb*uLampC[i]*L.w*.318*l.y/(d2*sqrt(d2))*(1.-d2/400.)*cityPower(vW.xz); }`);
  };
  const me = new THREE.Mesh(g, m); me.name = 'litter'; me.receiveShadow = true; me.matrixAutoUpdate = false; g.computeBoundingSphere(); ctx.render.scene.add(me); return me;
}
/** 花坛：花岗岩围边 + 土。返回绿篱的位置 */
export function buildIslands(ctx: Ctx, rings: [number, number][][], trees: [number, number, number][]) {
  const out: { pos: V3; s: number }[] = [], pos: number[] = [], nor: number[] = [], uv: number[] = [], uv1: number[] = [], col: number[] = [], ix: number[] = [], r = mulberry(9);
  const quad = (q: V3[], n: V3, lay: number, u: [number, number][], ao: number[]) => { const o = pos.length / 3; q.forEach((p, i) => { pos.push(...p); nor.push(...n); uv.push(...u[i]); uv1.push(lay, 0.3); col.push(ao[i], 0.45, 0, 1); }); ix.push(o, o + 1, o + 2, o, o + 2, o + 3); };
  for (const ring of rings) {
    const pts = ring.slice(0, -1), cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cz = pts.reduce((s, p) => s + p[1], 0) / pts.length, y0 = 0.1, y1 = 0.55; let area = 0; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; area += a[0] * b[1] - b[0] * a[1]; } const P = area > 0 ? pts.reverse() : pts; let u = 0;
    const inn = (p: [number, number], k: number): [number, number] => { const l = Math.hypot(p[0] - cx, p[1] - cz); return [cx + (p[0] - cx) * (1 - k / l), cz + (p[1] - cz) * (1 - k / l)]; };
    for (let i = 0; i < P.length; i++) {
      const b = P[i], a = P[(i + 1) % P.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n: V3 = [-(b[1] - a[1]) / L, 0, (b[0] - a[0]) / L], ai = inn(a, 0.42), bi = inn(b, 0.42);
      quad([[a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]], n, 16, [[u, 0], [u + L, 0], [u + L, -0.45], [u, -0.45]], [0.5, 0.5, 1, 1]);
      quad([[a[0], y1, a[1]], [b[0], y1, b[1]], [bi[0], y1, bi[1]], [ai[0], y1, ai[1]]], [0, 1, 0], 16, [[u, 0], [u + L, 0], [u + L, 0.4], [u, 0.4]], [1, 1, 1, 1]);
      quad([[bi[0], y1 - 0.12, bi[1]], [ai[0], y1 - 0.12, ai[1]], [ai[0], y1, ai[1]], [bi[0], y1, bi[1]]], [-n[0], 0, -n[2]], 16, [[u, 0], [u + L, 0], [u + L, 0.1], [u, 0.1]], [0.6, 0.6, 0.9, 0.9]);
      quad([[ai[0], y1 - 0.1, ai[1]], [bi[0], y1 - 0.1, bi[1]], [cx, y1 - 0.02, cz], [cx, y1 - 0.02, cz]], [0, 1, 0], 30, [[ai[0], ai[1]], [bi[0], bi[1]], [cx, cz], [cx, cz]], [0.7, 0.7, 0.9, 0.9]); u += L;
      for (let t = 0; t < L; t += 0.55) for (const k of [0.85, 1.4]) { const q = inn([b[0] + (a[0] - b[0]) * t / L, b[1] + (a[1] - b[1]) * t / L], k + r() * 0.2); if (r() < 0.9 && !trees.some(T => Math.hypot(T[0] - q[0], T[1] - q[1]) < 0.7)) out.push({ pos: [q[0], y1 - 0.12, q[1]], s: 0.75 + r() * 0.4 }); }
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('uv1', new THREE.Float32BufferAttribute(uv1, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4)); g.setIndex(ix); g.computeBoundingSphere();
  const m = new THREE.Mesh(g, ctx.render.cityMaterial('opaque')); m.name = 'islands'; m.receiveShadow = m.castShadow = true; m.matrixAutoUpdate = false; ctx.render.scene.add(m); return out;
}
