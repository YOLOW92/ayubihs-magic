// 整个街区。?scene=city&view=crossing 直接到某个机位；机位表在 __game.views。&rig=1：渲染模块没就位时的临时黄昏光
import * as THREE from 'three';
import type { Ctx } from '../../core/contracts';
import { groundY, layout, placedList, powerAt } from '../../city';
export default async function (ctx: Ctx, game: { cam: unknown; views?: unknown }) {
  game.views = layout.views; const v = layout.views[ctx.params.get('view') ?? 'crossing'] ?? layout.views.crossing; game.cam = { pos: v.pos, look: v.look, fov: v.fov }; ctx.player.enabled = false;
  (game as { cityPlaced?: unknown }).cityPlaced = placedList().map(p => ({ ...p, v: new THREE.Vector3() }));
  (game as { city?: unknown }).city = { powerAt, groundY, wallCheck: () => wallCheck(ctx) };
  if (!ctx.params.has('rig')) return;
  const { scene, renderer } = ctx.render, sky = new THREE.Scene(), m = new THREE.ShaderMaterial({ side: THREE.BackSide, vertexShader: 'varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'varying vec3 d; void main(){ vec3 n=normalize(d); float w=pow(max(dot(n,normalize(vec3(-1.,.02,.25))),0.),5.)*exp(-max(n.y,0.)*5.); vec3 c=mix(vec3(.30,.36,.46),vec3(.075,.105,.17),smoothstep(0.,.55,n.y)); c+=vec3(1.5,.62,.24)*w; if(n.y<0.) c=vec3(.03); gl_FragColor=vec4(c*.75,1.); }' });
  sky.add(new THREE.Mesh(new THREE.SphereGeometry(900, 48, 24), m)); scene.children.filter(o => (o as THREE.Light).isLight).forEach(o => (o.visible = false));
  const cube = new THREE.WebGLCubeRenderTarget(512, { type: THREE.HalfFloatType }); new THREE.CubeCamera(1, 1000, cube).update(renderer, sky); const env = new THREE.PMREMGenerator(renderer).fromScene(sky, 0, 1, 1000).texture; scene.environment = env; scene.background = cube.texture;
  renderer.toneMapping = THREE.AgXToneMapping; renderer.toneMappingExposure = 1.7; scene.fog = new THREE.FogExp2(0x39424f, 0.0016);
}
/** 验收：沿每栋静态楼的外墙每 2 米从外面打一条水平射线，物理命中和看得见的墙相差超过 0.3 米就算错。返回数量和前几处 */
function wallCheck(ctx: Ctx) {
  const near = ctx.render.scene.getObjectByName('near')!, meshes = near.children.filter(o => o.visible && ((o as THREE.Mesh).material as THREE.Material).name === 'city-opaque') as THREE.Mesh[], Y = 3.72, seen = new Set<string>(), rc = new THREE.Raycaster(), o = new THREE.Vector3(), d = new THREE.Vector3(), bad: unknown[] = []; let n = 0, skip = 0;
  for (const m of meshes) {
    const P = m.geometry.getAttribute('position'), N = m.geometry.getAttribute('normal'), Lay = m.geometry.getAttribute('uv1');
    for (let i = 0; i < P.count; i += 4) { // 门头上沿那条墙带：3.2 到 3.95 米，竖直，长过 1 米
      const y0 = P.getY(i), y1 = P.getY(i + 2); if (Math.abs(N.getY(i)) > 0.1 || y0 > 3.3 || y1 < 3.9 || y1 > 4.2 || Lay.getX(i) > 8) continue; const ax = P.getX(i), az = P.getZ(i), bx = P.getX(i + 1), bz = P.getZ(i + 1), L = Math.hypot(bx - ax, bz - az); if (L < 1) continue;
      for (let t = Math.min(1, L / 2); t < L; t += 2) {
        const nx = N.getX(i), nz = N.getZ(i), l = Math.hypot(nx, nz), x = ax + (bx - ax) * t / L, z = az + (bz - az) * t / L; if (Math.max(Math.abs(x), Math.abs(z)) > 96) continue; const k = `${x.toFixed(1)},${z.toFixed(1)}`; if (seen.has(k)) continue; seen.add(k);
        // 从墙外 2.5 米往墙打；起点要在露天（往外看 2.5 米内没有别的墙）
        d.set(nx / l, 0, nz / l); o.set(x + d.x * 0.06, Y, z + d.z * 0.06); rc.set(o, d); rc.far = 2.6; if (rc.intersectObjects(meshes, false).some(q => q.face && (q.object as THREE.Mesh).geometry.getAttribute('uv1').getX(q.face.a) <= 8 && q.distance > 0.2)) { skip++; continue; }
        o.addScaledVector(d, 2.44); d.negate(); const h = ctx.destruction.raycast(o, d, 12); n++; const a = 2.5, b = h ? h.distance : 99; if (h && h.kind !== 'static') { skip++; continue; } // 前面有可破坏的东西
        if (Math.abs(a - b) > 0.3) bad.push([+x.toFixed(1), +z.toFixed(1), +a.toFixed(2), +b.toFixed(2)]);
      }
    }
  }
  return { rays: n, skip, bad: bad.length, list: bad.slice(0, 30) };
}
