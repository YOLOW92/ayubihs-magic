// 现状：Rapier 0.21 SIMD，参数和 src/destruction/sim/state.ts 的 newWorld 一致。
import RAPIER from '@dimforge/rapier3d-simd-compat';
import type { Engine, Flat, Options, ShapeDef } from '../core/flat';
const V = { x: 0, y: 0, z: 0 }, Q = { x: 0, y: 0, z: 0, w: 1 }, F = { x: 0, y: 0, z: 0 }, O = { x: 0, y: 0, z: 0 }, ID = { x: 0, y: 0, z: 0, w: 1 };
export class RapierFlat implements Flat {
  w: RAPIER.World; q = new RAPIER.EventQueue(true); private B: (RAPIER.RigidBody | null)[] = []; private C: (RAPIER.Collider | null)[] = []; private of = new Map<number, number>(); private fb: number[] = []; private fc: number[] = []; private n = 0; sub: number;
  constructor(public name: string, private o: Options) { const w = this.w = new RAPIER.World({ x: 0, y: -9.81, z: 0 }), p = w.integrationParameters, x = o.extra; p.contact_natural_frequency = +(x.freq ?? 22); p.maxCcdSubsteps = 1; if (x.iters) p.numSolverIterations = +x.iters; this.sub = +(x.sub ?? 1); if (x.timers) w.physicsPipeline.raw.set_profiler_enabled(true); }
  body(d: Parameters<Flat['body']>[0]) { const p = d.pose, k = (d.dynamic ? RAPIER.RigidBodyDesc.dynamic() : RAPIER.RigidBodyDesc.fixed()).setTranslation(p[0], p[1], p[2]).setRotation({ x: p[3], y: p[4], z: p[5], w: p[6] }).setCanSleep(this.o.sleep).setLinearDamping(d.linDamp).setAngularDamping(d.angDamp); if (d.vel && d.dynamic) k.setLinvel(d.vel[0], d.vel[1], d.vel[2]).setAngvel({ x: d.vel[3], y: d.vel[4], z: d.vel[5] }); if (d.ccd) k.setCcdEnabled(true); const i = this.fb.pop() ?? this.B.length; this.B[i] = this.w.createRigidBody(k); return i; }
  dropBody(i: number) { this.w.removeRigidBody(this.B[i]!); this.B[i] = null; this.fb.push(i); }
  setType(i: number, d: boolean) { this.B[i]!.setBodyType(d ? RAPIER.RigidBodyType.Dynamic : RAPIER.RigidBodyType.Fixed, d); }
  setPose(i: number, p: ArrayLike<number>) { const b = this.B[i]!; b.setTranslation({ x: p[0], y: p[1], z: p[2] }, false); b.setRotation({ x: p[3], y: p[4], z: p[5], w: p[6] }, false); }
  setDamp(i: number, l: number, a: number) { this.B[i]!.setLinearDamping(l); this.B[i]!.setAngularDamping(a); } mass(i: number) { return this.B[i]!.mass(); }
  setVel(L: Int32Array, n: number, v: Float32Array) { for (let k = 0; k < n; k++) { const b = this.B[L[k]]!, i = L[k] * 6; V.x = v[i]; V.y = v[i + 1]; V.z = v[i + 2]; b.setLinvel(V, true); V.x = v[i + 3]; V.y = v[i + 4]; V.z = v[i + 5]; b.setAngvel(V, true); } }
  shape(d: ShapeDef) {
    const D = RAPIER.ColliderDesc, h = d.half; let c: RAPIER.ColliderDesc | null = d.kind === 1 ? D.convexHull(d.pts!) : d.kind === 2 ? D.ball(h[0]) : null; if (d.kind === 3) { const b = d.boxes!, n = b.length / 10, I = Array.from({ length: n }, (_, i) => i * 10); c = D.compound(I.map(i => new RAPIER.Cuboid(b[i + 7], b[i + 8], b[i + 9])), I.map(i => ({ x: b[i], y: b[i + 1], z: b[i + 2] })), I.map(i => ({ x: b[i + 3], y: b[i + 4], z: b[i + 5], w: b[i + 6] }))); } c ??= D.cuboid(h[0], h[1], h[2]); const l = d.local;
    c.setTranslation(l[0], l[1], l[2]).setRotation({ x: l[3], y: l[4], z: l[5], w: l[6] }).setFriction(d.friction).setRestitution(d.restitution).setCollisionGroups(d.groups); if (d.mass > 0) c.setMassProperties(d.mass, O, { x: d.inertia[0], y: d.inertia[1], z: d.inertia[2] }, ID); if (d.report < Infinity) c.setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(d.report);
    const k = d.body < 0 ? this.w.createCollider(c) : this.w.createCollider(c, this.B[d.body]!), i = this.fc.pop() ?? this.C.length; this.C[i] = k; this.of.set(k.handle, i); return i;
  }
  dropShape(i: number) { const c = this.C[i]!; this.of.delete(c.handle); this.w.removeCollider(c, false); this.C[i] = null; this.fc.push(i); } setGroups(i: number, g: number) { this.C[i]!.setCollisionGroups(g); }
  step(h: number) { const w = this.w; for (let k = 0; k < this.sub; k++) { w.timestep = h / this.sub; if (this.n++ % 24 === 0) w.step(this.q); else w.physicsPipeline.step(w.gravity as RAPIER.Vector3, w.integrationParameters, w.islands, w.broadPhase, w.narrowPhase, w.bodies, w.colliders, w.softBodies, w.impulseJoints, w.multibodyJoints, w.ccdSolver, this.q); } }
  read(L: Int32Array, n: number, P: Float64Array, v: Float32Array) { for (let k = 0; k < n; k++) { const b = this.B[L[k]]!, i = L[k] * 7, j = L[k] * 6; b.translation(V); P[i] = V.x; P[i + 1] = V.y; P[i + 2] = V.z; b.rotation(Q); P[i + 3] = Q.x; P[i + 4] = Q.y; P[i + 5] = Q.z; P[i + 6] = Q.w; b.linvel(V); v[j] = V.x; v[j + 1] = V.y; v[j + 2] = V.z; b.angvel(V); v[j + 3] = V.x; v[j + 4] = V.y; v[j + 5] = V.z; } }
  reports(cb: Parameters<Flat['reports']>[0]) { this.q.drainContactForceEvents(e => { e.totalForce(F); cb(this.of.get(e.collider1())!, this.of.get(e.collider2())!, e.totalForceMagnitude(), F.x, F.y, F.z); }); }
  touching(s: number, cb: (o: number) => void) { const c = this.C[s]!; this.w.contactPairsWith(c, o => { let n = 0; this.w.contactPair(c, o, m => { n += m.numContacts(); }); if (n) cb(this.of.get(o.handle)!); }); }
  stats() { return timers(this.w); }
  free() { this.w.free(); this.q.free(); }
}
/** Rapier 自己的秒表（毫秒），要先开 profiler。island 是分组，assemble 是建约束，resolve 是迭代，writeback、update 是写回 */
export function timers(w: RAPIER.World): Record<string, number> { const r = w.physicsPipeline.raw; if (!r.is_profiler_enabled()) return {}; return { step: r.timing_step(), user: r.timing_user_changes(), detect: r.timing_collision_detection(), broad: r.timing_broad_phase(), narrow: r.timing_narrow_phase(), island: r.timing_island_construction(), solver: r.timing_solver(), assemble: r.timing_velocity_assembly(), resolve: r.timing_velocity_resolution(), update: r.timing_velocity_update(), writeback: r.timing_velocity_writeback(), ccd: r.timing_ccd() }; }
let up: Promise<void> | null = null; export const ready = () => (up ??= RAPIER.init());
export const rapier: Engine = { name: 'rapier', note: '现状，原样的 Rapier，整局跑法不经过 facade', async make(o) { await ready(); return () => new RapierFlat('rapier', o); }, async native() { await ready(); return RAPIER; } };
export const rapierFlat: Engine = { name: 'rapier-flat', note: '同一个 Rapier，但走统一接口。整局的结果应该和 rapier 逐位相同，用来验接口没写错', async make(o) { await ready(); return () => new RapierFlat('rapier-flat', o); } };
/** 参照答案：四分之一步长、更多迭代。慢，只用来判断别人偏了多少 */
export const reference: Engine = { name: 'reference', note: 'Rapier 每步切四小步、12 次迭代，当参照答案', async make(o) { await ready(); return () => new RapierFlat('reference', { ...o, extra: { sub: '4', iters: '12', ...o.extra } }); } };
export { RAPIER };
