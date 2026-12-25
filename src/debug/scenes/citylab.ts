// 建模调试：不经过物理，直接读 JSON + GLB 摆整件。
// ?scene=citylab&a=zakkyo_a;car_taxi@-6,12,1.6   名字@x,z,朝向（弧度）,y   &chunks=1.3 换成碎块并撑开 &light=1 点上资产自带的灯   &lod=1 换成远处网格
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { BuildingAsset, Ctx } from '../../core/contracts';
import type { Game } from '../../main';
type Geo = THREE.BufferGeometry;
const base = import.meta.env.BASE_URL + 'assets/city/';
function quad(p: number[][], uv: number[], layer: number, dirt = 0.3): Geo {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p.flat(), 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('uv1', new THREE.Float32BufferAttribute([layer, 0.06, layer, 0.06, layer, 0.06, layer, 0.06], 2)); g.setAttribute('color', new THREE.Float32BufferAttribute([1, dirt, 0, 1, 1, dirt, 0, 1, 1, dirt, 0, 1, 1, dirt, 0, 1], 4)); g.setIndex([0, 1, 2, 0, 2, 3]); return g;
}
export default async function (ctx: Ctx, _game: Game) {
  const R = ctx.render, S = R.scene, P = ctx.params, keep = new Set(['sky', 'sun', 'hero']), ex = +(P.get('chunks') ?? 0);
  if (!P.has('city')) { for (const c of S.children) if (!keep.has(c.name) && !(c as THREE.Light).isLight && c.type !== 'Object3D') c.visible = false; (R as unknown as { resetLights?(): void }).resetLights?.(); }
  const flat = (x0: number, z0: number, x1: number, z1: number, y: number, l: number) => { const m = new THREE.Mesh(quad([[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]], [x0, z1, x1, z1, x1, z0, x0, z0], l), R.cityMaterial('opaque')); m.receiveShadow = true; S.add(m); };
  if (!P.has('city')) { flat(-120, -120, 120, 120, 0, 13); if (P.get('walk') !== '0') flat(-40, -40, 40, 9.6, 0.012, 15); }
  const items = (P.get('a') ?? 'zakkyo_a').split(';').map(s => { const [n, r] = s.split('@'), v = (r ?? '').split(',').map(Number); return { n, x: v[0] || 0, z: v[1] || 0, yaw: v[2] || 0, y: v[3] || 0 }; });
  const names = [...new Set(items.map(i => i.n))], L = new GLTFLoader(), A = new Map<string, { j: BuildingAsset; g: Map<string, Geo> }>();
  await Promise.all(names.map(async n => {
    const j = await fetch(base + n + '.json').then(r => r.json() as Promise<BuildingAsset>), f = await L.loadAsync(base + (j.glb || n + '.glb')), g = new Map<string, Geo>();
    f.scene.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) g.set(m.name, m.geometry); }); A.set(n, { j, g });
  }));
  // 一份不透明、一份玻璃
  const all = { opaque: [] as { g: Geo; m: THREE.Matrix4 }[], glass: [] as { g: Geo; m: THREE.Matrix4 }[] }, one = new THREE.Vector3(1, 1, 1); let miss = 0, tris = 0;
  for (const it of items) {
    const { j, g } = A.get(it.n)!, W = new THREE.Matrix4().compose(new THREE.Vector3(it.x, it.y, it.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), it.yaw), one);
    for (const p of j.pieces) {
      const q = j.protos[p.p], M = new THREE.Matrix4().compose(new THREE.Vector3(...p.t), new THREE.Quaternion(...(p.q ?? [0, 0, 0, 1])), one).premultiply(W);
      const far = P.has('lod') && q.lod, parts = far ? [{ m: q.lod!, o: new THREE.Vector3() }] : ex && q.chunks.length ? q.chunks.map(c => ({ m: c.mesh, o: new THREE.Vector3(...c.pos).multiplyScalar(ex) })) : [{ m: q.mesh, o: new THREE.Vector3() }];
      for (const c of parts) { const k = g.get(c.m); if (!k) { miss++; continue; } tris += k.index!.count / 3; (q.kind === 'glass' ? all.glass : all.opaque).push({ g: k, m: M.clone().multiply(new THREE.Matrix4().makeTranslation(c.o)) }); }
    }
    if (P.has('light')) for (const l of j.lights ?? []) if (l.intensity > 0) ctx.lights.flash({ pos: new THREE.Vector3(...l.pos).applyMatrix4(W).toArray(), color: l.color, intensity: l.intensity, range: l.range, duration: Infinity, ...(l.intensity >= 150 ? { dir: [Math.sin(it.yaw), -0.12, Math.cos(it.yaw)] as [number, number, number], angle: 0.6 } : {}) });
  }
  for (const k of ['opaque', 'glass'] as const) {
    const L_ = all[k]; if (!L_.length) continue; const G = [...new Set(L_.map(e => e.g))], b = new THREE.BatchedMesh(L_.length, G.reduce((a, g) => a + g.attributes.position.count, 0), G.reduce((a, g) => a + g.index!.count, 0), R.cityMaterial(k)), id = new Map(G.map(g => [g, b.addGeometry(g)]));
    for (const e of L_) b.setMatrixAt(b.addInstance(id.get(e.g)!), e.m); b.castShadow = b.receiveShadow = true; b.frustumCulled = false; b.name = 'citylab-' + k; S.add(b);
  }
  console.info(`@citylab 构件 ${all.opaque.length} 玻璃 ${all.glass.length} 三角形 ${tris} 缺网格 ${miss}`); Object.assign(window, { __citylab: { tris, miss, opaque: all.opaque.length, glass: all.glass.length } });
}
