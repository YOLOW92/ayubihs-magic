// 直接把数据贴图里变过的整行传给显卡。three 自带的按行更新是一行一次调用、前后还要改几个解包参数，几百块碎块一动就是几百次；
// 这里把挨着的行并成一块一次传完。贴图第一次用之前还没有显卡句柄，那时退回 needsUpdate。
import * as THREE from 'three';
export function sendRows(r: THREE.WebGLRenderer | null, t: THREE.DataTexture, y: number, n: number) {
  const h = r && (r.properties.get(t) as { __webglTexture?: WebGLTexture; __version?: number }); if (!r || !h?.__webglTexture || h.__version !== t.version) { t.needsUpdate = true; return false; }
  const g = r.getContext() as WebGL2RenderingContext, w = t.image.width, f = t.format === THREE.RGBAFormat, d = t.image.data as unknown as Float32Array; n = Math.min(n, t.image.height - y); if (n <= 0) return true;
  r.state.bindTexture(g.TEXTURE_2D, h.__webglTexture, g.TEXTURE0); r.state.activeTexture(g.TEXTURE0); g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, false); g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); g.pixelStorei(g.UNPACK_ALIGNMENT, 4); g.pixelStorei(g.UNPACK_ROW_LENGTH, 0); g.pixelStorei(g.UNPACK_SKIP_ROWS, 0); g.pixelStorei(g.UNPACK_SKIP_PIXELS, 0);
  g.texSubImage2D(g.TEXTURE_2D, 0, 0, y, w, n, f ? g.RGBA : g.RED_INTEGER, f ? g.FLOAT : g.UNSIGNED_INT, d, y * w * (f ? 4 : 1)); return true;
}
/** 记着哪些行脏了，一次传完。隔一两行的也并进来，多传几行比多调一次便宜 */
export class Rows {
  private on: Uint8Array; private lo = 1e9; private hi = -1; constructor(private t: THREE.DataTexture, /** 一行放几个实例 */ private per: number) { this.on = new Uint8Array(t.image.height + 1); }
  mark(s: number) { const r = (s / this.per) | 0; this.on[r] = 1; if (r < this.lo) this.lo = r; if (r > this.hi) this.hi = r; }
  flush(r: THREE.WebGLRenderer | null) {
    if (this.hi < 0) return; const on = this.on, hi = this.hi; for (let y = this.lo; y <= hi;) { let e = y + 1, gap = 0, last = y; while (e <= hi && gap < 3) { if (on[e]) { last = e; gap = 0; } else gap++; e++; } if (!sendRows(r, this.t, y, last - y + 1)) break; y = last + 1; while (y <= hi && !on[y]) y++; }
    on.fill(0, this.lo, hi + 1); this.lo = 1e9; this.hi = -1;
  }
}
