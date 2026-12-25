//! 批量接口。约定：JS 把参数写进共享内存里的缓冲区，再调一个函数；读回也是一次写一整批。
//! 编号从 0 起，删掉以后可以再用，次序和 engines/rapier.ts 一致，好让两边逐位对得上。
#![allow(clippy::missing_safety_doc, static_mut_refs)]
#![feature(thread_local)]
#[cfg(target_arch = "wasm32")] mod alloc;
#[cfg(target_arch = "wasm32")] #[global_allocator] static POOL: alloc::Pool = alloc::Pool;
use core::cell::UnsafeCell;
use rapier3d::parry::shape::SharedShape;
use rapier3d::prelude::*;

pub struct Events(UnsafeCell<Vec<f32>>);
// 撞击报告只在求解之后、由调用的那条线程逐个送出（narrow_phase/solver_graph.rs 的 emit_contact_force_events），不会同时写
unsafe impl Sync for Events {}
impl EventHandler for Events {
    fn handle_collision_event(&self, _: &RigidBodySet, _: &ColliderSet, _: CollisionEvent, _: Option<&ContactPair>) {}
    fn handle_contact_force_event(&self, dt: Real, _: &RigidBodySet, co: &ColliderSet, pair: &ContactPair, mag: Real) {
        let e = ContactForceEvent::from_contact_pair(dt, pair, mag);
        let id = |h: ColliderHandle| co.get(h).map_or(-1.0, |c| c.user_data as u32 as f32);
        unsafe { (*self.0.get()).extend_from_slice(&[id(e.collider1), id(e.collider2), e.total_force_magnitude, e.total_force.x, e.total_force.y, e.total_force.z]) }
    }
    fn handle_soft_body_tear_event(&self, _: &SoftBodySet, _: &SoftBodyTearEvent) {}
}

pub struct World {
    pub pipeline: PhysicsPipeline, pub params: IntegrationParameters, pub islands: IslandManager, pub broad: BroadPhaseBvh, pub narrow: NarrowPhase,
    pub bodies: RigidBodySet, pub colliders: ColliderSet, soft: SoftBodySet, joints: ImpulseJointSet, multi: MultibodyJointSet, ccd: CCDSolver,
    ev: Events, b: Vec<RigidBodyHandle>, c: Vec<ColliderHandle>, /// 拆成多个盒子的静止形状：编号 → 其余的盒子
    more: std::collections::HashMap<u32, Vec<ColliderHandle>>, fb: Vec<u32>, fc: Vec<u32>, out: Vec<u32>, sleep: bool, pub time: [f64; 56],
}


impl World {
    pub fn new(freq: f32, iters: u32, sleep: bool, timers: bool) -> Self {
        let mut params = IntegrationParameters::default();
        params.contact_softness.natural_frequency = freq;
        params.max_ccd_substeps = 1;
        if iters > 0 { params.num_solver_iterations = iters as usize; }
        let mut pipeline = PhysicsPipeline::new();
        unsafe { rapier3d::counters::laps::ON = timers; }
        if timers { pipeline.counters.enable() } else { pipeline.counters.disable() }
        Self { pipeline, params, islands: IslandManager::new(), broad: BroadPhaseBvh::new(), narrow: NarrowPhase::new(), bodies: RigidBodySet::new(), colliders: ColliderSet::new(), soft: SoftBodySet::new(), joints: ImpulseJointSet::new(), multi: MultibodyJointSet::new(), ccd: CCDSolver::new(),
            ev: Events(UnsafeCell::new(Vec::with_capacity(4096))), b: vec![], c: vec![], more: Default::default(), fb: vec![], fc: vec![], out: vec![], sleep, time: [0.0; 56] }
    }
    /// p：位姿 7、速度 6、线阻尼、角阻尼
    pub fn body(&mut self, dynamic: bool, ccd: bool, p: &[f32]) -> u32 {
        let mut k = (if dynamic { RigidBodyBuilder::dynamic() } else { RigidBodyBuilder::fixed() }).pose(pose(p)).can_sleep(self.sleep).linear_damping(p[13]).angular_damping(p[14]).ccd_enabled(ccd);
        if dynamic { k = k.linvel(Vector::new(p[7], p[8], p[9])).angvel(Vector::new(p[10], p[11], p[12])); }
        let h = self.bodies.insert(k.build());
        if let Some(i) = self.fb.pop() { self.b[i as usize] = h; i } else { self.b.push(h); self.b.len() as u32 - 1 }
    }
    pub fn drop_body(&mut self, i: u32) {
        self.bodies.remove(self.b[i as usize], &mut self.islands, &mut self.colliders, &mut self.joints, &mut self.multi, &mut self.soft, true);
        self.b[i as usize] = RigidBodyHandle::invalid(); self.fb.push(i);
    }
    /// p：半边长 3、相对位姿 7、质量、惯量 3、摩擦、弹性、报告门槛
    pub fn shape(&mut self, body: i32, kind: u32, groups: u32, p: &[f32], pts: &[f32]) -> i32 {
        if kind == 3 && body < 0 && unsafe { SPLIT } {
            let mut first = -1; let mut rest = vec![];
            for v in pts.chunks_exact(10) {
                let mut q = [0f32; 17]; q.copy_from_slice(&p[..17]); q[..3].copy_from_slice(&v[7..10]); q[3..10].copy_from_slice(&v[..7]);
                if first < 0 { first = self.shape(body, 0, groups, &q, &[]); } else { let mut c = self.make(0, groups, &q, &[]).unwrap(); c.user_data = first as u128; rest.push(self.colliders.insert(c)); }
            }
            self.more.insert(first as u32, rest); return first;
        }
        let Some(mut c) = self.make(kind, groups, p, pts) else { return -1 };
        let i = self.fc.pop().unwrap_or(self.c.len() as u32); c.user_data = i as u128;
        let h = if body < 0 { self.colliders.insert(c) } else { self.colliders.insert_with_parent(c, self.b[body as usize], &mut self.bodies) };
        if i as usize == self.c.len() { self.c.push(h) } else { self.c[i as usize] = h }
        i as i32
    }
    fn make(&self, kind: u32, groups: u32, p: &[f32], pts: &[f32]) -> Option<Collider> {
        let s = match kind {
            1 => match SharedShape::convex_hull(&pts.chunks_exact(3).map(|v| Vector::new(v[0], v[1], v[2])).collect::<Vec<_>>()) { Some(s) => s, None => return None },
            2 => SharedShape::ball(p[0]),
            3 => SharedShape::compound(pts.chunks_exact(10).map(|v| (pose(v), SharedShape::cuboid(v[7], v[8], v[9]))).collect()),
            _ => SharedShape::cuboid(p[0], p[1], p[2]),
        };
        let g = InteractionGroups::new(Group::from_bits_retain(groups >> 16), Group::from_bits_retain(groups & 0xffff), InteractionTestMode::And);
        let mut c = ColliderBuilder::new(s).position(pose(&p[3..])).friction(p[14]).restitution(p[15]).collision_groups(g).density(1.0);
        if p[10] > 0.0 { c = c.mass_properties(MassProperties::with_principal_inertia_frame(Vector::ZERO.into(), p[10], Vector::new(p[11], p[12], p[13]), Rotation::IDENTITY)); }
        if p[16] < f32::MAX { c = c.active_events(ActiveEvents::CONTACT_FORCE_EVENTS).contact_force_event_threshold(p[16]); }
        Some(c.build())
    }
    pub fn drop_shape(&mut self, i: u32) {
        self.colliders.remove(self.c[i as usize], &mut self.islands, &mut self.bodies, &mut self.soft, false);
        if let Some(m) = self.more.remove(&i) { for h in m { self.colliders.remove(h, &mut self.islands, &mut self.bodies, &mut self.soft, false); } }
        self.c[i as usize] = ColliderHandle::invalid(); self.fc.push(i);
    }
    pub fn step(&mut self, h: f32) {
        #[cfg(feature = "mt")] rayon_core::HOT_ROUNDS.store(HOT.load(core::sync::atomic::Ordering::Relaxed), core::sync::atomic::Ordering::Relaxed);
        #[cfg(target_arch = "wasm32")] alloc::headroom();
        self.params.dt = h; unsafe { (*self.ev.0.get()).clear(); }
        self.pipeline.step(Vector::new(0.0, -9.81, 0.0), &self.params, &mut self.islands, &mut self.broad, &mut self.narrow, &mut self.bodies, &mut self.colliders, &mut self.joints, &mut self.multi, &mut self.soft, &mut self.ccd, &(), &self.ev);
        #[cfg(feature = "mt")] rayon_core::HOT_ROUNDS.store(0, core::sync::atomic::Ordering::Relaxed);
        let c = &self.pipeline.counters; if c.enabled {
            let s = &c.stages; self.time[..15].copy_from_slice(&[c.step_time_ms(), s.user_changes.time_ms(), s.collision_detection_time.time_ms(), c.cd.broad_phase_time.time_ms(), c.cd.final_broad_phase_time.time_ms(), c.cd.narrow_phase_time.time_ms(), s.island_construction_time.time_ms(), s.island_constraints_collection_time.time_ms(), s.solver_time.time_ms(), c.solver.velocity_assembly_time.time_ms(), c.solver.velocity_resolution_time.time_ms(), s.update_time.time_ms(), s.ccd_time.time_ms(), c.cd.ncontact_pairs as f64, c.solver.ncontacts as f64]);
            unsafe { let l = &mut *(&raw mut rapier3d::counters::laps::LAPS); self.time[15..55].copy_from_slice(l); *l = [0.0; 40]; for k in 0..4 { self.time[51 + k] = rapier3d::counters::laps::COUNT[k].swap(0, core::sync::atomic::Ordering::Relaxed) as f64; } }
        }
    }
    /// 一批体的位姿和速度，每个 13 个数，按 list 的次序排
    pub fn read(&self, list: &[i32], out: &mut [f32]) {
        let one = |list: &[i32], out: &mut [f32]| for (i, o) in list.iter().zip(out.chunks_exact_mut(13)) {
            let b = &self.bodies[self.b[*i as usize]]; let (t, q, v, w) = (b.translation(), b.rotation(), b.linvel(), b.angvel());
            o.copy_from_slice(&[t.x, t.y, t.z, q.x, q.y, q.z, q.w, v.x, v.y, v.z, w.x, w.y, w.z]);
        };
        // 刚体结构很大又散，单线程读回几乎全是等内存
        #[cfg(feature = "mt")] if list.len() > 256 { use rayon::prelude::*; list.par_chunks(128).zip(out.par_chunks_mut(128 * 13)).for_each(|(l, o)| one(l, o)); return; }
        one(list, out)
    }
    pub fn set_vel(&mut self, list: &[i32], v: &[f32]) {
        for (i, v) in list.iter().zip(v.chunks_exact(6)) { let b = &mut self.bodies[self.b[*i as usize]]; b.set_linvel(Vector::new(v[0], v[1], v[2]), true); b.set_angvel(Vector::new(v[3], v[4], v[5]), true); }
    }
}
/// 一步之内，闲下来的线程多转几圈再睡
#[cfg(feature = "mt")] pub static HOT: core::sync::atomic::AtomicU32 = core::sync::atomic::AtomicU32::new(400);
fn pose(p: &[f32]) -> Pose { Pose::from_parts(Vector::new(p[0], p[1], p[2]), Rotation::from_xyzw(p[3], p[4], p[5], p[6])) }

// ---------- 给 JS 的函数 ----------
type W = *mut World;
unsafe fn sl<'a, T>(p: *const T, n: usize) -> &'a [T] { if n == 0 { &[] } else { unsafe { core::slice::from_raw_parts(p, n) } } }
#[unsafe(no_mangle)] pub extern "C" fn mem(bytes: usize) -> *mut u8 { let v = vec![0u128; bytes.div_ceil(16)]; Box::leak(v.into_boxed_slice()).as_mut_ptr() as *mut u8 }
#[unsafe(no_mangle)] pub unsafe extern "C" fn mem_free(p: *mut u8, bytes: usize) { unsafe { drop(Vec::from_raw_parts(p as *mut u128, 0, bytes.div_ceil(16))) } }
#[unsafe(no_mangle)] pub extern "C" fn world(freq: f32, iters: u32, sleep: u32, timers: u32) -> W { Box::into_raw(Box::new(World::new(freq, iters, sleep != 0, timers != 0))) }
#[unsafe(no_mangle)] pub unsafe extern "C" fn world_free(w: W) { unsafe { drop(Box::from_raw(w)) } }
#[unsafe(no_mangle)] pub unsafe extern "C" fn body(w: W, flags: u32, p: *const f32) -> u32 { unsafe { (*w).body(flags & 1 != 0, flags & 2 != 0, sl(p, 15)) } }
#[unsafe(no_mangle)] pub unsafe extern "C" fn body_drop(w: W, i: u32) { unsafe { (*w).drop_body(i) } }
#[unsafe(no_mangle)] pub unsafe extern "C" fn body_type(w: W, i: u32, d: u32) { unsafe { let w = &mut *w; w.bodies[w.b[i as usize]].set_body_type(if d != 0 { RigidBodyType::Dynamic } else { RigidBodyType::Fixed }, d != 0) } }
#[unsafe(no_mangle)] pub unsafe extern "C" fn body_pose(w: W, i: u32, p: *const f32) { unsafe { let w = &mut *w; let q = pose(sl(p, 7)); let b = &mut w.bodies[w.b[i as usize]]; b.set_translation(q.translation, false); b.set_rotation(q.rotation, false) } }
#[unsafe(no_mangle)] pub unsafe extern "C" fn body_damp(w: W, i: u32, l: f32, a: f32) { unsafe { let w = &mut *w; let b = &mut w.bodies[w.b[i as usize]]; b.set_linear_damping(l); b.set_angular_damping(a) } }
#[unsafe(no_mangle)] pub unsafe extern "C" fn body_mass(w: W, i: u32) -> f32 { unsafe { let w = &*w; w.bodies[w.b[i as usize]].mass() } }
#[unsafe(no_mangle)] pub unsafe extern "C" fn vel(w: W, list: *const i32, n: usize, v: *const f32) { unsafe { (*w).set_vel(sl(list, n), sl(v, n * 6)) } }
#[unsafe(no_mangle)] pub unsafe extern "C" fn shape(w: W, body: i32, kind: u32, groups: u32, p: *const f32, pts: *const f32, n: usize) -> i32 { unsafe { (*w).shape(body, kind, groups, sl(p, 17), sl(pts, n)) } }
#[unsafe(no_mangle)] pub unsafe extern "C" fn shape_drop(w: W, i: u32) { unsafe { (*w).drop_shape(i) } }
#[unsafe(no_mangle)] pub unsafe extern "C" fn shape_groups(w: W, i: u32, g: u32) { unsafe { let w = &mut *w; w.colliders[w.c[i as usize]].set_collision_groups(InteractionGroups::new(Group::from_bits_retain(g >> 16), Group::from_bits_retain(g & 0xffff), InteractionTestMode::And)) } }
#[unsafe(no_mangle)] pub unsafe extern "C" fn step(w: W, h: f32) { unsafe { (*w).step(h) } }
#[unsafe(no_mangle)] pub unsafe extern "C" fn read_all(w: W, list: *const i32, n: usize, out: *mut f32) { unsafe { (*w).read(sl(list, n), core::slice::from_raw_parts_mut(out, n * 13)) } }
#[unsafe(no_mangle)] pub unsafe extern "C" fn reports(w: W) -> *const f32 { unsafe { (*(*w).ev.0.get()).as_ptr() } }
#[unsafe(no_mangle)] pub unsafe extern "C" fn reports_n(w: W) -> usize { unsafe { (*(*w).ev.0.get()).len() / 6 } }
#[unsafe(no_mangle)] pub unsafe extern "C" fn touching(w: W, i: u32) -> usize { unsafe {
    let w = &mut *w; let h = w.c[i as usize]; w.out.clear();
    for p in w.narrow.contact_pairs_with(h) { if p.manifolds().iter().any(|m| !m.points.is_empty()) { let o = if p.collider1 == h { p.collider2 } else { p.collider1 }; let o = w.colliders[o].user_data as u32; if !w.out.contains(&o) { w.out.push(o) } } }
    w.out.len() } }
#[unsafe(no_mangle)] pub unsafe extern "C" fn touching_at(w: W) -> *const u32 { unsafe { (*w).out.as_ptr() } }
#[unsafe(no_mangle)] pub unsafe extern "C" fn times(w: W) -> *const f64 { unsafe { (*w).time.as_ptr() } }

/// 插桩版：把计数写成一份 profraw，返回地址，前 4 字节是长度
#[cfg(feature = "pgo")] #[unsafe(no_mangle)] pub extern "C" fn prof() -> *const u8 { let mut v = vec![0u8; 4]; unsafe { minicov::capture_coverage(&mut v).unwrap(); } let n = (v.len() - 4) as u32; v[..4].copy_from_slice(&n.to_le_bytes()); Box::leak(v.into_boxed_slice()).as_ptr() }
/// 调参：0 少于几块就不并行的颜色，1 每次领几块，2 把一组静止盒子拆开放，3 按空间分块求解，4 没挨着的对按已知间隙歇着
#[unsafe(no_mangle)] pub unsafe extern "C" fn knob(k: u32, v: f64) { unsafe { match k { 0 => rapier3d::counters::laps::MIN_COLOR = v as usize, 1 => rapier3d::counters::laps::MIN_BATCH = v as usize, 2 => SPLIT = v != 0.0, 3 => rapier3d::counters::laps::CLUSTERS = v != 0.0, _ => rapier3d::counters::laps::GAP = v != 0.0 } } }
static mut SPLIT: bool = false;

// ---------- 多线程：调用的那条线程自己算 0 号，其余由 JS 开 Worker 进来领 ----------
#[cfg(feature = "mt")]
mod mt {
    use std::sync::Mutex;
    static WAIT: Mutex<Vec<rayon::ThreadBuilder>> = Mutex::new(Vec::new());
    #[unsafe(no_mangle)] pub extern "C" fn pool(n: usize) -> i32 {
        match rayon::ThreadPoolBuilder::new().num_threads(n).use_current_thread().spawn_handler(|t| { WAIT.lock().unwrap().push(t); Ok(()) }).build() { Ok(p) => { core::mem::forget(p); 0 } Err(_) => 1 }
    }
    #[unsafe(no_mangle)] pub extern "C" fn hot(n: u32) { crate::HOT.store(n, core::sync::atomic::Ordering::Relaxed) }
    #[unsafe(no_mangle)] pub extern "C" fn worker() { let t = WAIT.lock().unwrap().pop(); if let Some(t) = t { t.run() } }
}
