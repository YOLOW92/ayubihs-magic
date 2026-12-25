// 陨石本体：不规则岩块，裂纹里透出余热，前脸烧得发亮。画在主场景，跟着 meteorTrail 走。
import * as THREE from 'three';
import { patchStandard } from '../render';
import { U } from '../render/shared';
export class Rock {
  readonly mesh: THREE.Mesh; readonly u = { uDir: { value: new THREE.Vector3(0, -1, 0) }, uHeat: { value: 1 } };
  constructor() {
    const g = new THREE.IcosahedronGeometry(1, 5), p = g.attributes.position as THREE.BufferAttribute, v = new THREE.Vector3(), c: THREE.Vector3[] = []; let s = 7; const R = () => (s = s * 16807 % 2147483647) / 2147483647;
    // 用十几个平面削出棱面，再加细起伏
    for (let i = 0; i < 15; i++) c.push(new THREE.Vector3(R() - .5, R() - .5, R() - .5).normalize());
    const d = c.map(() => .68 + .26 * R()), n = (x: number, y: number, z: number) => Math.sin(x * 5.1 + Math.sin(y * 4.3)) * Math.sin(y * 6.7 + Math.sin(z * 5.9)) * Math.sin(z * 4.9 + Math.sin(x * 7.3));
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); let r = 1.05; for (let k = 0; k < c.length; k++) { const q = v.dot(c[k]); if (q > .05) r = Math.min(r, d[k] / q); } r += n(v.x * 1.3, v.y * 1.3, v.z * 1.3) * .06 + n(v.x * 4, v.y * 4, v.z * 4) * .025; p.setXYZ(i, v.x * r, v.y * r, v.z * r); } g.computeVertexNormals(); { const N = g.attributes.normal as THREE.BufferAttribute, m = new Map<string, THREE.Vector3>(), key = (i: number) => `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`; for (let i = 0; i < p.count; i++) { const k = key(i), a = m.get(k) ?? new THREE.Vector3(); a.add(v.fromBufferAttribute(N, i)); m.set(k, a); } const q = new THREE.Vector3(); for (let i = 0; i < p.count; i++) { q.copy(m.get(key(i))!).normalize().lerp(v.fromBufferAttribute(N, i), .3).normalize(); N.setXYZ(i, q.x, q.y, q.z); } } // 棱留一点，别的磨圆
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .92 }); m.name = 'fx-rock';
    m.onBeforeCompile = s => { patchStandard(s as never); Object.assign(s.uniforms, this.u, { tNoise: U.tNoise }); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vO, vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvO = position; vW = normalize(mat3(modelMatrix) * (normalize(position) * .8 + normal * .35)); /* 迎风面按外形算，不按三角面，不然一格一格的 */');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vO, vW; uniform vec3 uDir; uniform float uHeat; uniform sampler2D tNoise;\nvec4 tri(vec3 p) { vec3 w = pow(abs(normalize(vO)), vec3(4.)); w /= w.x + w.y + w.z; return texture2D(tNoise, p.yz) * w.x + texture2D(tNoise, p.zx) * w.y + texture2D(tNoise, p.xy) * w.z; }')
        .replace('#include <color_fragment>', '#include <color_fragment>\nvec4 n0 = tri(vO * .35), n9 = tri(vO * 1.4 + .3); diffuseColor.rgb = mix(vec3(.030, .026, .023), vec3(.07, .06, .052), n0.r) * (.6 + .8 * n9.g);')
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(normal + (tri(vO * 2.3 + .7).rgb - .5) * .75 + (n9.rgb - .5) * .5);')
        // 迎风的前脸整片烧到发白，往后退成橙、暗红；背风面是黑石头，只有细裂缝里透着火
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n{ float lead = smoothstep(-.05, 1., dot(vW, uDir) + (n0.r - .5) * .5), cr = smoothstep(.80, .97, n0.b + (n9.b - .5) * .16) * (.45 + .55 * lead), h = clamp(max(pow(lead, 1.7) * (.55 + .75 * n9.r), cr * .75), 0., 1.2) * uHeat; totalEmissiveRadiance += vec3(1., .16 + .42 * h, .02 + .34 * h * h) * h * h * 30.; }'); };
    this.mesh = new THREE.Mesh(g, m); this.mesh.visible = false; this.mesh.name = 'fx.rock'; this.mesh.castShadow = true; this.mesh.userData.reflect = true;
  }
}
