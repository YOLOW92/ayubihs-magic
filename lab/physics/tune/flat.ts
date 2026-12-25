// 定格跑法用的一层：和 ../engines/rapier.ts 的 RapierFlat 一样，只是 RAPIER 模块从外面传进来，参数按开关设。
import type { Flat, Options, ShapeDef } from '../core/flat';
import { timers } from '../engines/rapier';
import { knobs } from '#src/destruction/sim/knobs';
import { setParams } from '#src/destruction/sim/state';
const V = { x: 0, y: 0, z: 0 }, Q = { x: 0, y: 0, z: 0, w: 1 }, F = { x: 0, y: 0, z: 0 }, O = { x: 0, y: 0, z: 0 }, ID = { x: 0, y: 0, z: 0, w: 1 };
export class TuneFlat implements Flat {
  w: any; q: any; private B: any[] = []; private C: any[] = []; private of = new Map<number, number>(); private fb: number[] = []; private fc: number[] = []; private n = 0; sub: number;
  constructor(public name: string, private o: Options, private R: any) { this.q = new R.EventQueue(true); const w = this.w = new R.World({ x: 0, y: -9.81, z: 0 }), p = w.integrationParameters, x = o.extra; setParams(p); this.sub = +(x.sub ?? 1); if (x.timers) w.physicsPipeline.raw.set_profiler_enabled(true); }
  body(d: Parameters<Flat['body']>[0]) { const R = this.R; if (knobs.jit && d.dynamic && d.vel) { const v = Array.from(d.vel); for (let c = 0; c < 3; c++) { const r = Math.sin((this.B.length * 3 + c) * 12.9898 + knobs.jit * 78.233) * 43758.5453; v[c] += (r - Math.floor(r) - 0.5) * 0.004; } d = { ...d, vel: v }; } const p = d.pose, k = (d.dynamic ? R.RigidBodyDesc.dynamic() : R.RigidBodyDesc.fixed()).setTranslation(p[0], p[1], p[2]).setRotation({ x: p[3], y: p[4], z: p[5], w: p[6] }).setCanSleep(knobs.sleep === 1).setLinearDamping(d.linDamp).setAngularDamping(d.angDamp); if (d.vel && d.dynamic) k.setLinvel(d.vel[0], d.vel[1], d.vel[2]).setAngvel({ x: d.vel[3], y: d.vel[4], z: d.vel[5] }); if (d.ccd) k.setCcdEnabled(true); const i = this.fb.pop() ?? this.B.length; this.B[i] = this.w.createRigidBody(k); return i; }
  dropBody(i: number) { this.w.removeRigidBody(this.B[i]!); this.B[i] = null; this.fb.push(i); }
  setType(i: number, d: boolean) { const R = this.R; this.B[i]!.setBodyType(d ? R.RigidBodyType.Dynamic : R.RigidBodyType.Fixed, d); }
  setPose(i: number, p: ArrayLike<number>) { const b = this.B[i]!; b.setTranslation({ x: p[0], y: p[1], z: p[2] }, false); b.setRotation({ x: p[3], y: p[4], z: p[5], w: p[6] }, false); }
  setDamp(i: number, l: number, a: number) { this.B[i]!.setLinearDamping(l); this.B[i]!.setAngularDamping(a); } mass(i: number) { return this.B[i]!.mass(); }
  setVel(L: Int32Array, n: number, v: Float32Array) { for (let k = 0; k < n; k++) { const b = this.B[L[k]]!, i = L[k] * 6; V.x = v[i]; V.y = v[i + 1]; V.z = v[i + 2]; b.setLinvel(V, true); V.x = v[i + 3]; V.y = v[i + 4]; V.z = v[i + 5]; b.setAngvel(V, true); } }
  shape(d: ShapeDef): number {
    const R = this.R; if (d.kind === 3 && knobs.split) { const b = d.boxes!; let i = -1; for (let k = 0; k < b.length; k += 10) i = this.shape({ ...d, kind: 0, boxes: undefined, half: [b[k + 7], b[k + 8], b[k + 9]], local: b.subarray(k, k + 7) }); return i; }
    const D = R.ColliderDesc, h = d.half; let c: any = d.kind === 1 ? D.convexHull(d.pts!) : d.kind === 2 ? D.ball(h[0]) : null; if (d.kind === 3) { const b = d.boxes!, n = b.length / 10, I = Array.from({ length: n }, (_: unknown, i: number) => i * 10); c = D.compound(I.map(i => new R.Cuboid(b[i + 7], b[i + 8], b[i + 9])), I.map(i => ({ x: b[i], y: b[i + 1], z: b[i + 2] })), I.map(i => ({ x: b[i + 3], y: b[i + 4], z: b[i + 5], w: b[i + 6] }))); } c ??= D.cuboid(h[0], h[1], h[2]); const l = d.local;
    c.setTranslation(l[0], l[1], l[2]).setRotation({ x: l[3], y: l[4], z: l[5], w: l[6] }).setFriction(d.friction).setRestitution(d.restitution).setCollisionGroups(d.groups); if (d.mass > 0) c.setMassProperties(d.mass, O, { x: d.inertia[0], y: d.inertia[1], z: d.inertia[2] }, ID); if (d.report < Infinity) c.setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(d.report);
    const k = d.body < 0 ? this.w.createCollider(c) : this.w.createCollider(c, this.B[d.body]!), i = this.fc.pop() ?? this.C.length; this.C[i] = k; this.of.set(k.handle, i); return i;
  }
  dropShape(i: number) { const c = this.C[i]!; this.of.delete(c.handle); this.w.removeCollider(c, false); this.C[i] = null; this.fc.push(i); } setGroups(i: number, g: number) { this.C[i]!.setCollisionGroups(g); }
  step(h: number) { const w = this.w; for (let k = 0; k < this.sub; k++) { w.timestep = h / this.sub; if (knobs.fast) w.step(this.q); else w.physicsPipeline.step(w.gravity, w.integrationParameters, w.islands, w.broadPhase, w.narrowPhase, w.bodies, w.colliders, w.softBodies, w.impulseJoints, w.multibodyJoints, w.ccdSolver, this.q); } }
  read(L: Int32Array, n: number, P: Float64Array, v: Float32Array) { for (let k = 0; k < n; k++) { const b = this.B[L[k]]!, i = L[k] * 7, j = L[k] * 6; b.translation(V); P[i] = V.x; P[i + 1] = V.y; P[i + 2] = V.z; b.rotation(Q); P[i + 3] = Q.x; P[i + 4] = Q.y; P[i + 5] = Q.z; P[i + 6] = Q.w; b.linvel(V); v[j] = V.x; v[j + 1] = V.y; v[j + 2] = V.z; b.angvel(V); v[j + 3] = V.x; v[j + 4] = V.y; v[j + 5] = V.z; } }
  reports(cb: Parameters<Flat['reports']>[0]) { this.q.drainContactForceEvents((e: any) => { e.totalForce(F); cb(this.of.get(e.collider1())!, this.of.get(e.collider2())!, e.totalForceMagnitude(), F.x, F.y, F.z); }); }
  touching(s: number, cb: (o: number) => void) { const c = this.C[s]!; this.w.contactPairsWith(c, (o: any) => { let n = 0; this.w.contactPair(c, o, (m: any) => { n += m.numContacts(); }); if (n) cb(this.of.get(o.handle)!); }); }
  stats() { return timers(this.w); }
  free() { this.w.free(); this.q.free(); }
}
