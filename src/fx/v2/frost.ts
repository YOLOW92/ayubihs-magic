// 冰晶：一丛丛小而密的霜针，先长在路缘、台阶、车顶、招牌顶这些棱边上，平地上只有零星几丛。墙没了跟着没。
// 霜的贴花花纹是渲染模块的；“先从接缝和棱边白起来”写在 frost_glsl.ts，由渲染那边接（见 docs/LOG.md）。
import * as THREE from 'three';
import { patchStandard } from '../../render';
import type { Destruction, V3 } from '../../core/contracts';
import type { Shared } from './types';
import { Pool } from './sparks';

const O = new THREE.Vector3(), D = new THREE.Vector3(0, -1, 0);
interface Tuft { x: number; y: number; z: number; n: V3; at: number[]; life: number[]; lost: number; born: number; created: number; end: number }
export class Ice {
  readonly pool: Pool; readonly mesh: THREE.Mesh; private tufts: Tuft[] = []; private tick = 0; private v = new Float32Array(12);
  constructor(S: Shared, n: number, private dest: Destruction) {
    this.pool = new Pool(n, 12); const P: number[] = []; for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2, b = a + Math.PI / 2, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b); P.push(ca, 0, sa, ca * .7, .6, sa * .7, cb, 0, sb, cb, 0, sb, ca * .7, .6, sa * .7, cb * .7, .6, sb * .7, ca * .7, .6, sa * .7, .2, 1, .1, cb * .7, .6, sb * .7); }
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.computeVertexNormals(); this.pool.attrs(g, 'd'); g.instanceCount = n;
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .18, metalness: 0, emissive: 0x9fb8d0, emissiveIntensity: .22 }); m.name = 'fx2-ice'; m.customProgramCacheKey = () => m.name; m.onBeforeCompile = s => { patchStandard(s as never); s.uniforms.uNow = S.u.uNow; // d0 位置,出生 | d1 朝向,粗 | d2 长,自转,种子,化掉的时刻
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 d0, d1, d2; uniform float uNow; varying vec2 vG;')
        .replace('#include <beginnormal_vertex>', 'float t = uNow - d0.w, k = t < 0. ? 0. : 1. - exp(-t * 5.); k *= 1. - smoothstep(d2.w - 1.5, d2.w, t); vec3 Y = normalize(d1.xyz), Xx = normalize(abs(Y.y) < .9 ? cross(vec3(0., 1., 0.), Y) : cross(vec3(1., 0., 0.), Y)), Zz = cross(Xx, Y); float cr = cos(d2.y), sr = sin(d2.y); mat3 mR = mat3(Xx * cr + Zz * sr, Y, Zz * cr - Xx * sr); vec3 objectNormal = mR * normal;')
        .replace('#include <begin_vertex>', 'vec3 transformed = d0.xyz + mR * (position * vec3(d1.w, d2.x, d1.w) * vec3(sqrt(k), k, sqrt(k))); if (k <= 0. || distance(d0.xyz, cameraPosition) > 260. * d2.x + 6.) transformed = vec3(0., -999., 0.); vG = vec2(position.y, d2.z);');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vG;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(vec3(.70, .78, .86), vec3(.86, .92, .96), vG.x) * (.75 + .35 * vG.y);'); };
    this.mesh = new THREE.Mesh(g, m); this.mesh.name = 'fx2.ice'; this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.receiveShadow = true; this.mesh.layers.set(2); this.mesh.userData.reflect = false;
  }
  /** 一丛：中间长、外圈短，往外张开 */
  private tuft(x: number, y: number, z: number, n: V3, r: number, len: number, count: number, born: number, life: number, created: number, rnd: (n: number) => number, salt: number): Tuft {
    const t: Tuft = { x, y, z, n, at: [], life: [], lost: 1e9, born, created, end: born + life }, U: V3 = Math.abs(n[1]) > .7 ? [1, 0, 0] : [-n[2], 0, n[0]], W: V3 = [n[1] * U[2] - n[2] * U[1], n[2] * U[0] - n[0] * U[2], n[0] * U[1] - n[1] * U[0]], v = this.v;
    for (let k = 0; k < count; k++) { const s = salt + k * 5, a = rnd(s) * 6.283, q = Math.sqrt(rnd(s + 1)), c = Math.cos(a) * q, d = Math.sin(a) * q, l = len * (1.15 - .75 * q) * (.55 + .9 * rnd(s + 2)), f = .25 + .8 * q; v[0] = x + (U[0] * c + W[0] * d) * r; v[1] = y + (U[1] * c + W[1] * d) * r - n[1] * .004; v[2] = z + (U[2] * c + W[2] * d) * r; for (let i = 0; i < 3; i++) v[4 + i] = n[i] + (U[i] * c + W[i] * d) * f + (rnd(s + 3 + i) - .5) * .35; v[7] = Math.max(.0016, l * (.07 + .05 * rnd(s + 4))); v[8] = l; v[9] = a * 3; v[10] = rnd(s + 2); v[11] = life; const at = born + .18 * q + .1 * rnd(s + 1), o = this.pool.take(at, born + life + 1, created), w = this.pool.arr; for (let i = 0; i < 12; i++) if (i !== 3) w[o + i] = v[i]; t.at.push(o); t.life.push(life); }
    return t;
  }
  /** 一片霜上的冰晶。speed 每秒往外爬几米 */
  spread(p: V3, n: V3, r: number, speed: number, k: number, life: number, born: number, created: number, rnd: (n: number) => number, eye: V3) {
    const flat = n[1] > .7, G = this.dest, near = Math.max(0, 1 - Math.hypot(p[0] - eye[0], p[2] - eye[2]) / 45), N = Math.round(Math.min(110, 14 + r * r * 1.6) * Math.min(1, .4 + k) * (.4 + .6 * near)), up = p[1] - (G.groundHeight(p[0], p[2]) || 0) > 2.2; let rays = flat ? 22 : 60;
    for (let c = 0; c < N; c++) { const s = 1000 + c * 97, a = rnd(s) * 6.283, q = Math.sqrt(rnd(s + 1)) * r * .95, u = Math.cos(a) * q, w = Math.sin(a) * q, at = born + q / speed; let x: number, y: number, z: number, nn: V3 = n, len = .028, cnt = 9, rr = .06;
      if (flat) { x = p[0] + u; z = p[2] + w; y = up ? p[1] : G.groundHeight(x, z) || 0;
        if (!up) { let edge = false; for (let i = 0; i < 6 && !edge; i++) { const b = i * 1.047 + a, d = .25 + .2 * i, X = x + Math.cos(b) * d, Z = z + Math.sin(b) * d, h = G.groundHeight(X, Z) || 0; if (Math.abs(h - y) > .05 && Math.abs(h - y) < .5) { let lo = 0, hi = 1; const low = h < y; for (let j = 0; j < 6; j++) { const m = (lo + hi) / 2, g = G.groundHeight(x + (X - x) * m, z + (Z - z) * m) || 0; if (Math.abs(g - (low ? h : y)) < Math.abs(h - y) * .5 === low) hi = m; else lo = m; } const m = (lo + hi) / 2; x += (X - x) * m; z += (Z - z) * m; y = Math.max(h, y); edge = true; } } // 路缘：挪到棱上
          if (edge) { len = .075; cnt = 20; rr = .13; }
          else if (rays-- > 0) { const h = G.raycast(O.set(x, y + 3.2, z), D, 3.4); if (h && h.kind !== 'ground' && h.normal.y > .6 && h.point.y > y + .2) { y = h.point.y; len = .05; cnt = 18; rr = .12; } else if (rnd(s + 7) < .55) continue; } else continue; } }
      else { x = p[0] - n[2] * u; y = p[1] + w; z = p[2] + n[0] * u; if (rays-- < 0) break; const h = G.raycast(O.set(x + n[0] * .5, y + n[1] * .5, z + n[2] * .5), D.set(-n[0], -n[1], -n[2]).normalize(), .95); D.set(0, -1, 0); if (!h || h.kind === 'ground') continue; x = h.point.x; y = h.point.y; z = h.point.z; nn = [h.normal.x, h.normal.y, h.normal.z]; len = .045; cnt = 14; rr = .10; }
      const t = this.tuft(x, y, z, nn, rr * (.7 + .8 * rnd(s + 8)), len * (.6 + 1.1 * rnd(s + 9) ** 2), cnt, at, life, created, rnd, s * 7); if (!flat || up) { this.tufts.push(t); if (this.tufts.length > 160) this.tufts.shift(); } }
    // 范围里的车、箱子、倒下的招牌：顶上和棱边各来几丛
    if (flat) { let m = 0; for (const b of G.nearbyBodies([p[0], p[1] + 1, p[2]], r, 24)) { if (b.size < .6 || ++m > 7) continue; for (let q = 0; q < 6; q++) { const s = 60000 + m * 211 + q * 13, a = rnd(s) * 6.283, d = b.size * (.25 + .7 * rnd(s + 1)), x = b.pos[0] + Math.cos(a) * d, z = b.pos[2] + Math.sin(a) * d, h = G.raycast(O.set(x, b.pos[1] + b.size + 1, z), D, b.size * 2 + 1); if (!h || h.kind === 'ground' || h.normal.y < .5) continue; this.tufts.push(this.tuft(x, h.point.y, z, [h.normal.x, h.normal.y, h.normal.z], .11 + .1 * rnd(s + 2), .035 + .035 * rnd(s + 3), 18, born + Math.hypot(x - p[0], z - p[2]) / speed, life, created, rnd, s * 7)); if (this.tufts.length > 160) this.tufts.shift(); } } }
  }
  /** 依托没了（墙被打掉）跟着没，倒回去又在。一帧只查一丛 */
  update(now: number, rewinding: boolean) {
    const L = this.tufts; if (!L.length) return; for (const q of L) if (q.lost < 1e9 && q.lost > now) { q.lost = 1e9; q.at.forEach((o, i) => this.set(o, q.life[i], q)); } if (rewinding) return; const q = L[this.tick++ % L.length]; if (q.lost < 1e9 || now < q.born || now > q.end) return;
    const h = this.dest.raycast(O.set(q.x + q.n[0] * .5, q.y + q.n[1] * .5, q.z + q.n[2] * .5), D.set(-q.n[0], -q.n[1], -q.n[2]).normalize(), .9); D.set(0, -1, 0); if (h && (h.kind !== 'ground' || q.n[1] > .7)) return; q.lost = now; q.at.forEach(o => this.set(o, Math.max(.01, now - q.born), q));
  }
  private set(o: number, life: number, q: Tuft) { const a = this.pool.arr; if (Math.abs(a[o + 3] - q.born) > .5) return; a[o + 11] = life; this.pool.buf.addUpdateRange(o, 12); this.pool.buf.needsUpdate = true; }
  purge(now: number) { this.pool.purge(now); for (let i = this.tufts.length - 1; i >= 0; i--) if (this.tufts[i].created > now) this.tufts.splice(i, 1); }
}
