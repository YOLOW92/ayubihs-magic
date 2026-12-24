import * as THREE from 'three';
import type { Ctx, Destruction } from '../core/contracts';
export function create(_: Ctx): Destruction {
  return { name: 'destruction', spawn: async () => 0, damage() {}, addField: () => 0, updateField() {}, removeField() {}, launch: () => 0, bodyPos: () => false,
    raycast(o, d, max) { if (d.y >= 0) return null; const t = -o.y / d.y; return t > max ? null : { point: o.clone().addScaledVector(d, t), normal: new THREE.Vector3(0, 1, 0), distance: t, mat: 'asphalt', kind: 'ground', id: -1 }; },
    moveCapsule(p, d) { p.add(d); if (p.y < 0) p.y = 0; return { grounded: p.y <= 0 }; }, groundHeight: () => 0, nearbyBodies: () => [], settled: () => true, reset() {}, rewindDepth: 0 };
}
