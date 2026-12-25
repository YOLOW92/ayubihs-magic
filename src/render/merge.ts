// 加载收尾时把不会动的街景网格按材质并成一笔：近圈楼、天际线、地面原来各切成好几块（为了出画面不画），一共二十多笔，
// 可它们三角形很少，切块省下的顶点远不如少换几次状态值钱（主线程和显卡进程各省一份）。
// 只并这几类：世界变换是单位矩阵、自己不更新矩阵、没有自定义回调的普通网格，而且在下面这几个组里。别的模块加载完以后不要再单独改它们的显隐。
import * as THREE from 'three';
const GROUPS = new Set(['near', 'far', 'ground', 'trees']), NONE = THREE.Object3D.prototype.onBeforeRender;
type Arr = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
const flat = (a: Arr) => !(a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute;
const F = new THREE.Frustum(), PV = new THREE.Matrix4(), S = new THREE.Sphere();
/** 并成一笔以后还能省顶点：几块按绕路口的方位排好，每个镜头只画从第一块看得见的到最后一块看得见的 */
function span(m: THREE.Mesh, ball: Float32Array, at: Uint32Array) {
  const f = (c: THREE.Camera) => { PV.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse); F.setFromProjectionMatrix(PV, c.coordinateSystem); let a = -1, b = -1; for (let i = 0; i < at.length - 1; i++) { S.center.fromArray(ball, i * 4); S.radius = ball[i * 4 + 3]; if (F.intersectsSphere(S)) { if (a < 0) a = i; b = i; } } if (a < 0) m.geometry.setDrawRange(0, 0); else m.geometry.setDrawRange(at[a], at[b + 1] - at[a]); };
  m.onBeforeRender = (_r, _s, c) => f(c); m.onBeforeShadow = (_r, _s, _c, sc) => f(sc);
}
function one(list: THREE.Mesh[]): THREE.BufferGeometry | null {
  const G = list.map(m => m.geometry), names = Object.keys(G[0].attributes), shared = G.every(g => names.every(n => g.attributes[n] === G[0].attributes[n])), out = new THREE.BufferGeometry(); let ni = 0, nv = 0; for (const g of G) { ni += g.index!.count; nv += g.attributes.position.count; }
  const ix = new Uint32Array(ni); let at = 0;
  if (shared) { for (const n of names) out.setAttribute(n, G[0].attributes[n]); for (const g of G) { ix.set(g.index!.array as Uint32Array, at); at += g.index!.count; } } // 只是同一份顶点切成几块索引
  else {
    if (!G.every(g => names.every(n => flat(g.attributes[n] as Arr)))) return null;
    for (const n of names) { const a0 = G[0].attributes[n] as THREE.BufferAttribute, C = a0.array.constructor as new (n: number) => Float32Array, d = new C(nv * a0.itemSize); let o = 0; for (const g of G) { const a = g.attributes[n].array as Float32Array; d.set(a, o); o += a.length; } out.setAttribute(n, new THREE.BufferAttribute(d, a0.itemSize, a0.normalized)); }
    let base = 0; for (const g of G) { const s = g.index!.array, c = s.length; for (let i = 0; i < c; i++) ix[at + i] = s[i] + base; at += c; base += g.attributes.position.count; }
  }
  out.setIndex(new THREE.BufferAttribute(ix, 1)); out.computeBoundingSphere(); return out;
}
/** 返回并掉了几笔。要在第一次画之前调，几何还没传给显卡 */
export function mergeStatics(scene: THREE.Scene) {
  const by = new Map<string, THREE.Mesh[]>(); let saved = 0; const I = new THREE.Matrix4();
  for (const top of scene.children) if (GROUPS.has(top.name) && top.visible) top.traverseVisible(o => {
    const m = o as THREE.Mesh, g = m.geometry; if (!m.isMesh || (o as THREE.InstancedMesh).isInstancedMesh || (o as THREE.BatchedMesh).isBatchedMesh || (o as THREE.SkinnedMesh).isSkinnedMesh || Array.isArray(m.material) || !g.index || g.drawRange.start || g.drawRange.count !== Infinity || o.onBeforeRender !== NONE || o.matrixAutoUpdate || !o.matrixWorld.equals(I) || Object.keys(g.morphAttributes).length || (g as THREE.InstancedBufferGeometry).isInstancedBufferGeometry) return;
    const sig = Object.entries(g.attributes).map(([n, a]) => `${n}${a.itemSize}${a.normalized}${a.array.constructor.name}`).join(), k = [top.name, m.material.id, m.renderOrder, m.castShadow, m.receiveShadow, m.layers.mask, String(m.userData.reflect), sig].join('|'); (by.get(k) ?? by.set(k, []).get(k)!).push(m);
  });
  const ang = (m: THREE.Mesh) => { const b = m.geometry.boundingSphere ?? (m.geometry.computeBoundingSphere(), m.geometry.boundingSphere!); return Math.atan2(b.center.z, b.center.x); };
  for (const L of by.values()) { if (L.length < 2) continue; L.sort((a, b) => ang(a) - ang(b)); const g = one(L); if (!g) continue; const a = L[0], m = new THREE.Mesh(g, a.material); m.name = a.name.split(/[_/]/)[0] + '-all'; { const ball = new Float32Array(L.length * 4), at = new Uint32Array(L.length + 1); L.forEach((o, i) => { const b = o.geometry.boundingSphere!; b.center.toArray(ball, i * 4); ball[i * 4 + 3] = b.radius; at[i + 1] = at[i] + o.geometry.index!.count; }); span(m, ball, at); } m.renderOrder = a.renderOrder; m.castShadow = a.castShadow; m.receiveShadow = a.receiveShadow; m.layers.mask = a.layers.mask; m.userData = { ...a.userData }; m.matrixAutoUpdate = false; m.customDepthMaterial = a.customDepthMaterial; m.customDistanceMaterial = a.customDistanceMaterial; let r: THREE.Object3D = a; while (r.parent && r.parent !== scene) r = r.parent; for (const o of L) { o.removeFromParent(); o.geometry.dispose(); } r.add(m); saved += L.length - 1; }
  return saved;
}
