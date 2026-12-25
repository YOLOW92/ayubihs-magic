// 高架站台：摆 plan.json 里 g 为 platform 的件和两座藏车的跨线楼；发车标的字（一张画布、一次绘制，内容变了才重画）。
import * as THREE from 'three';
import type { Ctx, V3 } from '../core/contracts';
import { powerGLSL, sharedUniforms } from '../city/power';
import type { Train } from './train';
interface Place { a: string; p: number[]; yaw: number; g: string }
export interface Plan { place: Place[]; rail: { x: number; portalS: number[]; portalN: number[] } }
const REST = -1, START = 18 * 3600 + 42 * 60, W = 1024, H = 640;
interface View { insts: { id: number; base: number; pose: Float64Array; L: { json: { pieces: { p: string }[] } } }[]; owner: Int32Array; rest: Float64Array }
const hm = (t: number) => { const s = START + t; return `${String(Math.floor(s / 3600) % 24).padStart(2, '0')}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}`; };
export function create(ctx: Ctx, plan: Plan, train: () => Train | null): { init(): Promise<void>; update(): void; ids: Map<string, number[]> } {
  const ids = new Map<string, number[]>(), boards: { p: number; q: number; on: boolean }[] = []; let view: View | null = null, tex: THREE.CanvasTexture | null = null, g: CanvasRenderingContext2D | null = null, live: THREE.BufferAttribute | null = null, key = '', tick = 0;
  /** 两行：上半 1 番线，下半 2 番线 */
  function paint(a: string[], b: string[], warn: boolean) {
    const c = g!; c.fillStyle = '#050607'; c.fillRect(0, 0, W, H); [a, b].forEach((L, k) => {
      const y = k * H / 2, col = k ? '#e8862e' : '#38c172'; c.fillStyle = col; c.fillRect(18, y + 26, 118, 118); c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = '700 104px "Noto Sans CJK JP","Noto Sans JP","Hiragino Sans","Yu Gothic",sans-serif'; c.fillText(String(k + 1), 77, y + 90);
      c.textAlign = 'left'; const line = (i: number, t: string, f: string, x: number, w: number) => { c.fillStyle = f; c.font = '700 88px "Noto Sans CJK JP","Noto Sans JP","Hiragino Sans","Yu Gothic",sans-serif'; c.fillText(t, x, y + 90 + i * 142, w); };
      line(0, L[0], '#ffb52e', 162, 200); line(0, L[1], '#ffb52e', 384, 360); line(0, L[2], '#7dff9a', 770, 236); line(1, L[3], warn || k ? '#ff6a4a' : '#ffb52e', 26, 972);
    }); tex!.needsUpdate = true;
  }
  return {
    ids,
    async init() {
      const X = plan.rail.x + 1.9, far = [{ a: 'st_portal_s', p: [X, 0, plan.rail.portalS[0]], yaw: Math.PI }, { a: 'st_portal_n', p: [X, 0, plan.rail.portalN[1]], yaw: 0 }];
      await Promise.all([...plan.place.filter(q => q.g === 'platform').map(q => ({ ...q, fixed: false })), ...far.map(q => ({ ...q, fixed: true }))].map(async q => { const id = await ctx.destruction.spawn((q.a.startsWith('st_') ? '../station/' : '') + q.a, q.p as V3, q.yaw, q.fixed ? { static: true } : undefined); (ids.get(q.a) ?? ids.set(q.a, []).get(q.a)!).push(id); }));
      view = (window as unknown as { __destr?: { view: View } }).__destr?.view ?? null; if (!view) return; const V = view, pos: number[] = [], uv: number[] = [], on: number[] = [], ix: number[] = [];
      for (const a of ['st_via', 'st_via_s']) for (const id of ids.get(a) ?? []) V.insts[id].L.json.pieces.forEach((q, i) => {
        if (!q.p.startsWith('board_')) return; const p = V.insts[id].base + i, x = V.rest[p * 7], y = V.rest[p * 7 + 1] - 0.545 + 0.26, z = V.rest[p * 7 + 2], v1 = q.p === 'board_w' ? 1 : 0.5; boards.push({ p, q: pos.length / 3, on: true });
        for (const s of [1, -1]) { const n = pos.length / 3; for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { pos.push(x + s * u * 0.82, y + v * 0.236, z + s * 0.0945); uv.push((u + 1) / 2, v1 - 0.5 + (v + 1) / 4); on.push(1); } ix.push(n, n + 1, n + 2, n, n + 2, n + 3); }
      });
      const c = document.createElement('canvas'); c.width = W; c.height = H; g = c.getContext('2d')!; tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
      const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); G.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); G.setAttribute('on', live = new THREE.Float32BufferAttribute(on, 1)); G.setIndex(ix);
      const m = new THREE.ShaderMaterial({ uniforms: { ...sharedUniforms, tBoard: { value: tex } }, vertexShader: 'attribute float on; varying vec2 u; varying vec3 w; void main(){ u=uv; w=position; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.)*on; }',
        fragmentShader: powerGLSL + 'uniform sampler2D tBoard; varying vec2 u; varying vec3 w; void main(){ vec2 g=u*vec2(256.,160.), f=fract(g)-.5; float px=max(fwidth(g.x),fwidth(g.y)), d=mix(smoothstep(.5,.28,length(f))*1.75,1.,smoothstep(.25,.9,px)); vec3 c=texture2D(tBoard,u).rgb; gl_FragColor=vec4((c*c*d*5.+.004)*powerAt(w),1.); }' });
      const mesh = new THREE.Mesh(G, m); mesh.name = 'station-boards'; mesh.frustumCulled = false; mesh.castShadow = false; ctx.render.scene.add(mesh); show();
    },
    update() {
      if (!view) return; tick++; if (tick % 6 === 0 || ctx.time.rewinding) for (const b of boards) { const on = view.owner[b.p] === REST; if (on === b.on) continue; b.on = on; for (let i = 0; i < 8; i++) live!.setX(b.q + i, on ? 1 : 0); live!.needsUpdate = true; }
      if (tick % 5 === 0) show();
    },
  };
  function show() {
    const t = train(), now = ctx.time.now, s = t?.state; const bad = !s || s.wreck || s.dark, dock = !!s && Math.abs(s.s) < 0.05, dep = s ? s.dep : 0, mode = !s ? 'none' : bad ? 'bad' : !s.live ? 'park' : dock ? (now >= s.chime ? 'leave' : 'dock') : s.s < 0 && s.arr - now < 22 ? 'come' : 'wait', clock = hm(now), k = `${mode}|${mode === 'park' ? '' : hm(dep)}|${clock}`; if (k === key || !g) return; key = k;
    const line = mode === 'bad' ? '運転見合わせ' : mode === 'park' ? 'この電車は 停車中です' : mode === 'leave' ? '発車します ドアにご注意ください' : mode === 'dock' ? '停車中 月見台 方面' : mode === 'come' ? '電車がまいります' : 'つぎの電車 4両 黄色い線の内側へ';
    paint(['各停', '月見台', mode === 'bad' || mode === 'park' ? '--:--' : hm(dep), line], ['各停', '東桜木', '--:--', '線路点検のため 運転見合わせ'], mode === 'bad' || mode === 'come' || mode === 'leave');
  }
}
