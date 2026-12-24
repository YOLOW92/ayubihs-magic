import * as THREE from 'three';
import type { Ctx, Player } from '../core/contracts';
export function create(ctx: Ctx): Player {
  const pos = new THREE.Vector3(0, 0, 40), dir = new THREE.Vector3();
  return { name: 'player', pos, yaw: 0, pitch: -0.05, enabled: true, pose() {}, hand: o => o.copy(pos).setY(pos.y + 1.4),
    aim(max = 200) { const c = ctx.render.camera; c.getWorldDirection(dir); const h = ctx.destruction.raycast(c.position, dir, max); return { point: h ? h.point : c.position.clone().addScaledVector(dir, max), normal: h ? h.normal : new THREE.Vector3(0, 1, 0), hit: h }; },
    update() { const c = ctx.render.camera, i = ctx.input; this.yaw -= i.mouse.dx * 0.0022; this.pitch = Math.max(-1.3, Math.min(1.2, this.pitch - i.mouse.dy * 0.0022)); const s = 7 * ctx.time.realDt, f = (i.down('KeyW') ? 1 : 0) - (i.down('KeyS') ? 1 : 0), r = (i.down('KeyD') ? 1 : 0) - (i.down('KeyA') ? 1 : 0); pos.x += (-Math.sin(this.yaw) * f + Math.cos(this.yaw) * r) * s; pos.z += (-Math.cos(this.yaw) * f - Math.sin(this.yaw) * r) * s; c.position.set(pos.x, pos.y + 1.8, pos.z); c.rotation.set(this.pitch, this.yaw, 0, 'YXZ'); } };
}
