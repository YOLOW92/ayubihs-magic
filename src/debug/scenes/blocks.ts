import * as THREE from 'three';
import type { Ctx } from '../../core/contracts';
export default async function (ctx: Ctx) { const g = new THREE.Mesh(new THREE.PlaneGeometry(300, 300).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x24282c, roughness: 0.4 })); ctx.render.scene.add(g); for (let i = 0; i < 12; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(14, 24, 14), ctx.render.cityMaterial('opaque')); b.position.set((i % 4) * 26 - 40, 12, -20 - Math.floor(i / 4) * 26); ctx.render.scene.add(b); } }
