// 自写解算器包成 sim/ 用到的那一小块 Rapier（类名、方法名都一样），所以断裂、停稳、倒流那些代码两种引擎共用一份。
// 位姿和速度直接读写 wasm 的内存，不另存一份；每步固定要走的路上不新建对象。
import type { Api, Pool } from './pool';
type V = { x: number; y: number; z: number }; type Q = V & { w: number };
class Cuboid { constructor(public x: number, public y: number, public z: number) {} }
/** 形状的说明，照 wasm 那边 io 的次序：半边长 3、位置 3、朝向 4、质量、惯量 3、摩擦、弹性、报撞击的门槛 */
class ColliderDesc {
  f = new Float32Array(17); groups = 0xffffffff | 0; more: Float32Array | null = null; n = 0; private ev = false; private th = 0;
  /** 0 盒 1 凸包 2 球 3 一组不动的盒子 */ constructor(public kind: number, x: number, y: number, z: number) { const f = this.f; f[0] = x; f[1] = y; f[2] = z; f[9] = 1; f[14] = 0.5; f[16] = Infinity; }
  static cuboid(x: number, y: number, z: number) { return new ColliderDesc(0, x, y, z); }
  static ball(r: number) { return new ColliderDesc(2, r, r, r); }
  static convexHull(p: Float32Array) { const d = new ColliderDesc(1, 0, 0, 0); d.more = p; d.n = p.length / 3; for (let i = 0; i < p.length; i++) d.f[i % 3] = Math.max(d.f[i % 3], Math.abs(p[i])); return d; }
  static compound(s: Cuboid[], p: V[], q: Q[]) { const d = new ColliderDesc(3, 0, 0, 0), b = d.more = new Float32Array(s.length * 10); d.n = s.length; s.forEach((c, i) => b.set([p[i].x, p[i].y, p[i].z, q[i].x, q[i].y, q[i].z, q[i].w, c.x, c.y, c.z], i * 10)); return d; }
  setTranslation(x: number, y: number, z: number) { const f = this.f; f[3] = x; f[4] = y; f[5] = z; return this; }
  setRotation(q: Q) { const f = this.f; f[6] = q.x; f[7] = q.y; f[8] = q.z; f[9] = q.w; return this; }
  setFriction(v: number) { this.f[14] = v; return this; } setRestitution(v: number) { this.f[15] = v; return this; } setCollisionGroups(g: number) { this.groups = g; return this; }
  setMass(m: number) { const f = this.f; f[10] = m; f[11] = f[12] = f[13] = this.kind === 2 ? 0.4 * f[0] ** 2 * m : 0; return this; }
  setMassProperties(m: number, _c: V, i: V, _q: Q) { const f = this.f; f[10] = m; f[11] = i.x; f[12] = i.y; f[13] = i.z; return this; }
  setActiveEvents(e: number) { this.ev = e !== 0; this.f[16] = this.ev ? this.th : Infinity; return this; } setContactForceEventThreshold(v: number) { this.th = v; this.f[16] = this.ev ? v : Infinity; return this; }
}
const RigidBodyType = { Dynamic: 0, Fixed: 1, KinematicPositionBased: 2 }, ActiveEvents = { CONTACT_FORCE_EVENTS: 2 };
/** 引擎里的叫法：0 不动 1 会动 2 推着走 */ const INNER = [1, 0, 2];
class RigidBodyDesc {
  p = new Float32Array(7); v = new Float32Array(6); lin = 0; ang = 0; constructor(public type: number) { this.p[6] = 1; }
  static dynamic() { return new RigidBodyDesc(0); } static fixed() { return new RigidBodyDesc(1); } static kinematicPositionBased() { return new RigidBodyDesc(2); }
  setTranslation(x: number, y: number, z: number) { const p = this.p; p[0] = x; p[1] = y; p[2] = z; return this; } setRotation(q: Q) { const p = this.p; p[3] = q.x; p[4] = q.y; p[5] = q.z; p[6] = q.w; return this; }
  setCanSleep(_: boolean) { return this; } /** 快球本来就顺着路探 */ setCcdEnabled(_: boolean) { return this; } setLinearDamping(v: number) { this.lin = v; return this; } setAngularDamping(v: number) { this.ang = v; return this; }
  setLinvel(x: number, y: number, z: number) { const v = this.v; v[0] = x; v[1] = y; v[2] = z; return this; } setAngvel(w: V) { const v = this.v; v[3] = w.x; v[4] = w.y; v[5] = w.z; return this; }
}
class Body {
  shapes: Collider[] = []; constructor(private w: World, public handle: number, private type: number, private lin: number, private ang: number) {}
  translation(o: V) { const f = this.w.f, i = this.w.pp + this.handle * 8; o.x = f[i]; o.y = f[i + 1]; o.z = f[i + 2]; return o; } rotation(o: Q) { const f = this.w.f, i = this.w.pp + this.handle * 8 + 4; o.x = f[i]; o.y = f[i + 1]; o.z = f[i + 2]; o.w = f[i + 3]; return o; }
  linvel(o: V) { const f = this.w.f, i = this.w.vp + this.handle * 8; o.x = f[i]; o.y = f[i + 1]; o.z = f[i + 2]; return o; } angvel(o: V) { const f = this.w.f, i = this.w.vp + this.handle * 8 + 4; o.x = f[i]; o.y = f[i + 1]; o.z = f[i + 2]; return o; }
  setLinvel(v: V, _: boolean) { const f = this.w.f, i = this.w.vp + this.handle * 8; f[i] = v.x; f[i + 1] = v.y; f[i + 2] = v.z; this.w.dirty(this.handle); } setAngvel(v: V, _: boolean) { const f = this.w.f, i = this.w.vp + this.handle * 8 + 4; f[i] = v.x; f[i + 1] = v.y; f[i + 2] = v.z; this.w.dirty(this.handle); }
  setTranslation(v: V, _: boolean) { const { f, io, pp, x } = this.w, i = pp + this.handle * 8; f[io] = v.x; f[io + 1] = v.y; f[io + 2] = v.z; for (let k = 4; k < 8; k++) f[io + k] = f[i + k]; x.setPose(this.handle); }
  setRotation(q: Q, _: boolean) { const { f, io, pp, x } = this.w, i = pp + this.handle * 8; for (let k = 0; k < 3; k++) f[io + k] = f[i + k]; f[io + 4] = q.x; f[io + 5] = q.y; f[io + 6] = q.z; f[io + 7] = q.w; x.setPose(this.handle); }
  setNextKinematicTranslation(v: V) { const { f, io, x } = this.w; f[io] = v.x; f[io + 1] = v.y; f[io + 2] = v.z; x.setNext(this.handle); }
  bodyType() { return this.type; } setBodyType(t: number, _: boolean) { if (t === this.type) return; this.type = t; this.w.x.setType(this.handle, INNER[t]); if (t !== 0) { const i = this.w.vp + this.handle * 8; this.w.f.fill(0, i, i + 8); } }
  setLinearDamping(v: number) { this.lin = v; this.w.x.setDamp(this.handle, v, this.ang); } setAngularDamping(v: number) { this.ang = v; this.w.x.setDamp(this.handle, this.lin, v); }
  mass() { return this.w.x.mass(this.handle); } numColliders() { return this.shapes.length; } collider(i: number) { return this.shapes[i]; }
}
class Collider { constructor(private w: World, public handle: number, public body: Body | null) {} setCollisionGroups(g: number) { this.w.x.setGroups(this.handle, g); } }
class Joint { live = true; constructor(public handle: number, public a: number, public b: number) {} isValid() { return this.live; } }
/** 只有绳：两个拴点离得不能比 L 更远。拴点按各自体的坐标给 */ const JointData = { rope: (L: number, a: V, b: V) => ({ L, a, b }) };
class EventQueue {
  w: World | null = null; private i = 0; constructor(_: boolean) {} free() { this.w = null; }
  private e = { totalForceMagnitude: () => this.w!.rf[this.i + 2], collider1: () => this.w!.ri[this.i], collider2: () => this.w!.ri[this.i + 1], totalForce: (o: V) => { const f = this.w!.rf, i = this.i; o.x = f[i + 3]; o.y = f[i + 4]; o.z = f[i + 5]; return o; } };
  drainContactForceEvents(cb: (e: EventQueue['e']) => void) { const n = this.w ? this.w.reports() : 0; for (let k = 0; k < n; k++) { this.i = k * 6; cb(this.e); } }
}
const ONE = { numContacts: () => 1 };
/** 引擎 info(18) 起各项丢掉的个数，次序照 world.h 的 L_ */ const FULL = ['接触片 # 片（一步最多 32768）', '候选对 # 个（一步最多 131072）', '体 # 个（最多 16383）', '形状 # 个（最多 49152）', '凸包 # 个变成了盒子（最多 768 种）', '绳 # 根（最多 128）'];
/** 同一个池子一次只能有一个世界：新建就把旧的清掉（重来时本来就是这样用的） */
class World {
  x: Api; f: Float32Array; private i: Int32Array; io: number; pp: number; vp: number; private B: (Body | null)[] = []; private C: (Collider | null)[] = []; private J: Joint[] = []; private dl = new Int32Array(16384); private dn = 0; private df = new Uint8Array(16384); private nb = 0; private nc = 0; private live = false; declare pool: Pool;
  /** 撞击报告抄出来放这里：回调里会动别的接口，不能直接读公用的那块 */ rf = new Float32Array(6144); ri = new Int32Array(this.rf.buffer); private tl = new Int32Array(256);
  timestep = 1 / 60; integrationParameters = {}; bodies = { len: () => this.nb }; colliders = { len: () => this.nc }; /** 走到 unmap 的约束，拆刚体时已经剪过了；编号会让给新的，按号去找会剪掉别人的 */ impulseJoints = { unmap: (_: number) => {} };
  constructor(public gravity: V) { const m = this.pool.mem.buffer, x = this.x = this.pool.x; this.f = new Float32Array(m); this.i = new Int32Array(m); this.io = x.ioPtr() >> 2; this.pp = x.posePtr() >> 2; this.vp = x.velPtr() >> 2; x.reset(); }
  dirty(b: number) { if (!this.df[b]) { this.df[b] = 1; this.dl[this.dn++] = b; } }
  createRigidBody(d: RigidBodyDesc) { const f = this.f, a = this.io, { p, v } = d; for (let k = 0; k < 3; k++) { f[a + k] = p[k]; f[a + 8 + k] = v[k]; f[a + 12 + k] = v[k + 3]; } for (let k = 3; k < 7; k++) f[a + 1 + k] = p[k]; const h = this.x.body(INNER[d.type], d.lin, d.ang), b = new Body(this, h, d.type, d.lin, d.ang); this.B[h] = b; this.nb++; return b; }
  createCollider(d: ColliderDesc, b?: Body) { const f = this.f, a = this.io; f.set(d.f, a); if (d.more) f.set(d.more, a + 32); const h = this.x.shape(b ? b.handle : -1, d.kind, d.groups, d.n), c = new Collider(this, h, b ?? null); this.C[h] = c; b?.shapes.push(c); this.nc++; return c; }
  removeCollider(c: Collider, _: boolean) { if (this.C[c.handle] !== c) return; this.C[c.handle] = null; if (c.body) { const L = c.body.shapes; L.splice(L.indexOf(c), 1); } this.x.dropShape(c.handle); this.nc--; }
  removeRigidBody(b: Body) { if (this.B[b.handle] !== b) return; for (let k = this.J.length - 1; k >= 0; k--) if (this.J[k].a === b.handle || this.J[k].b === b.handle) this.cut(this.J[k]); for (const c of b.shapes) { this.C[c.handle] = null; this.nc--; } b.shapes.length = 0; this.B[b.handle] = null; this.x.dropBody(b.handle); this.nb--; }
  createImpulseJoint(d: ReturnType<typeof JointData.rope>, a: Body, b: Body, _: boolean) { const f = this.f, o = this.io; f[o] = d.a.x; f[o + 1] = d.a.y; f[o + 2] = d.a.z; f[o + 4] = d.b.x; f[o + 5] = d.b.y; f[o + 6] = d.b.z; const j = new Joint(this.x.rope(a.handle, b.handle, d.L), a.handle, b.handle); if (j.handle < 0) j.live = false; else this.J.push(j); return j; }
  private cut(j: Joint) { if (!j.live) return; j.live = false; this.J.splice(this.J.indexOf(j), 1); this.x.dropRope(j.handle); } removeImpulseJoint(j: Joint, _: boolean) { this.cut(j); }
  step(q: EventQueue) { q.w = this; let n = 0; const { dl, i, io } = this; for (let k = 0; k < this.dn; k++) { const b = dl[k]; this.df[b] = 0; if (this.B[b]?.bodyType() === 0) i[io + n++] = b; } this.dn = 0; if (n) this.x.setVel(n); this.x.step(this.timestep); this.live = true; if (!this.told && this.x.info(6)) this.tell(); }
  /** 装不下只喊一次，写明这时候各丢了多少；后来一共丢了多少看 phys_over */ private told = false; private tell() { this.told = true; console.warn('物理：装不下，丢了' + FULL.map((s, k) => [this.x.info(18 + k), s] as const).filter(q => q[0]).map(q => q[1].replace('#', String(q[0]))).join('、') + '。这一局不再提醒，总数看 phys_over'); }
  reports() { if (!this.live) return 0; const n = this.x.reports(), m = n * 6; if (m > this.rf.length) { this.rf = new Float32Array(m * 2); this.ri = new Int32Array(this.rf.buffer); } const { ri, i, io } = this; for (let k = 0; k < m; k++) ri[k] = i[io + k]; return n; }
  contactPairsWith(c: Collider, cb: (o: Collider) => void) { if (!this.live) return; const n = this.x.touching(c.handle); if (n > this.tl.length) this.tl = new Int32Array(n * 2); const { tl, i, io } = this; for (let k = 0; k < n; k++) tl[k] = i[io + k]; for (let k = 0; k < n; k++) { const o = this.C[tl[k]]; if (o) cb(o); } }
  contactPair(_a: Collider, _b: Collider, cb: (m: typeof ONE, flip: boolean) => void) { cb(ONE, false); }
  /** 装不下丢掉的个数（正常一直是 0）、接触点、在用线程 */ info(o: Record<string, number>) { const x = this.x; o.phys_over = x.info(6); o.contacts = x.info(2); o.threads = x.info(17); }
  free() { this.live = false; this.x.reset(); }
}
/** 给 Sim 用的“模块” */
export function engine(pool: Pool) { class W extends World {} W.prototype.pool = pool; return { World: W, EventQueue, RigidBodyDesc, ColliderDesc, Cuboid, JointData, RigidBodyType, ActiveEvents }; }
