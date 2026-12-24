// 二十几种碎渣零碎合成一笔画：同一个材质，每种形状在矩阵贴图里占连续一段，一种形状一条实例绘制命令。
// 不逐件剔除（个头小、都在主镜头附近才看得见），阴影、倒影、俯视高度图里一律不画。
import * as THREE from 'three';
import { hook, type Inner } from './batch';
import { Rows, sendRows } from './texup';

export class Bits extends THREE.BatchedMesh {
  /** 所有实例的矩阵，按 base[种类]+序号 排 */ readonly A: Float32Array; readonly base: number[] = []; readonly live: Int32Array; private rows: Rows; private from: number[] = []; private tris: number[] = []; private inst: Int32Array; private grouped = false; private seen = 0; private T: number; private sent = false;
  constructor(kinds: { geo: THREE.BufferGeometry; cap: number }[], mat: THREE.Material, private gpu: THREE.WebGLRenderer, private eye: THREE.Camera) {
    let n = 0, v = 0, ix = 0; for (const k of kinds) { n += k.cap; v += k.geo.attributes.position.count; ix += k.geo.attributes.position.count; } super(n, v, ix, mat); this.sortObjects = this.perObjectFrustumCulled = this.frustumCulled = this.matrixAutoUpdate = false; this.receiveShadow = true; this.castShadow = false; this.userData.reflect = false; this.name = 'grit';
    const I = this as unknown as Inner; this.A = I._matricesTexture.image.data as unknown as Float32Array; this.A.fill(0); I._matricesTexture.needsUpdate = true; this.rows = new Rows(I._matricesTexture, I._matricesTexture.image.width / 4); this.live = new Int32Array(kinds.length); this.inst = new Int32Array(I._multiDrawCounts.length); let b = 0; this.T = kinds.length;
    for (const k of kinds) { const g = k.geo.clone(), m = g.attributes.position.count; if (!g.index) g.setIndex(new THREE.BufferAttribute(new Uint32Array(m).map((_, i) => i), 1)); const id = this.addGeometry(g); this.from.push(I._geometryInfo[id].start); this.tris.push(g.index!.count); this.base.push(b); b += k.cap; }
    const w = Math.ceil(Math.sqrt(n + this.T)), t = new THREE.DataTexture(new Uint32Array(w * w), w, w, THREE.RedIntegerFormat, THREE.UnsignedIntType), d = t.image.data as unknown as Uint32Array; for (let i = 0; i < n; i++) d[this.T + i] = i; t.needsUpdate = true; I._indirectTexture.dispose(); I._indirectTexture = t; this.grouped = hook(gpu, I._multiDrawCounts, this.inst);
  }
  touch(i: number) { this.rows.mark(i); }
  /** 每帧画之前调一次。开头几十帧空着也画，好让渲染预热把着色器备好 */
  upload() { let any = false; for (const n of this.live) if (n) any = true; this.visible = any || ++this.seen < 40; this.rows.flush(this.gpu); this.sent = false; }
  _updateDrawParameters(camera: THREE.Camera, geometry: THREE.BufferGeometry) {
    const I = this as unknown as Inner; if (this.seen >= 40 && camera !== this.eye) { I._multiDrawCount = 0; return; } const by = geometry.index!.array.BYTES_PER_ELEMENT, st = I._multiDrawStarts, ct = I._multiDrawCounts, d = I._indirectTexture.image.data as unknown as Uint32Array; let D = 0;
    for (let k = 0; k < this.T; k++) { const n = this.live[k] || (k === 0 && this.seen < 40 ? 1 : 0); if (!n) continue; if (this.grouped) { st[D] = this.from[k] * by; ct[D] = this.tris[k]; this.inst[D] = n; d[D++] = ((this.T + this.base[k]) | 0x80000000) >>> 0; } else for (let i = 0; i < n; i++) { st[D] = this.from[k] * by; ct[D] = this.tris[k]; d[D++] = this.base[k] + i; } }
    I._multiDrawCount = D; if (!this.sent) { this.sent = true; sendRows(this.gpu, I._indirectTexture, 0, this.grouped ? Math.ceil(this.T / I._indirectTexture.image.width) : I._indirectTexture.image.height); }
  }
}
