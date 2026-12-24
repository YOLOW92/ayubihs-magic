// 整个街区。?scene=city&view=crossing 直接到某个机位；机位表在 __game.views。&rig=1：渲染模块没就位时的临时黄昏光
import * as THREE from 'three';
import type { Ctx } from '../../core/contracts';
import { layout, placedList } from '../../city';
export default async function (ctx: Ctx, game: { cam: unknown; views?: unknown }) {
  game.views = layout.views; const v = layout.views[ctx.params.get('view') ?? 'crossing'] ?? layout.views.crossing; game.cam = { pos: v.pos, look: v.look, fov: v.fov }; ctx.player.enabled = false;
  (game as { cityPlaced?: unknown }).cityPlaced = placedList().map(p => ({ ...p, v: new THREE.Vector3() }));
  if (!ctx.params.has('rig')) return;
  const { scene, renderer } = ctx.render, sky = new THREE.Scene(), m = new THREE.ShaderMaterial({ side: THREE.BackSide, vertexShader: 'varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'varying vec3 d; void main(){ vec3 n=normalize(d); float w=pow(max(dot(n,normalize(vec3(-1.,.02,.25))),0.),5.)*exp(-max(n.y,0.)*5.); vec3 c=mix(vec3(.30,.36,.46),vec3(.075,.105,.17),smoothstep(0.,.55,n.y)); c+=vec3(1.5,.62,.24)*w; if(n.y<0.) c=vec3(.03); gl_FragColor=vec4(c*.75,1.); }' });
  sky.add(new THREE.Mesh(new THREE.SphereGeometry(900, 48, 24), m)); scene.children.filter(o => (o as THREE.Light).isLight).forEach(o => (o.visible = false));
  const cube = new THREE.WebGLCubeRenderTarget(512, { type: THREE.HalfFloatType }); new THREE.CubeCamera(1, 1000, cube).update(renderer, sky); const env = new THREE.PMREMGenerator(renderer).fromScene(sky, 0, 1, 1000).texture; scene.environment = env; scene.background = cube.texture;
  renderer.toneMapping = THREE.AgXToneMapping; renderer.toneMappingExposure = 1.7; scene.fog = new THREE.FogExp2(0x39424f, 0.0016);
}
