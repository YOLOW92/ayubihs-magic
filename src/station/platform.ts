// 高架站台：摆 plan.json 里 g 为 platform 的件和两座藏车的跨线楼；发车标的字（一张画布，内容变了才重画）、
// 车门上方关门时闪的红灯、来车时柱上闪的黄灯，三样合成一个网格、一次绘制。
import * as THREE from 'three';
import type { Ctx, V3 } from '../core/contracts';
import { powerGLSL, sharedUniforms } from '../city/power';
import type { Train } from './train';
interface Place { a: string; p: number[]; yaw: number; g: string; car?: number }
export interface Plan { place: Place[]; rail: { x: number; y: number; portalS: number[]; portalN: number[] } }
const REST = -1, START = 18 * 3600 + 42 * 60, W = 1024, H = 640;
interface View { insts: { id: number; base: number; pose: Float64Array; L: { json: { pieces: { p: string }[] } } }[]; owner: Int32Array; rest: Float64Array }
const hm = (t: number) => { const s = START + t; return `${String(Math.floor(s / 3600) % 24).padStart(2, '0')}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}`; };
export function create(ctx: Ctx, plan: Plan, train: () => Train | null): { init(): Promise<void>; update(): void; ids: Map<string, number[]> } {
  const ids = new Map<string, number[]>(), /** q 起头的 n 个顶点跟着块 p（或第 car 节车）亮灭 */ boards: { p: number; car: number; q: number; n: number; k: number; on: boolean }[] = [], uL = { value: new THREE.Vector4() }, tp = new THREE.Vector3(), tq = new THREE.Quaternion(); let view: View | null = null, tex: THREE.CanvasTexture | null = null, g: CanvasRenderingContext2D | null = null, live: THREE.BufferAttribute | null = null, key = '', tick = 0;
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
      /** 一片四边形：中心、横半轴、竖半高；k 0 发车标 1 车门红灯 2 柱上黄灯 3 前照灯 4 尾灯。顶点的 on：0 不画，1 + k 画。站房的发车屏也用这份材质，只有 0 和 1 */
      const quad = (x: number, y: number, z: number, hx: number, hz: number, hy: number, k: number, v0 = 0, dv = 1) => { const n = pos.length / 3; for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { pos.push(x + u * hx, y + v * hy, z + u * hz); uv.push((u + 1) / 2, v0 + dv * (v + 1) / 2); on.push(k + 1); } ix.push(n, n + 1, n + 2, n, n + 2, n + 3); };
      for (const a of ['st_via', 'st_via_s', 'st_end']) for (const id of ids.get(a) ?? []) V.insts[id].L.json.pieces.forEach((q, i) => {
        const p = V.insts[id].base + i, x = V.rest[p * 7], y = V.rest[p * 7 + 1], z = V.rest[p * 7 + 2], q0 = pos.length / 3;
        if (q.p.startsWith('board_')) for (const s of [1, -1]) quad(x, y - 0.285, z + s * 0.0945, s * 0.82, 0, 0.236, 0, q.p === 'board_w' ? 0.5 : 0, 0.5);
        else if (q.p === 'post') for (const s of [1, -1]) quad(x, 10.62, z + s * 0.115, s * 0.075, 0, 0.075, 2); else return;
        boards.push({ p, car: -1, q: q0, n: pos.length / 3 - q0, k: q.p === 'post' ? 2 : 0, on: true });
      });
      for (const q of plan.place) if (q.g === 'train') { const q0 = pos.length / 3; for (const dz of [-7.4, -2.47, 2.47, 7.4]) quad(plan.rail.x - 1.421, plan.rail.y + 3.095, q.p[2] + dz, 0, 0.075, 0.03, 1); boards.push({ p: -1, car: q.car ?? 0, q: q0, n: 16, k: 1, on: true }); }
      // 头车的两盏前照灯、末车的两盏尾灯：资产上的灯罩太小太暗，来车时远远看不见，这里各盖一片亮的
      { const L = plan.place.filter(q => q.g === 'train').sort((a, b) => a.p[2] - b.p[2]); if (L.length) for (const [c, s, dx, k] of [[L[0], -1, 0.82, 3], [L[L.length - 1], 1, 1.02, 4]] as const) { const q0 = pos.length / 3; for (const sx of [-1, 1]) quad(plan.rail.x + sx * dx, plan.rail.y + 1.38, c.p[2] + s * 9.89, s * (k === 3 ? 0.11 : 0.07), 0, k === 3 ? 0.11 : 0.07, k); boards.push({ p: -1, car: c.car ?? 0, q: q0, n: 8, k, on: true }); } }
      const c = document.createElement('canvas'); c.width = W; c.height = H; g = c.getContext('2d')!; tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
      const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); G.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); G.setAttribute('on', live = new THREE.Float32BufferAttribute(on, 1)); G.setIndex(ix);
      const m = new THREE.ShaderMaterial({ uniforms: { ...sharedUniforms, tBoard: { value: tex }, uL }, vertexShader: 'attribute float on; uniform vec4 uL; varying vec3 u; varying vec3 w; void main(){ u=vec3(uv,max(on-1.,0.)); w=position; if(abs(u.z-1.)<.5||u.z>2.5) w.z-=uL.x; float k=u.z<.5||u.z>2.5?1.:u.z<1.5?uL.y:uL.z; gl_Position=projectionMatrix*viewMatrix*vec4(w,1.)*step(.5,on)*step(.001,k); }',
        fragmentShader: powerGLSL + 'uniform sampler2D tBoard; uniform vec4 uL; varying vec3 u; varying vec3 w; void main(){ if(u.z>.5){ vec2 d=(u.xy-.5)*2.; float r=u.z>1.5?smoothstep(1.,.75,length(d)):1.; if(r<.02) discard; gl_FragColor=vec4((u.z>3.5?vec3(2.6,.10,.05):u.z>2.5?vec3(9.,8.3,7.):u.z>1.5?vec3(3.4,1.5,.1):vec3(4.2,.18,.1))*r*3.*powerAt(w),1.); return; } vec2 g=u.xy*vec2(256.,160.), f=fract(g)-.5; float px=max(fwidth(g.x),fwidth(g.y)), d=mix(smoothstep(.5,.28,length(f))*1.75,1.,smoothstep(.25,.9,px)); vec3 c=texture2D(tBoard,u.xy).rgb; gl_FragColor=vec4((c*c*d*5.+.004)*powerAt(w),1.); }' });
      const mesh = new THREE.Mesh(G, m); mesh.name = 'station-boards'; mesh.frustumCulled = false; mesh.castShadow = false; ctx.render.scene.add(mesh); show();
    },
    update() {
      if (!view) return; tick++; const t = train(), s = t?.state, now = ctx.time.now; if (tick % 6 === 0 || ctx.time.rewinding) for (const b of boards) { const on = b.car < 0 ? view.owner[b.p] === REST : !!t && !t.off(b.car) && (b.k < 3 || t.pose(b.car, tp, tq)); if (on === b.on) continue; b.on = on; for (let i = 0; i < b.n; i++) live!.setX(b.q + i, on ? b.k + 1 : 0); live!.needsUpdate = true; }
      // 关门前后门上红灯闪；来车、发车时柱上黄灯两下一闪。都只看 now
      const near = !!s && s.live && !s.wreck && (s.s < 0 && s.arr - now < 22 || now >= s.chime && now < s.dep + 6 && Math.abs(s.s) < 20); uL.value.set(s?.s ?? 0, s && !s.wreck && now >= s.shut - 1 && now < s.shut + 4 && (now * 3 % 1) < 0.55 ? 1 : 0, near && (now * 1.7 % 1) < 0.5 ? 1 : 0, 0);
      if (tick % 5 === 0) show();
    },
  };
  function show() {
    const t = train(), now = ctx.time.now, s = t?.state; const bad = !s || s.wreck || s.dark, dock = !!s && Math.abs(s.s) < 0.05, dep = s ? s.dep : 0, mode = !s ? 'none' : bad ? 'bad' : !s.live ? 'park' : dock ? (now >= s.chime ? 'leave' : 'dock') : s.s < 0 && s.arr - now < 22 ? 'come' : 'wait', clock = hm(now), k = `${mode}|${mode === 'park' ? '' : hm(dep)}|${clock}`; if (k === key || !g) return; key = k;
    const line = mode === 'bad' ? '運転見合わせ' : mode === 'park' ? 'この電車は 停車中です' : mode === 'leave' ? '発車します ドアにご注意ください' : mode === 'dock' ? '停車中 月見台 方面' : mode === 'come' ? '電車がまいります' : 'つぎの電車 4両 黄色い線の内側へ';
    paint(['各停', '月見台', mode === 'bad' || mode === 'park' ? '--:--' : hm(dep), line], ['各停', '東桜木', '--:--', '線路点検のため 運転見合わせ'], mode === 'bad' || mode === 'come' || mode === 'leave');
  }
}
