// 把 Flat 包成 src/destruction/sim 用到的那一小块 Rapier（模块形状和 @dimforge/rapier3d-simd-compat 一样）。用到的全部接口就是这里列的这些。
// 顺带留着每个体、每个形状的说明，随时能把整个物理世界存成一个定格场景。
import type { BodyDef, Flat, ShapeDef } from './flat';
import { encode, Grow } from './box';
type V = { x: number; y: number; z: number }; type Q = V & { w: number };
class Cuboid { half: [number, number, number]; constructor(x: number, y: number, z: number) { this.half = [x, y, z]; } }
class ColliderDesc {
  d: ShapeDef; constructor(kind: ShapeDef['kind'], half: [number, number, number]) { this.d = { body: -1, kind, half, local: [0, 0, 0, 0, 0, 0, 1], mass: 0, inertia: [0, 0, 0], friction: 0.5, restitution: 0, groups: 0xffffffff | 0, report: Infinity }; } private ev = false; private th = 0;
  static cuboid(x: number, y: number, z: number) { return new ColliderDesc(0, [x, y, z]); }
  static ball(r: number) { return new ColliderDesc(2, [r, r, r]); }
  static convexHull(p: Float32Array) { const d = new ColliderDesc(1, [0, 0, 0]); d.d.pts = p; let i = 0; for (; i < p.length; i++) d.d.half[i % 3] = Math.max(d.d.half[i % 3], Math.abs(p[i])); return d; }
  static compound(s: Cuboid[], p: V[], q: Q[]) { const d = new ColliderDesc(3, [0, 0, 0]), b = d.d.boxes = new Float32Array(s.length * 10); s.forEach((c, i) => b.set([p[i].x, p[i].y, p[i].z, q[i].x, q[i].y, q[i].z, q[i].w, ...c.half], i * 10)); return d; }
  setTranslation(x: number, y: number, z: number) { this.d.local = [x, y, z, ...[3, 4, 5, 6].map(k => this.d.local[k])]; return this; }
  setRotation(q: Q) { this.d.local = [this.d.local[0], this.d.local[1], this.d.local[2], q.x, q.y, q.z, q.w]; return this; }
  setFriction(v: number) { this.d.friction = v; return this; } setRestitution(v: number) { this.d.restitution = v; return this; } setCollisionGroups(v: number) { this.d.groups = v; return this; }
  setMass(m: number) { this.d.mass = m; const r = this.d.half, k = this.d.kind === 2 ? 0.4 * r[0] ** 2 * m : 0; this.d.inertia = [k, k, k]; return this; }
  setMassProperties(m: number, _c: V, i: V, _q: Q) { this.d.mass = m; this.d.inertia = [i.x, i.y, i.z]; return this; }
  setActiveEvents(_: number) { this.ev = true; this.d.report = this.th; return this; } setContactForceEventThreshold(v: number) { this.th = v; if (this.ev) this.d.report = v; return this; }
}
class RigidBodyDesc {
  d: BodyDef; private v = [0, 0, 0, 0, 0, 0]; constructor(dynamic: boolean) { this.d = { dynamic, pose: [0, 0, 0, 0, 0, 0, 1], vel: this.v, linDamp: 0, angDamp: 0, ccd: false }; } static fixed() { return new RigidBodyDesc(false); } static dynamic() { return new RigidBodyDesc(true); }
  setTranslation(x: number, y: number, z: number) { const p = this.d.pose as number[]; p[0] = x; p[1] = y; p[2] = z; return this; } setRotation(q: Q) { const p = this.d.pose as number[]; p[3] = q.x; p[4] = q.y; p[5] = q.z; p[6] = q.w; return this; }
  setCanSleep(_: boolean) { return this; } setLinearDamping(v: number) { this.d.linDamp = v; return this; } setAngularDamping(v: number) { this.d.angDamp = v; return this; } setCcdEnabled(v: boolean) { this.d.ccd = v; return this; }
  setLinvel(x: number, y: number, z: number) { this.v[0] = x; this.v[1] = y; this.v[2] = z; return this; } setAngvel(w: V) { this.v[3] = w.x; this.v[4] = w.y; this.v[5] = w.z; return this; }
}
const RigidBodyType = { Dynamic: 0, Fixed: 1 }, ActiveEvents = { CONTACT_FORCE_EVENTS: 2 };
class Body {
  shapes: Collider[] = []; constructor(public w: World, public handle: number, public dynamic: boolean, public def: BodyDef) {}
  translation(o: V) { const p = this.w.pose, i = this.handle * 7; o.x = p[i]; o.y = p[i + 1]; o.z = p[i + 2]; return o; } rotation(o: Q) { const p = this.w.pose, i = this.handle * 7; o.x = p[i + 3]; o.y = p[i + 4]; o.z = p[i + 5]; o.w = p[i + 6]; return o; }
  linvel(o: V) { const v = this.w.vel, i = this.handle * 6; o.x = v[i]; o.y = v[i + 1]; o.z = v[i + 2]; return o; } angvel(o: V) { const v = this.w.vel, i = this.handle * 6; o.x = v[i + 3]; o.y = v[i + 4]; o.z = v[i + 5]; return o; }
  setLinvel(v: V, _: boolean) { const a = this.w.vel, i = this.handle * 6; a[i] = v.x; a[i + 1] = v.y; a[i + 2] = v.z; this.w.dirty(this.handle); } setAngvel(v: V, _: boolean) { const a = this.w.vel, i = this.handle * 6; a[i + 3] = v.x; a[i + 4] = v.y; a[i + 5] = v.z; this.w.dirty(this.handle); }
  setTranslation(v: V, _: boolean) { const p = this.w.pose, i = this.handle * 7; p[i] = v.x; p[i + 1] = v.y; p[i + 2] = v.z; } setRotation(q: Q, _: boolean) { const p = this.w.pose, i = this.handle * 7; p[i + 3] = q.x; p[i + 4] = q.y; p[i + 5] = q.z; p[i + 6] = q.w; this.w.flat.setPose(this.handle, p.subarray(i, i + 7)); }
  bodyType() { return this.dynamic ? 0 : 1; } setBodyType(t: number, _: boolean) { const d = t === 0; if (d !== this.dynamic) { this.dynamic = d; this.w.flat.setType(this.handle, d); this.w.relist = true; if (!d) this.w.vel.fill(0, this.handle * 6, this.handle * 6 + 6); } }
  setLinearDamping(v: number) { this.def.linDamp = v; this.w.flat.setDamp(this.handle, v, this.def.angDamp); } setAngularDamping(v: number) { this.def.angDamp = v; this.w.flat.setDamp(this.handle, this.def.linDamp, v); }
  mass() { return this.w.flat.mass(this.handle); } numColliders() { return this.shapes.length; } collider(i: number) { return this.shapes[i]; }
}
class Collider { constructor(public w: World, public handle: number, public def: ShapeDef, public body: Body | null) {} setCollisionGroups(g: number) { this.def.groups = g; this.w.flat.setGroups(this.handle, g); } }
class EventQueue { w: World | null = null; constructor(_: boolean) {} free() {}
  drainContactForceEvents(cb: (e: unknown) => void) { let a = 0, b = 0, m = 0, x = 0, y = 0, z = 0; const e = { totalForceMagnitude: () => m, collider1: () => a, collider2: () => b, totalForce: (o: V) => { o.x = x; o.y = y; o.z = z; return o; } }; this.w?.flat.reports((s1, s2, mag, fx, fy, fz) => { a = s1; b = s2; m = mag; x = fx; y = fy; z = fz; cb(e); }); } }
class World {
  static make: () => Flat; flat: Flat; pose = new Float64Array(16384 * 7); vel = new Float32Array(16384 * 6); private B: (Body | null)[] = []; private C: (Collider | null)[] = []; private dl = new Int32Array(16384); private dn = 0; private df = new Uint8Array(16384); private list = new Int32Array(16384); private ln = 0; relist = true; nb = 0; nc = 0;
  timestep = 1 / 60; gravity: V; integrationParameters = {}; bodies = { len: () => this.nb }; colliders = { len: () => this.nc }; static last: World | null = null;
  constructor(g: V) { this.gravity = g; this.flat = World.make(); World.last = this; }
  dirty(b: number) { if (!this.df[b]) { this.df[b] = 1; this.dl[this.dn++] = b; } }
  createRigidBody(d: RigidBodyDesc) { const h = this.flat.body(d.d), b = new Body(this, h, d.d.dynamic, d.d); this.B[h] = b; this.pose.set(d.d.pose, h * 7); this.vel.set(d.d.vel!, h * 6); this.relist = true; this.nb++; return b; }
  createCollider(d: ColliderDesc, b?: Body) { d.d.body = b ? b.handle : -1; const h = this.flat.shape(d.d), c = new Collider(this, h, d.d, b ?? null); this.C[h] = c; b?.shapes.push(c); this.nc++; return c; }
  removeCollider(c: Collider, _: boolean) { if (this.C[c.handle] !== c) return; this.C[c.handle] = null; if (c.body) { const L = c.body.shapes; L.splice(L.indexOf(c), 1); } this.flat.dropShape(c.handle); this.nc--; }
  removeRigidBody(b: Body) { for (const c of b.shapes.slice()) this.removeCollider(c, false); this.B[b.handle] = null; this.flat.dropBody(b.handle); this.relist = true; this.nb--; }
  step(q: EventQueue) {
    q.w = this; let n = 0; for (let i = 0; i < this.dn; i++) { const b = this.dl[i]; this.df[b] = 0; if (this.B[b]?.dynamic) this.dl[n++] = b; } this.dn = 0; if (n) this.flat.setVel(this.dl, n, this.vel);
    if (this.relist) { this.relist = false; this.ln = 0; for (const b of this.B) if (b?.dynamic) this.list[this.ln++] = b.handle; } this.flat.step(this.timestep); this.flat.read(this.list, this.ln, this.pose, this.vel);
  }
  contactPairsWith(c: Collider, cb: (o: Collider) => void) { this.flat.touching(c.handle, o => { const k = this.C[o]; if (k) cb(k); }); } contactPair(_a: Collider, _b: Collider, cb: (m: { numContacts(): number }, flip: boolean) => void) { cb(ONE, false); }
  free() { this.flat.free(); }
  /** 现在的整个世界 → 定格场景（.scene）。wake：把停住的也变成动体，用来做更大的场面 */
  dump(name: string, meta: Record<string, unknown>, wake = false): Uint8Array {
    const id = new Map<number, number>(), body = new Grow(new Float32Array(4096)), type = new Grow(new Int32Array(1024)), shape = new Grow(new Float32Array(8192)), si = new Grow(new Int32Array(4096)), pts = new Grow(new Float32Array(4096)), boxes = new Grow(new Float32Array(4096)); let nd = 0;
    for (const b of this.B) { if (!b) continue; const dyn = b.dynamic || (wake && b.shapes.some(c => c.def.mass > 0)); id.set(b.handle, id.size); type.push(dyn ? 1 : 0, b.def.ccd ? 1 : 0); if (dyn) nd++; body.push(...this.pose.subarray(b.handle * 7, b.handle * 7 + 7), ...this.vel.subarray(b.handle * 6, b.handle * 6 + 6), b.def.linDamp, b.def.angDamp, 0); }
    for (const c of this.C) { if (!c) continue; const d = c.def; let off = 0, n = 0; if (d.kind === 1) { off = pts.n / 3; n = d.pts!.length / 3; pts.push(...d.pts!); } if (d.kind === 3) { off = boxes.n / 10; n = d.boxes!.length / 10; boxes.push(...d.boxes!); } si.push(c.body ? id.get(c.body.handle)! : -1, d.kind, d.groups >>> 16 === 0x10 ? 0x0002_006f : d.groups | 0, off, n); // 正在往下坐的大块在整局里由 fall.ts 的压溃面管、不和地面石堆碰；定格里没有那段代码，改回普通碰撞 
      shape.push(...d.half, ...Array.from(d.local), d.mass, ...d.inertia, d.friction, d.restitution); }
    return encode({ name, bodies: id.size, dynamic: nd, shapes: si.n / 5, gravity: -9.81, ...meta }, { bodyType: type.out, body: body.out, shapeInt: si.out, shape: shape.out, points: pts.out, boxes: boxes.out });
  }
}
const ONE = { numContacts: () => 1 };
export function facade(make: () => Flat) { World.make = make; return { World, EventQueue, RigidBodyDesc, ColliderDesc, Cuboid, RigidBodyType, ActiveEvents, last: () => World.last! }; }
