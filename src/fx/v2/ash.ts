// 落灰：尘潮走过的地方，地上、车顶、雨棚、招牌顶留一层灰。一张 512 见方的俯视图（盖 240 米），值由尘头到没到、过去多久、离楼多远算出，倒流自动退。
// 渲染模块还没接 ashAt 之前，由这里在特效层最底下铺一遍：从深度反推每个点的位置和朝向，朝上的面盖灰。接上以后把 cover 关掉就行。
import * as THREE from 'three';
import { MARCH, OVER, SLICE, SPAN, ASH_GL, unit, type Dust } from './dust';
import type { Shared } from './types';

/** 给材质用：xz 处积了多少灰，0 到 1。tAsh 就是 Ash.map.texture */
export const ASH_AT = /* glsl */`uniform sampler2D tAsh; float ashAt(vec2 xz) { vec2 q = xz / ${SPAN}. + .5; return any(greaterThan(abs(q - .5), vec2(.495))) ? 0. : textureLod(tAsh, q, 0.).r; }`;
const vert = /* glsl */`precision highp float; precision highp int; precision highp sampler2D; in vec3 position; uniform mat4 viewMatrix, projectionMatrix; uniform vec3 uSunDir; out vec3 vD; flat out vec3 vZen, vMid; uniform sampler2D tSky; uniform vec2 uSkyR; uniform vec4 uFlash;
vec3 sky(vec3 d) { vec2 q = vec2(atan(d.z, d.x) * .15915494 + .5, 1. - asin(clamp(d.y, .004, 1.)) * .63661977); return exp2(uSkyR.x + textureLod(tSky, q, 7.).rgb * uSkyR.y); }
void main() { vec2 p = position.xy * 2. - 1.; gl_Position = vec4(p, 0., 1.); vD = (vec4((p + vec2(projectionMatrix[2][0], projectionMatrix[2][1])) / vec2(projectionMatrix[0][0], projectionMatrix[1][1]), -1., 0.) * viewMatrix).xyz; vZen = sky(vec3(0., 1., 0.)); vMid = vZen * .4 + (sky(normalize(vec3(uSunDir.x, .22, uSunDir.z))) + sky(normalize(vec3(-uSunDir.x, .22, -uSunDir.z)))) * .3; }`;
const frag = /* glsl */`${MARCH} uniform sampler2D tNoise; uniform float uWet; uniform vec4 uPl; ${SLICE}${ASH_AT}
void main() { ivec2 S = textureSize(tDepth, 0), px = ivec2(gl_FragCoord.xy / uRes * vec2(S)); float z = texelFetch(tDepth, px, 0).r; if (z > 95.) discard; vec3 P = cameraPosition + vD * z; if (P.y > 13. || max(abs(P.x), abs(P.z)) > 118.) discard; float a = ashAt(P.xz); if (a < .01) discard;
  // 朝向：左右、上下各挑深度差小的那一边，物体边上才不会算歪
  vec3 dx = dFdx(vD), dy = dFdy(vD); vec4 n4 = vec4(texelFetch(tDepth, px + ivec2(1, 0), 0).r, texelFetch(tDepth, px - ivec2(1, 0), 0).r, texelFetch(tDepth, px + ivec2(0, 1), 0).r, texelFetch(tDepth, px - ivec2(0, 1), 0).r); vec3 X = abs(n4.x - z) < abs(n4.y - z) ? (vD + dx) * n4.x - vD * z : vD * z - (vD - dx) * n4.y, Y = abs(n4.z - z) < abs(n4.w - z) ? (vD + dy) * n4.z - vD * z : vD * z - (vD - dy) * n4.w; vec3 n = normalize(cross(X, Y)); if (n.y < 0.) n = -n;
  float up = smoothstep(.45, .85, n.y); if (up <= 0.) discard; bool low = P.y < .35; vec2 w = P.xz + n.xz * P.y; float g = textureLod(tNoise, w * .11, 0.).r * .55 + textureLod(tNoise, w * .47, 0.).g * .3 + textureLod(tNoise, w * 2.3, 0.).b * .15;
  // 灰厚的地方连成片，薄的地方只剩斑；湿路面上化成深色的泥浆，不发白
  float k = a * mix(smoothstep(.18, .80, g + a * .22), 1., a * a * .7) * up * smoothstep(13., 7., P.y), wet = low ? uWet : uWet * .25; k *= mix(.72, .50, wet) * smoothstep(95., 60., z) * smoothstep(.45, .75, length(P.xz - uPl.xz) + max(P.y - 2.1, 0.)); if (k < .01) discard; vec3 al = mix(vec3(.25, .238, .22), vec3(.105, .099, .090), wet) * (.7 + .6 * g); vec4 li = litAt(P.xz / ${SPAN}. + .5, P.y + .5); vec3 L = (vZen * .7 + vMid * .3) * li.a * (.5 + .5 * n.y) + li.rgb * .16; if (uFlash.w > .01) L += vec3(.72, .82, 1.) * uFlash.w * 3. * li.a;
  o = fogged(al * L * k, k, P); }`;
const mapV = /* glsl */`precision highp float; precision highp int; in vec3 position; out vec2 vP; void main() { vP = (position.xy - .5) * ${SPAN}.; gl_Position = vec4(position.xy * 2. - 1., 0., 1.); }`;

export class Ash {
  readonly map = new THREE.WebGLRenderTarget(512, 512, { type: THREE.UnsignedByteType, format: THREE.RedFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false }); readonly mesh: THREE.Mesh; /** 渲染那边接上 ashAt 以后关掉 */ cover = true; on = false; private sc = new THREE.Scene(); private cam = new THREE.Camera(); private was = -1; private u;
  constructor(private S: Shared, private D: Dust, wet: number) {
    const m = new THREE.Mesh(unit(), new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: mapV, fragmentShader: ASH_GL, uniforms: D.mu, depthTest: false, depthWrite: false, blending: THREE.NoBlending, side: THREE.DoubleSide })); m.frustumCulled = false; this.sc.add(m); this.u = { ...D.u, tNoise: S.u.tNoise, tAsh: { value: this.map.texture }, uWet: { value: wet } };
    this.mesh = new THREE.Mesh(unit(), new THREE.RawShaderMaterial({ ...OVER, vertexShader: vert, fragmentShader: frag, uniforms: this.u })); this.mesh.frustumCulled = false; this.mesh.renderOrder = 1; this.mesh.visible = false; this.mesh.layers.set(2); this.mesh.name = 'fx2.ash'; // 第 2 层只有主相机看得见，倒影那一趟不画
    this.mesh.onBeforeRender = (r, _s, _c, _g, q) => { const t = r.getRenderTarget(); (D.u.uRes.value as THREE.Vector2).set(t ? t.width : r.domElement.width, t ? t.height : r.domElement.height); (q as THREE.RawShaderMaterial).uniformsNeedUpdate = true; };
  }
  warm() { const r = this.S.ctx.render.renderer, w = r.getRenderTarget(); r.setRenderTarget(this.map); r.render(this.sc, this.cam); r.setRenderTarget(w); }
  /** 尘潮还在走的时候隔四帧重画一次；停了就不动 */
  late(now: number, frame: number) { let act = 0; this.on = false; for (const s of this.D.surges) if (s.field && now > s.born + .3 && now < s.dead) { this.on = true; act = Math.max(act, s.born + 24 - now); } this.mesh.visible = this.on && this.cover; if (!this.on || (Math.abs(now - this.was) < .06 && this.was >= 0) || (frame % 4 && Math.abs(now - this.was) < .5) || (act <= 0 && Math.abs(now - this.was) < 6 && this.was >= 0 && now >= this.was)) return; this.was = now; const r = this.S.ctx.render.renderer, w = r.getRenderTarget(); r.setRenderTarget(this.map); r.render(this.sc, this.cam); r.setRenderTarget(w); }
}
