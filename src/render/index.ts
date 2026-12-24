import * as THREE from 'three';
import type { Ctx, Render } from '../core/contracts';
// 占位实现，等渲染模块替换
export function create(_: Ctx): Render {
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' }), scene = new THREE.Scene(), fxScene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1500); renderer.info.autoReset = false;
  const fit = () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); };
  document.getElementById('app')!.append(renderer.domElement); addEventListener('resize', fit); fit();
  scene.background = new THREE.Color(0x3a4655); scene.add(new THREE.HemisphereLight(0x9fb4d0, 0x40362c, 2.2)); const d = new THREE.DirectionalLight(0xffc79a, 1.5); d.position.set(-40, 30, 10); scene.add(d);
  const mats = { opaque: new THREE.MeshStandardMaterial({ color: 0x8d8a84, roughness: 0.85 }), glass: new THREE.MeshStandardMaterial({ color: 0x6f8794, roughness: 0.1, metalness: 0.6 }) };
  return { name: 'render', renderer, scene, fxScene, camera, depth: { texture: null, near: 0.1, far: 1500 }, distort() {}, decal() {}, cityMaterial: k => mats[k], setPower() {},
    late() { const c = (window as never as { __game: { cam: null | { pos: [number, number, number]; look: [number, number, number]; fov?: number } } }).__game.cam; if (c) { camera.position.set(...c.pos); camera.lookAt(...c.look); if (c.fov && c.fov !== camera.fov) { camera.fov = c.fov; camera.updateProjectionMatrix(); } } },
    render() { renderer.info.reset(); renderer.render(scene, camera); renderer.autoClear = false; renderer.render(fxScene, camera); renderer.autoClear = true; } };
}
