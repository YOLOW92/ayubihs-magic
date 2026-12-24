// 全城材质共用的那批 uniform（灯、贴花、天穹、贴图数组……三十多个）一趟画面里不会变，可 three 每换一次材质都要把它们全部重传、贴图全部重绑。
// 这里给共用的贴图留固定的高位贴图单元，给每个程序记住"这一趟已经传过"，同一趟里再遇到就直接跳过。
// 认的是值本身：某个材质用自己的对象顶替了同名 uniform，照旧单独传，不会串。
import * as THREE from 'three';
import { U } from './shared';

interface Uni { id: string; type: number; setValue(gl: WebGL2RenderingContext, v: unknown, t: Tex): void; shared?: boolean }
interface Tex { allocateTextureUnit(): number; setTexture2D(t: THREE.Texture, u: number): void; setTexture2DArray(t: THREE.Texture, u: number): void }
interface Prog { getUniforms(): { seq: Uni[] } }
let stamp = 1, known = 0, top = 0; const units = new Map<string, number>(), wrapped = new WeakSet<object>();
/** 共用 uniform 的值变过了（换一趟画面、换反射图、换时刻）就调一次，之后每个程序会重传一遍 */
export const touch = () => { stamp++; };
export function shareUniforms(r: THREE.WebGLRenderer) {
  const list = r.info.programs as unknown as Prog[]; if (list.length === known) return; known = list.length;
  const gl = r.getContext() as WebGL2RenderingContext, state = r.state, P = r.properties; top ||= gl.getParameter(gl.MAX_COMBINED_TEXTURE_IMAGE_UNITS) as number; const free = top - gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS) >= 24; // 高位单元不够的显卡只跳数值，不动贴图
  for (const p of list) {
    if (wrapped.has(p)) continue; wrapped.add(p);
    for (const u of p.getUniforms().seq) {
      if (!(u.id in U) || u.shared) continue; const arr = u.type === gl.SAMPLER_2D_ARRAY, tex = arr || u.type === gl.SAMPLER_2D || u.type === gl.UNSIGNED_INT_SAMPLER_2D, raw = u.setValue; let at = 0, was: unknown = NaN; u.shared = true;
      if (!tex) { u.setValue = (g, v, t) => { if (at === stamp && was === v) return; at = stamp; was = v; raw.call(u, g, v, t); }; continue; }
      if (!free) continue; let unit = units.get(u.id); if (unit === undefined) units.set(u.id, unit = top - 1 - units.size); const slot = gl.TEXTURE0 + unit, kind = arr ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D, mine = { allocateTextureUnit: () => unit!, setTexture2D: (_t: THREE.Texture, _u: number) => { }, setTexture2DArray: (_t: THREE.Texture, _u: number) => { } }; let real: Tex | null = null, h: WebGLTexture | null = null;
      u.setValue = (g, v, t) => {
        if (at === stamp && was === v && h) { state.bindTexture(kind, h, slot); return; } // 多半已经绑着，只是比一下
        if (real !== t) { real = t; mine.setTexture2D = t.setTexture2D.bind(t); mine.setTexture2DArray = t.setTexture2DArray.bind(t); }
        at = stamp; was = v; raw.call(u, g, v, mine); const x = v as (THREE.Texture & { sourceTexture?: WebGLTexture }) | null; h = x ? (P.get(x) as { __webglTexture?: WebGLTexture }).__webglTexture ?? x.sourceTexture ?? null : null;
      };
    }
  }
}
