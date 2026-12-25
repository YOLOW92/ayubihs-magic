// 用我们编的 Rapier 的成批接口（rapier/fast.rs）装成 src/destruction/sim 用到的那一小块 RAPIER 模块：
// 读回、写速度一步各进一次 wasm，建盒子、删东西、取撞击报告都不再造垃圾对象。物理算的东西一样，开关全关时逐位相同。
import type * as Raw from '#rjs/raw';
type V = { x: number; y: number; z: number }; type Q = V & { w: number }; type Any = any;
const HF = new Float64Array(1), HU = new Uint32Array(HF.buffer); const idx = (h: number) => { HF[0] = h; return HU[0]; };
const FB = 13;
/** R：Rapier 的 TS 外壳；X：wasm 的导出（要它的 memory） */
export function fastModule(R: Any, X: { memory: WebAssembly.Memory }): Any {
  let buf: ArrayBufferLike | null = null, F!: Float32Array, U!: Uint32Array; const look = () => { if (buf !== X.memory.buffer) { buf = X.memory.buffer; F = new Float32Array(buf, R.fast_f(), 16384 * FB); U = new Uint32Array(buf, R.fast_u(), 32768); } };
  /** 只有盒子走快路，别的外形照旧用原来的说明对象 */
  class ColliderDesc {
    static cuboid(x: number, y: number, z: number) { return new ColliderDesc(null, x, y, z); } static convexHull(p: Float32Array) { const d = R.ColliderDesc.convexHull(p); return d && new ColliderDesc(d, 0, 0, 0); } static ball(r: number) { return new ColliderDesc(R.ColliderDesc.ball(r), 0, 0, 0); } static compound(a: Any, b: Any, c: Any) { return new ColliderDesc(R.ColliderDesc.compound(a, b, c), 0, 0, 0); }
    x = 0; y = 0; z = 0; qx = 0; qy = 0; qz = 0; qw = 1; fr = 0.5; re = 0; g = -1; m = 0; ix = 0; iy = 0; iz = 0; th = 0; ev = false; constructor(public d: Any, public hx: number, public hy: number, public hz: number) {}
    setTranslation(x: number, y: number, z: number) { this.x = x; this.y = y; this.z = z; this.d?.setTranslation(x, y, z); return this; } setRotation(q: Q) { this.qx = q.x; this.qy = q.y; this.qz = q.z; this.qw = q.w; this.d?.setRotation(q); return this; }
    setFriction(v: number) { this.fr = v; this.d?.setFriction(v); return this; } setRestitution(v: number) { this.re = v; this.d?.setRestitution(v); return this; } setCollisionGroups(v: number) { this.g = v; this.d?.setCollisionGroups(v); return this; } setMass(v: number) { this.d?.setMass(v); return this; }
    setMassProperties(m: number, c: V, i: V, q: Q) { this.m = m; this.ix = i.x; this.iy = i.y; this.iz = i.z; this.d?.setMassProperties(m, c, i, q); return this; } setActiveEvents(v: number) { this.ev = true; this.d?.setActiveEvents(v); return this; } setContactForceEventThreshold(v: number) { this.th = v; this.d?.setContactForceEventThreshold(v); return this; }
  }
  class RigidBodyDesc {
    static fixed() { return new RigidBodyDesc(true); } static dynamic() { return new RigidBodyDesc(false); } p = [0, 0, 0, 0, 0, 0, 1]; v = [0, 0, 0, 0, 0, 0]; ld = 0; ad = 0; sleep = true; ccd = false; constructor(public fixed: boolean) {}
    setTranslation(x: number, y: number, z: number) { this.p[0] = x; this.p[1] = y; this.p[2] = z; return this; } setRotation(q: Q) { this.p[3] = q.x; this.p[4] = q.y; this.p[5] = q.z; this.p[6] = q.w; return this; } setCanSleep(v: boolean) { this.sleep = v; return this; } setLinearDamping(v: number) { this.ld = v; return this; } setAngularDamping(v: number) { this.ad = v; return this; } setCcdEnabled(v: boolean) { this.ccd = v; return this; }
    setLinvel(x: number, y: number, z: number) { this.v[0] = x; this.v[1] = y; this.v[2] = z; return this; } setAngvel(w: V) { this.v[3] = w.x; this.v[4] = w.y; this.v[5] = w.z; return this; }
  }
  class Body {
    constructor(public w: World, public handle: number, public i: number, public type: number) {}
    translation(o: V) { const p = this.w.pose, i = this.i * 7; o.x = p[i]; o.y = p[i + 1]; o.z = p[i + 2]; return o; } rotation(o: Q) { const p = this.w.pose, i = this.i * 7; o.x = p[i + 3]; o.y = p[i + 4]; o.z = p[i + 5]; o.w = p[i + 6]; return o; }
    linvel(o: V) { const v = this.w.vel, i = this.i * 6; o.x = v[i]; o.y = v[i + 1]; o.z = v[i + 2]; return o; } angvel(o: V) { const v = this.w.vel, i = this.i * 6; o.x = v[i + 3]; o.y = v[i + 4]; o.z = v[i + 5]; return o; }
    setLinvel(v: V, _: boolean) { const a = this.w.vel, i = this.i * 6; a[i] = v.x; a[i + 1] = v.y; a[i + 2] = v.z; this.w.dirty(this.i); } setAngvel(v: V, _: boolean) { const a = this.w.vel, i = this.i * 6; a[i + 3] = v.x; a[i + 4] = v.y; a[i + 5] = v.z; this.w.dirty(this.i); }
    setTranslation(v: V, k: boolean) { this.w.b.rbSetTranslation(this.handle, v.x, v.y, v.z, k); const p = this.w.pose, i = this.i * 7; p[i] = v.x; p[i + 1] = v.y; p[i + 2] = v.z; } setRotation(q: Q, k: boolean) { this.w.b.rbSetRotation(this.handle, q.x, q.y, q.z, q.w, k); const p = this.w.pose, i = this.i * 7; p[i + 3] = q.x; p[i + 4] = q.y; p[i + 5] = q.z; p[i + 6] = q.w; }
    bodyType() { return this.type; } setBodyType(t: number, k: boolean) { if (t === this.type) return; this.type = t; this.w.b.rbSetBodyType(this.handle, t, k); this.w.relist = true; }
    setLinearDamping(v: number) { this.w.b.rbSetLinearDamping(this.handle, v); } setAngularDamping(v: number) { this.w.b.rbSetAngularDamping(this.handle, v); } mass() { return this.w.b.rbMass(this.handle); } numColliders() { return this.w.b.rbNumColliders(this.handle); } collider(n: number) { return this.w.colAt(this.w.b.rbCollider(this.handle, n)); }
  }
  class Collider { constructor(public w: World, public handle: number) {} setCollisionGroups(g: number) { this.w.c.coSetCollisionGroups(this.handle, g); } }
  class EventQueue { w: World | null = null; constructor(_: boolean) {} free() {}
    drainContactForceEvents(cb: (e: Any) => void) { const n = R.fast_events_len(), w = this.w; if (!n || !w) return; look(); const p = R.fast_events(), f = new Float32Array(X.memory.buffer, p, n * 6).slice(), u = new Uint32Array(f.buffer); let i = 0; const H = w.handles, e = { totalForceMagnitude: () => f[i + 2], collider1: () => H[u[i]], collider2: () => H[u[i + 1]], totalForce: (o: V) => { o.x = f[i + 3]; o.y = f[i + 4]; o.z = f[i + 5]; return o; } }; for (; i < n * 6; i += 6) cb(e); }
  }
  class World {
    real: Any; b: Any; c: Any; pose = new Float64Array(16384 * 7); vel = new Float32Array(16384 * 6); handles = new Float64Array(32768).fill(NaN); relist = true; private B: (Body | null)[] = []; private C: (Collider | null)[] = []; private dl = new Int32Array(16384); private df = new Uint8Array(16384); private dn = 0; private list = new Int32Array(16384); private ln = 0;
    constructor(g: V) { this.real = new R.World(g); this.b = this.real.bodies.raw; this.c = this.real.colliders.raw; } get integrationParameters() { return this.real.integrationParameters; } get physicsPipeline() { return this.real.physicsPipeline; } get bodies() { return this.real.bodies; } get colliders() { return this.real.colliders; } set timestep(v: number) { this.real.timestep = v; }
    dirty(i: number) { if (!this.df[i]) { this.df[i] = 1; this.dl[this.dn++] = i; } }
    createRigidBody(d: RigidBodyDesc) { look(); for (let k = 0; k < 7; k++) F[k] = d.p[k]; for (let k = 0; k < 6; k++) F[7 + k] = d.v[k]; F[13] = d.ld; F[14] = d.ad; const h = this.b.fast_body(d.fixed, d.sleep, d.ccd), i = idx(h), r = new Body(this, h, i, d.fixed ? 1 : 0); this.B[i] = r; for (let k = 0; k < 7; k++) this.pose[i * 7 + k] = d.p[k]; for (let k = 0; k < 6; k++) this.vel[i * 6 + k] = d.v[k]; this.relist = true; return r; }
    createCollider(d: ColliderDesc, p?: Body) {
      let h: number; if (d.d) { h = this.real.createCollider(d.d, p).handle; this.real.colliders.map.delete(h); } else { look(); F[0] = d.x; F[1] = d.y; F[2] = d.z; F[3] = d.qx; F[4] = d.qy; F[5] = d.qz; F[6] = d.qw; F[7] = d.hx; F[8] = d.hy; F[9] = d.hz; F[10] = d.m; F[11] = d.ix; F[12] = d.iy; F[13] = d.iz; F[14] = d.fr; F[15] = d.re; F[16] = d.th; h = this.c.fast_box(d.g, !!p, d.ev, p ? p.handle : 0, this.b); }
      const c = new Collider(this, h), i = idx(h); this.C[i] = c; this.handles[i] = h; return c;
    }
    colAt(h: number) { return this.C[idx(h)]!; }
    removeCollider(c: Collider, k: boolean) { const w = this.real, i = idx(c.handle); this.c.remove(c.handle, w.islands.raw, this.b, w.softBodies.raw, k); this.C[i] = null; this.handles[i] = NaN; }
    removeRigidBody(r: Body) { const w = this.real; for (let n = this.b.rbNumColliders(r.handle), k = 0; k < n; k++) { const i = idx(this.b.rbCollider(r.handle, k)); this.C[i] = null; this.handles[i] = NaN; } this.b.remove(r.handle, w.islands.raw, this.c, w.softBodies.raw, w.impulseJoints.raw, w.multibodyJoints.raw); this.B[r.i] = null; this.relist = true; }
    step(q: EventQueue) {
      const w = this.real; q.w = this; look(); let n = 0; for (let k = 0; k < this.dn; k++) { const i = this.dl[k]; this.df[i] = 0; if (!this.B[i] || this.B[i]!.type !== 0) continue; U[n] = i; const a = i * 6, b = n * 6; for (let c = 0; c < 6; c++) F[b + c] = this.vel[a + c]; n++; } this.dn = 0; if (n) this.b.fast_write(n);
      if (this.relist) { this.relist = false; this.ln = 0; for (const b of this.B) if (b && b.type === 0) this.list[this.ln++] = b.i; }
      const g = w.gravity; const rg = new R.RawVector(g.x, g.y, g.z); w.physicsPipeline.raw.fast_step(rg, w.integrationParameters.raw, w.islands.raw, w.broadPhase.raw, w.narrowPhase.raw, this.b, this.c, w.softBodies.raw, w.impulseJoints.raw, w.multibodyJoints.raw, w.ccdSolver.raw); rg.free();
      look(); const L = this.list, m = this.ln, P = this.pose, S = this.vel; for (let k = 0; k < m; k++) U[k] = L[k]; this.b.fast_read(m); for (let k = 0; k < m; k++) { const a = k * FB, i = L[k] * 7, j = L[k] * 6; P[i] = F[a]; P[i + 1] = F[a + 1]; P[i + 2] = F[a + 2]; P[i + 3] = F[a + 3]; P[i + 4] = F[a + 4]; P[i + 5] = F[a + 5]; P[i + 6] = F[a + 6]; S[j] = F[a + 7]; S[j + 1] = F[a + 8]; S[j + 2] = F[a + 9]; S[j + 3] = F[a + 10]; S[j + 4] = F[a + 11]; S[j + 5] = F[a + 12]; }
    }
    /** 这个体真的挨着哪些碰撞体：下标写在返回的数组里，前 n 个 */ touching(r: Body): Uint32Array { look(); const n = this.real.narrowPhase.raw.fast_touching(r.handle, this.b); return U.subarray(0, n); }
    contactPairsWith(c: Collider, cb: (o: Collider) => void) { this.real.narrowPhase.raw.contact_pairs_with(c.handle, (h: number) => { const k = this.C[idx(h)]; if (k) cb(k); }); } contactPair(a: Collider, b: Collider, cb: (m: Any, f: boolean) => void) { this.real.narrowPhase.contactPair(a.handle, b.handle, cb); }
    free() { this.real.free(); }
  }
  return { ...R, World, EventQueue, RigidBodyDesc, ColliderDesc, look };
}
export type RawModule = typeof Raw;
