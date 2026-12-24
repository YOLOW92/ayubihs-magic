// 广场和行道树：榉树。枝干递归生成，叶子是带透贴的小枝，风摆按 now 求值
import * as THREE from 'three';
import type { Ctx, V3 } from '../core/contracts';
import { mulberry } from '../core/bus';
import { BASE, bitmap } from './load';
import { groundY } from './ground';
import { sharedUniforms } from './power';
import { patchStandard } from '../render/material';
interface Geo { p: number[]; n: number[]; c: number[]; i: number[]; u: number[] }
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
function proto(seed: number): { wood: THREE.BufferGeometry; leaf: THREE.BufferGeometry } {
  const r = mulberry(seed), W: Geo = { p: [], n: [], c: [], i: [], u: [] }, L: Geo = { p: [], n: [], c: [], i: [], u: [] };
  const tube = (pts: THREE.Vector3[], rad: number[], sides: number, bend: number[]) => {
    const o = W.p.length / 3, up = v(0.31, 0.1, 0.94), a = v(0, 0, 0), b = v(0, 0, 0), d = v(0, 0, 0);
    pts.forEach((p, k) => { d.copy(pts[Math.min(k + 1, pts.length - 1)]).sub(pts[Math.max(k - 1, 0)]).normalize(); a.crossVectors(d, up).normalize(); b.crossVectors(d, a); for (let s = 0; s < sides; s++) { const t = s / sides * 6.2832, x = Math.cos(t), y = Math.sin(t), nx = a.x * x + b.x * y, ny = a.y * x + b.y * y, nz = a.z * x + b.z * y, R = rad[k] * (1 + (sides > 6 ? 0.09 * Math.sin(t * 3 + k * 1.7) : 0)); W.p.push(p.x + nx * R, p.y + ny * R, p.z + nz * R); W.n.push(nx, ny, nz); W.c.push(bend[k], 0.6 + 0.4 * Math.min(1, p.y * 0.5)); W.u.push(s / sides * 6, p.y * 2); } });
    for (let k = 0; k < pts.length - 1; k++) for (let s = 0; s < sides; s++) { const q = o + k * sides, s1 = (s + 1) % sides; W.i.push(q + s, q + sides + s, q + s1, q + s1, q + sides + s, q + sides + s1); }
  };
  const card = (p: THREE.Vector3, d: THREE.Vector3, size: number, bend: number) => {
    const side = v(r() - 0.5, r() * 0.3, r() - 0.5).cross(d).normalize(), nn = v(0, 0, 0).crossVectors(side, d).normalize(), k = Math.floor(r() * 4), u0 = (k % 2) / 2, v0 = Math.floor(k / 2) / 2, o = L.p.length / 3, tint = r();
    for (const [a, b] of [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]]) { const q = p.clone().addScaledVector(side, a * size).addScaledVector(d, b * size); L.p.push(q.x, q.y, q.z); const out = v(q.x, (q.y - 5) * 1.1, q.z).normalize().lerp(nn, 0.35).normalize(); L.n.push(out.x, out.y, out.z); L.c.push(bend, tint); L.u.push(u0 + (a + 0.5) / 2, v0 + (1 - b) / 2); } L.i.push(o, o + 1, o + 2, o, o + 2, o + 3);
  };
  // 标准高 8 米
  const grow = (p: THREE.Vector3, d: THREE.Vector3, len: number, rad: number, dep: number, bend: number) => {
    const seg = dep === 0 ? 7 : dep === 1 ? 5 : 3, pts = [p.clone()], rs = [dep === 0 ? rad * 1.75 : rad], bs = [bend], q = p.clone(), e = d.clone(); const kids: [THREE.Vector3, THREE.Vector3, number, number][] = [];
    for (let k = 1; k <= seg; k++) { e.add(v((r() - 0.5) * 0.22, dep > 1 ? 0.05 : 0.02, (r() - 0.5) * 0.22)).normalize(); q.addScaledVector(e, len / seg); pts.push(q.clone()); rs.push(rad * (1 - (dep === 0 ? 0.32 : 0.5) * k / seg) * (dep === 0 && k === 1 ? 1.12 : 1)); bs.push(bend + (dep + 1) * 0.05 * k / seg); if (dep > 0 ? k >= 1 : k === seg) kids.push([q.clone(), e.clone(), rs[k], bs[k]]); }
    // 根部张开；分枝的第一截往回埋进父枝，接口就看不到断面
    if (dep === 0) { pts.splice(1, 0, p.clone().addScaledVector(d, 0.16)); rs.splice(1, 0, rad * 1.28); bs.splice(1, 0, bend); } else { pts.unshift(p.clone().addScaledVector(d, -rad * 2.2)); rs.unshift(rad * 0.8); bs.unshift(bend); }
    tube(pts, rs, dep === 0 ? 11 : dep === 1 ? 7 : 4, bs);
    for (const [at, dir, rr, bb] of kids) {
      const n = dep === 0 ? 5 : dep === 1 ? (r() < 0.75 ? 2 : 1) : 0, base = r() * 6.28;
      for (let j = 0; j < n; j++) { const t = base + j * 6.2832 / n + (r() - 0.5) * 0.7, spread = dep === 0 ? 0.3 + r() * 0.32 : 0.6 + r() * 0.55, s = v(Math.cos(t), 0, Math.sin(t)); s.addScaledVector(dir, -s.dot(dir)).normalize(); grow(at, dir.clone().multiplyScalar(Math.cos(spread)).addScaledVector(s, Math.sin(spread)).normalize(), len * (dep === 0 ? 1.55 : 0.46) * (0.75 + r() * 0.4), rr * (dep === 0 ? 0.72 : 0.62), dep + 1, bb); }
      if (dep >= 1) for (let j = 0; j < (dep === 1 ? 1 : 3); j++) { const f = v(r() - 0.5, r() * 0.5 - 0.12, r() - 0.5).normalize().lerp(dir, 0.35).normalize(); card(at, f, 0.85 + r() * 0.6, bb + 0.08); }
    }
  };
  grow(v(0, -0.05, 0), v(0.02, 1, 0.01).normalize(), 2.9, 0.17, 0, 0);
  const mk = (G: Geo) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(G.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(G.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(G.u, 2)); g.setAttribute('bend', new THREE.Float32BufferAttribute(G.c, 2)); g.setIndex(G.i); return g; };
  return { wood: mk(W), leaf: mk(L) };
}
export async function buildTrees(ctx: Ctx, list: [number, number, number][], shrubs: { pos: V3; s: number }[]) {
  const img = await bitmap(BASE + 'leaf.png'), map = new THREE.Texture(img); map.colorSpace = THREE.SRGBColorSpace; map.flipY = false; map.premultiplyAlpha = false; map.anisotropy = 4; map.generateMipmaps = true; map.minFilter = THREE.LinearMipmapLinearFilter; map.needsUpdate = true;
  const wood = new THREE.MeshStandardMaterial({ color: 0x6a5f52, roughness: 0.75 }), leaf = new THREE.MeshStandardMaterial({ map, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.72 }); wood.name = 'bark'; leaf.name = 'leaves';
  for (const m of [wood, leaf]) {
    const isLeaf = m === leaf; m.customProgramCacheKey = () => 'tree' + isLeaf;
    m.onBeforeCompile = s => {
      patchStandard(s as never); Object.assign(s.uniforms, { uNow: sharedUniforms.uNow });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uNow; attribute vec2 bend; varying vec3 vW; varying vec2 vB,vBU;').replace('#include <begin_vertex>', `#include <begin_vertex>
 vB=bend; vBU=uv; { vec3 o=instanceMatrix[3].xyz; float t=uNow*1.15+o.x*.31+o.z*.23, g=.6+.4*sin(uNow*.23+o.x*.05); transformed.xz+=vec2(sin(t),cos(t*.83+1.))*bend.x*bend.x*.9*g; ${isLeaf ? 'float f=uNow*4.6+position.x*5.+position.z*4.+position.y*3.; transformed+=vec3(sin(f),sin(f*1.3+1.)*.6,cos(f*.9))*.014*g;' : ''} }`)
        .replace('#include <project_vertex>', '#include <project_vertex>\nvW=(modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;');
      if (!isLeaf) s.fragmentShader = s.fragmentShader.replace('#include <roughnessmap_fragment>', 'float roughnessFactor=bRo;')
        .replace('#include <normal_fragment_maps>', '{ vec3 p=-vViewPosition,a=dFdx(p),b=dFdy(p); float hx=dFdx(bH),hy=dFdy(bH); vec3 r1=cross(b,normal),r2=cross(normal,a); float dt=dot(a,r1); vec3 g=sign(dt)*(hx*r1+hy*r2); normal=normalize(abs(dt)*normal+g*smoothstep(26.,8.,length(p))); }');
      s.fragmentShader = s.fragmentShader.replace('void main() {', 'varying vec3 vW; varying vec2 vB,vBU; uniform sampler2D tNoise; float bRo=.7,bH=0.;\nvoid main() {')
        .replace('#include <color_fragment>', isLeaf ? 'diffuseColor.rgb*=mix(vec3(.62,.75,.6),vec3(1.15,1.,.7),vB.y)*1.25;' : `vec4 bk=texture(tNoise,vec2(vBU.x*.5,vBU.y*.11)), b2=texture(tNoise,vec2(vBU.x*1.6+.3,vBU.y*.5)); float cr=smoothstep(.42,.62,bk.b*.6+b2.b*.4), wt=smoothstep(.42,.62,texture(tNoise,vec2(vBU.x*.34+.1,vBU.y*.014)).r+.12*b2.r); float mo=smoothstep(.55,.7,b2.g)*smoothstep(1.6,.2,vW.y); diffuseColor.rgb*=mix(vec3(.62,.60,.56),vec3(.16,.14,.12),cr)*(.8+.4*bk.r)*mix(1.,.45,wt)*vB.y; diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.055,.075,.03),mo*.55); bRo=mix(.86,.42,wt)+.1*cr; bH=cr*.012;`)
        // 透贴在远处按覆盖率保住叶量
        .replace('#include <alphatest_fragment>', isLeaf ? 'diffuseColor.a*=1.+max(0.,length(fwidth(vMapUv))*1024./3.-1.)*.28; if(diffuseColor.a<.42) discard;' : '')
        // 叶子透光：背面来的灯也亮一点
        .replace('#include <opaque_fragment>', `${isLeaf ? '{ ivec2 gc; if(uPass<.5) outgoingLight+=diffuseColor.rgb*lightFlux(vW)*.05; }' : ''}\n#include <opaque_fragment>\n gl_FragColor.a=uPass>.5?distance(cameraPosition,vW):1.;`);
    };
  }
  const P = [proto(3), proto(19), proto(42)], grp = new THREE.Group(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = v(0, 1, 0), boxes: { pos: V3; half: V3 }[] = []; let tris = 0; grp.name = 'trees';
  P.forEach((p, k) => {
    const mine = list.filter((_, i) => i % 3 === k); for (const [g, m] of [[p.wood, wood], [p.leaf, leaf]] as const) {
      const im = new THREE.InstancedMesh(g, m, mine.length + (g === p.leaf && k === 0 ? 0 : 0)); mine.forEach(([x, z, h], i) => { const s = h / 8; im.setMatrixAt(i, M.compose(v(x, groundY(x, z), z), Q.setFromAxisAngle(Y, x * 7 + z), v(s, s, s))); }); im.castShadow = true; im.receiveShadow = true; im.name = m.name; im.computeBoundingSphere(); grp.add(im); tris += g.index!.count / 3 * mine.length;
    }
  });
  pits(ctx, list);
  for (const [x, z] of list) boxes.push({ pos: [x, 1.6, z], half: [0.16, 1.6, 0.16] });
  if (shrubs.length) { // 绿篱：同一张叶子图的小簇
    const G: Geo = { p: [], n: [], c: [], i: [], u: [] }, r = mulberry(77);
    for (let j = 0; j < 26; j++) { const a = r() * 6.28, y = r() * 0.45, d = v(Math.cos(a) * 0.7, 0.35 + r(), Math.sin(a) * 0.7).normalize(), side = v(-Math.sin(a), 0, Math.cos(a)), k = Math.floor(r() * 4), o = G.p.length / 3, cx = (r() - 0.5) * 0.6, cz = (r() - 0.5) * 0.6; for (const [s, t] of [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]]) { G.p.push(cx + side.x * s * 0.6 + d.x * t * 0.55, y + d.y * t * 0.55, cz + side.z * s * 0.6 + d.z * t * 0.55); G.n.push(d.x * 0.6, 0.8, d.z * 0.6); G.c.push(0.12, 0.15 + r() * 0.3); G.u.push((k % 2) / 2 + (s + 0.5) / 2, Math.floor(k / 2) / 2 + (1 - t) / 2); } G.i.push(o, o + 1, o + 2, o, o + 2, o + 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(G.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(G.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(G.u, 2)); g.setAttribute('bend', new THREE.Float32BufferAttribute(G.c, 2)); g.setIndex(G.i);
    const im = new THREE.InstancedMesh(g, leaf, shrubs.length); shrubs.forEach((s, i) => im.setMatrixAt(i, M.compose(v(...s.pos), Q.setFromAxisAngle(Y, i * 2.4), v(s.s, s.s * 0.9, s.s)))); im.name = 'shrubs'; im.userData.reflect = false; im.receiveShadow = true; im.computeBoundingSphere(); grp.add(im); tris += 52 * shrubs.length;
  }
  ctx.render.scene.add(grp); ctx.destruction.addStatic?.(boxes.map(b => ({ ...b, mat: 'wood' as const }))); return { group: grp, tris, leafMap: map };
}
/** 树穴：一圈花岗岩边、铸铁护树板（放射条缝），中间露土 */
function pits(ctx: Ctx, list: [number, number, number][]) {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], uv1: number[] = [], col: number[] = [], ix: number[] = [];
  const quad = (q: V3[], n: V3, lay: number, seed: number, ao: number, g: number) => { const o = pos.length / 3; q.forEach(p => { pos.push(...p); nor.push(...n); uv.push(n[1] ? p[0] : p[0] + p[2], n[1] ? p[2] : -p[1]); uv1.push(lay, seed); col.push(ao, g, 0, 1); }); const a = q[0], b = q[1], c = q[2], y = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), y2 = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), y3 = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]), f = y * n[0] + y2 * n[1] + y3 * n[2] > 0; ix.push(...(f ? [o, o + 1, o + 2, o, o + 2, o + 3] : [o, o + 2, o + 1, o, o + 3, o + 2])); };
  for (const [x, z] of list) {
    const y = groundY(x, z), a = x * 7 + z, c = Math.cos(a - Math.floor(a / 1.5708) * 1.5708 > 0.4 ? 0.12 : 0.06), s = Math.sqrt(1 - c * c), W = (u: number, h: number, v: number): V3 => [x + u * c + v * s, y + h, z - u * s + v * c], N = (u: number, v: number): V3 => [u * c + v * s, 0, -u * s + v * c];
    if (y < 0.1) continue; quad([W(-0.62, 0.012, 0.62), W(0.62, 0.012, 0.62), W(0.62, 0.012, -0.62), W(-0.62, 0.012, -0.62)], [0, 1, 0], 30, 0.3, 0.75, 0.3);
    for (const [du, dv] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) { // 围边四条
      const R = (p: number, q: number, h: number) => W(du ? du * q : p, h, dv ? dv * q : p); quad([R(-0.76, 0.76, 0.035), R(0.76, 0.76, 0.035), R(0.62, 0.62, 0.035), R(-0.62, 0.62, 0.035)], [0, 1, 0], 16, 0.4, 1, 0.3); quad([R(-0.76, 0.76, -0.02), R(0.76, 0.76, -0.02), R(0.76, 0.76, 0.035), R(-0.76, 0.76, 0.035)], N(du, dv), 16, 0.4, 0.8, 0.5);
      for (let k = -5; k <= 5; k++) { const p = k * 0.104, i0 = Math.max(0.24, Math.abs(p) * 1.0 + 0.02); if (i0 < 0.56) quad([R(p - 0.034, 0.6, 0.03), R(p + 0.034, 0.6, 0.03), R(p + 0.034, i0, 0.03), R(p - 0.034, i0, 0.03)], [0, 1, 0], 11, 0.2, 0.9, 0.6); }
      quad([R(-0.25, 0.25, 0.031), R(0.25, 0.25, 0.031), R(0.2, 0.2, 0.031), R(-0.2, 0.2, 0.031)], [0, 1, 0], 11, 0.2, 0.9, 0.6); quad([R(-0.62, 0.62, 0.031), R(0.62, 0.62, 0.031), R(0.55, 0.55, 0.031), R(-0.55, 0.55, 0.031)], [0, 1, 0], 11, 0.2, 0.9, 0.6);
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('uv1', new THREE.Float32BufferAttribute(uv1, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4)); g.setIndex(ix); g.computeBoundingSphere();
  const m = new THREE.Mesh(g, ctx.render.cityMaterial('opaque')); m.name = 'pits'; m.receiveShadow = true; m.matrixAutoUpdate = false; m.userData.reflect = false; m.renderOrder = 4; ctx.render.scene.add(m);
}
