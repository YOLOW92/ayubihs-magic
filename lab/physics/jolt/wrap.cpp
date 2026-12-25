// Jolt 的薄包装：一批一批地收命令、交结果，JS 那边不逐个体来回跑。接口对着 core/flat.ts 的 Flat。
// 形状可以是一个体上的许多个（楼的大块），每个形状有自己的摩擦、弹性、报撞击的门槛；体的质量、质心、惯量照形状给的数算，不用 Jolt 按体积估的。
#include <Jolt/Jolt.h>
#include <Jolt/Core/Factory.h>
#include <Jolt/Core/JobSystemSingleThreaded.h>
#include <Jolt/Core/JobSystemThreadPool.h>
#include <Jolt/Core/TempAllocator.h>
#include <Jolt/Physics/Body/BodyCreationSettings.h>
#include <Jolt/Physics/Body/BodyInterface.h>
#include <Jolt/Physics/Character/CharacterVirtual.h>
#include <Jolt/Physics/Collision/CastResult.h>
#include <Jolt/Physics/Collision/ObjectLayerPairFilterMask.h>
#include <Jolt/Physics/Collision/RayCast.h>
#include <Jolt/Physics/Collision/Shape/CapsuleShape.h>
#include <Jolt/Physics/Collision/Shape/BoxShape.h>
#include <Jolt/Physics/Collision/Shape/ConvexHullShape.h>
#include <Jolt/Physics/Collision/Shape/EmptyShape.h>
#include <Jolt/Physics/Collision/Shape/OffsetCenterOfMassShape.h>
#include <Jolt/Physics/Collision/Shape/RotatedTranslatedShape.h>
#include <Jolt/Physics/Collision/Shape/SphereShape.h>
#include <Jolt/Physics/Collision/Shape/StaticCompoundShape.h>
#include <Jolt/Physics/PhysicsSettings.h>
#include <Jolt/Physics/PhysicsSystem.h>
#include <Jolt/Physics/PhysicsStepListener.h>
#include <Jolt/Physics/LargeIslandSplitter.h>
#include <Jolt/RegisterTypes.h>
#include <algorithm>
#include <atomic>
#include <chrono>
#include <cstdio>
#include <mutex>
#include <vector>
#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#define API extern "C" EMSCRIPTEN_KEEPALIVE
#else
#define API extern "C"
#endif
using namespace JPH;
namespace JPH { extern std::atomic<int> gSpinWhile; extern bool gBoxReject, gBoxSat; extern int gPairBatch; }

static constexpr int NB = 16384, NS = 65536; // 和 facade 一样，体最多 16384
static constexpr uint32 STAT = 0x8000; // 组的第 16 位借来记“不动的”，宽相位分两棵树用。所以别人只能用前 15 个组（游戏用到第 7 个）
static inline ObjectLayer layerOf(int32_t g, bool dyn) { uint32 u = (uint32)g; uint32 grp = ((u >> 16) & 0x7fff) | (dyn ? 0 : STAT), mask = u & 0x7fff; /* 掩码最高位也空着：全 1 是 Jolt 的“无效层”，查询会跳过 */ return ObjectLayerPairFilterMask::sGetObjectLayer(grp, mask); }
struct BPL final : BroadPhaseLayerInterface { uint GetNumBroadPhaseLayers() const override { return 2; } BroadPhaseLayer GetBroadPhaseLayer(ObjectLayer l) const override { return BroadPhaseLayer((l & STAT) ? 0 : 1); } };
struct OVB final : ObjectVsBroadPhaseLayerFilter { bool ShouldCollide(ObjectLayer l, BroadPhaseLayer b) const override { return !((l & STAT) && b == BroadPhaseLayer(0)); } };
struct Shp { bool used = false; int body = -1; Ref<Shape> leaf; float local[7]; Vec3 inertia; float mass; int32_t groups; BodyID stat; };
struct Bod { bool used = false, made = false, dynamic = false, ccd = false; bool dShape = false, dType = false, dPose = false, dVel = false, dDamp = false, dGroup = false, listed = false; BodyID id; float damp[2]; std::vector<int> shapes; };
struct Hit { int a, b; float mag; float n[3]; int pts; };

struct Clock { double t; static double now() { return std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now().time_since_epoch()).count(); } };
// ---- 各阶段的线程时间：按任务名累计 ----
static bool gGyro = true; static bool gTimers = false; static constexpr int NJ = 32; static std::atomic<const char *> gJobName[NJ]; static std::atomic<uint32> gJobUs[NJ];
static void addJob(const char *n, double ms) { for (int i = 0; i < NJ; i++) { const char *c = gJobName[i].load(std::memory_order_acquire); if (!c) { const char *e = nullptr; if (gJobName[i].compare_exchange_strong(e, n)) c = n; else c = e; } if (c == n) { gJobUs[i].fetch_add((uint32)(ms * 1e3 + 0.5), std::memory_order_relaxed); return; } } }
// ---- 时间线：timers 开到 2 时记每个任务在哪条线程、几时开始几时结束，trace.ts 用 ----
struct Ev { const char *n; int th; float a, b; }; static int gTimerMode = 0; static Ev gEv[8192]; static std::atomic<int> gNEv, gNTh; static double gT0; static thread_local int tTh = -1;
static void ran(const char *n, double a) { double b = Clock::now(); if (gTimerMode == 2) { if (tTh < 0) tTh = gNTh.fetch_add(1); int i = gNEv.fetch_add(1); if (i < 8192) gEv[i] = {n, tTh, float(a - gT0), float(b - gT0)}; } addJob(n, b - a); }
template <class Base> struct Timed final : Base { using Base::Base; using JH = JobSystem::JobHandle; using JF = JobSystem::JobFunction;
  JH CreateJob(const char *n, ColorArg c, const JF &f, uint32 d = 0) override { if (!gTimers) return Base::CreateJob(n, c, f, d); return Base::CreateJob(n, c, [n, f] { double a = Clock::now(); f(); ran(n, a); }, d); }
  void CreateJobs(const char *n, ColorArg c, const JF &f, JH *o, uint32 k, uint32 d = 0) override { if (!gTimers) return Base::CreateJobs(n, c, f, o, k, d); Base::CreateJobs(n, c, [n, f] { double a = Clock::now(); f(); ran(n, a); }, o, k, d); } };

static JobSystem *gJobs = nullptr; static int gThreads = 1; static bool gSpin = false; static TempAllocatorImpl *gTemp = nullptr;
static float gFr[NS], gRe[NS], gTh[NS]; // 摩擦、弹性、门槛，按形状号
static double gPose[NB * 7]; static float gVel[NB * 6]; static int32_t gList[NB]; static float gArg[64]; static std::vector<float> gBuf;
static Hit gHit[NS]; static std::atomic<int> gNHit; static float gInvH = 60;
static std::vector<int> gLeaf; /* 只有一个形状的体，按 Jolt 体号直接查，不走虚函数 */
static inline int leafOf(const Body &b, const SubShapeID &s) { int q = gLeaf[b.GetID().GetIndex()]; return q >= 0 ? q : (int)b.GetShape()->GetSubShapeUserData(s); }
static const BodyLockInterface *gLock = nullptr;
static constexpr int HB = 32; static uint32 gStep = 0; struct Block { uint32 step; int at, end; }; static thread_local Block tHit = {0, 0, 0}; // 每条线程一次领 32 格，不然每条接触都在抢同一个计数器
static void hook(const SubShapeIDPair &k, Vec3Arg n, float l, uint32 pts) {
  const Body *a = gLock->TryGetBody(k.GetBody1ID()), *b = gLock->TryGetBody(k.GetBody2ID()); if (!a || !b) return; if (tHit.step != gStep || tHit.at == tHit.end) { int q = gNHit.fetch_add(HB, std::memory_order_relaxed); if (q + HB > NS) return; tHit = {gStep, q, q + HB}; for (int j = q; j < q + HB; j++) gHit[j].pts = -1; } int i = tHit.at++;
  Hit &h = gHit[i]; h.a = leafOf(*a, k.GetSubShapeID1()); h.b = leafOf(*b, k.GetSubShapeID2()); h.mag = l; h.pts = (int)pts; h.n[0] = n.GetX() * l; h.n[1] = n.GetY() * l; h.n[2] = n.GetZ() * l; if (h.a > h.b) { std::swap(h.a, h.b); for (float &v : h.n) v = -v; } }
static float mean(const float *t, const Body &a, const SubShapeID &x, const Body &b, const SubShapeID &y) { return 0.5f * (t[leafOf(a, x)] + t[leafOf(b, y)]); } // 和 Rapier 一样取平均

struct World {
  BPL bpl; OVB ovb; ObjectLayerPairFilterMask opf; PhysicsSystem ps; std::vector<Bod> B; std::vector<Shp> S; std::vector<int> fb, fs, dirty, statNew; std::vector<BodyID> kill; float cr = 0.02f, gyr = 0.05f; bool sleep = false; int sub = 1; bool first = true; int nHit = 0; bool adj = false; std::vector<int> head, next; std::vector<Hit> rep; float tm[6] = {}; EPhysicsUpdateError err = EPhysicsUpdateError::None; std::vector<int> pairs;
  World(const float *o) { // 0 速度迭代 1 位置迭代 2 子步 3 圆角 4 允许睡 5 陷入余量 6 预判距离 7 baumgarte 8 不许合并接触面
    B.resize(NB); S.resize(NS); gLeaf.assign(NB + NS / 2, -1); head.assign(NS, -1); for (int i = NB; i-- > 0;) fb.push_back(i); for (int i = NS; i-- > 0;) fs.push_back(i);
    ps.Init(NB + NS / 2, 0, 65536, 40960, bpl, ovb, opf); PhysicsSettings q = ps.GetPhysicsSettings(); q.mNumVelocitySteps = (uint)o[0]; q.mNumPositionSteps = (uint)o[1]; sub = (int)o[2]; cr = o[3]; gyr = o[15]; if (o[16] > 0) LargeIslandSplitter::cBatchSize = (uint)o[16]; if (o[17] > 0) LargeIslandSplitter::cSplitCombineTreshold = (uint)o[17]; sleep = o[4] != 0; q.mAllowSleeping = sleep; q.mPenetrationSlop = o[5]; q.mSpeculativeContactDistance = o[6]; q.mBaumgarte = o[7]; if (o[18] > 0) q.mMaxPenetrationDistance = o[18]; q.mUseManifoldReduction = o[8] == 0; gGyro = o[11] != 0; gBoxReject = o[12] != 0; gBoxSat = o[14] != 0; gPairBatch = std::max(1, std::min(16, (int)o[13])); if (o[9] > 0) { q.mBodyPairCacheMaxDeltaPositionSq = o[9] * o[9]; q.mBodyPairCacheCosMaxDeltaRotationDiv2 = std::cos(o[10] * 0.5f); }
    ps.SetPhysicsSettings(q); ps.SetGravity(Vec3(0, -9.81f, 0)); ps.SetCombineFriction([](const Body &a, const SubShapeID &x, const Body &b, const SubShapeID &y) { return mean(gFr, a, x, b, y); }); ps.SetCombineRestitution([](const Body &a, const SubShapeID &x, const Body &b, const SubShapeID &y) { return mean(gRe, a, x, b, y); }); }
  BodyInterface &bi() { return ps.GetBodyInterfaceNoLock(); }
  void touch(int b) { Bod &q = B[b]; if (!q.listed) { q.listed = true; dirty.push_back(b); } }
  int body(const float *a) { int i = fb.back(); fb.pop_back(); Bod &b = B[i]; b = Bod(); b.used = true; b.dynamic = a[0] != 0; b.ccd = a[1] != 0; b.damp[0] = a[2]; b.damp[1] = a[3]; for (int k = 0; k < 7; k++) gPose[i * 7 + k] = a[4 + k]; for (int k = 0; k < 6; k++) gVel[i * 6 + k] = b.dynamic ? a[11 + k] : 0; b.dShape = true; touch(i); return i; }
  void dropBody(int i) { Bod &b = B[i]; if (b.made) kill.push_back(b.id); b.used = false; b.made = false; b.shapes.clear(); fb.push_back(i); }
  int shape(const float *a, const float *pts, int n) { // 0 体 1 种类 2-4 半边长 5-11 位姿 12 质量 13-15 惯量 16 摩擦 17 弹性 18 门槛，组另给
    int i = fs.back(); fs.pop_back(); Shp &s = S[i]; s.used = true; s.body = (int)a[0]; int kind = (int)a[1]; Vec3 h(a[2], a[3], a[4]); for (int k = 0; k < 7; k++) s.local[k] = a[5 + k]; s.mass = a[12]; s.inertia = Vec3::sMax(Vec3(a[13], a[14], a[15]), Vec3::sReplicate(a[12] * gyr * gyr)); /* 三厘米的小件夹在板子和地面中间会每步乱转，惯量半径垫到 gyr 米 */ gFr[i] = a[16]; gRe[i] = a[17]; gTh[i] = a[18]; s.groups = 0;
    auto box = [&](Vec3 e) { BoxShape *q = new BoxShape(e, min(cr, 0.5f * e.ReduceMin())); q->SetUserData(i); return q; };
    if (kind == 2) { SphereShape *q = new SphereShape(h.GetX()); q->SetUserData(i); s.leaf = q; }
    else if (kind == 1) { Array<Vec3> P; P.reserve(n / 3); for (int k = 0; k < n; k += 3) P.push_back(Vec3(pts[k], pts[k + 1], pts[k + 2])); ConvexHullShapeSettings cs(P, cr); auto r = cs.Create(); if (r.HasError()) s.leaf = box(Vec3::sMax(h, Vec3::sReplicate(0.01f))); else { s.leaf = r.Get(); s.leaf->SetUserData(i); } }
    else if (kind == 3) { StaticCompoundShapeSettings cs; for (int k = 0; k < n; k += 10) cs.AddShape(Vec3(pts[k], pts[k + 1], pts[k + 2]), Quat(pts[k + 3], pts[k + 4], pts[k + 5], pts[k + 6]).Normalized(), box(Vec3(pts[k + 7], pts[k + 8], pts[k + 9]))); if (n == 10) { auto r = RotatedTranslatedShapeSettings(cs.mSubShapes[0].mPosition, cs.mSubShapes[0].mRotation, cs.mSubShapes[0].mShapePtr).Create(); s.leaf = r.Get(); } else s.leaf = cs.Create().Get(); }
    else s.leaf = box(h);
    if (kind != 3 && s.mass > 0) { float v = s.leaf->GetVolume(); if (v > 1e-9f) static_cast<ConvexShape *>(s.leaf.GetPtr())->SetDensity(s.mass / v); }
    if (s.body >= 0) { B[s.body].shapes.push_back(i); B[s.body].dShape = true; touch(s.body); } else statNew.push_back(i); return i; }
  void dropShape(int i) { Shp &s = S[i]; if (!s.used) return; if (s.body >= 0) { auto &L = B[s.body].shapes; auto it = std::find(L.begin(), L.end(), i); if (it != L.end()) { L.erase(it); B[s.body].dShape = true; touch(s.body); } } else if (!s.stat.IsInvalid()) { kill.push_back(s.stat); s.stat = BodyID(); } s.leaf = nullptr; s.used = false; fs.push_back(i); }
  void groups(int i, int g) { Shp &s = S[i]; if (s.groups == g) return; s.groups = g; if (s.body >= 0) { B[s.body].dGroup = true; touch(s.body); } else if (!s.stat.IsInvalid()) bi().SetObjectLayer(s.stat, layerOf(g, false)); }
  // 一个体的形状、质心、质量惯量
  Ref<Shape> build(Bod &b, MassProperties &mp) {
    Vec3 C = Vec3::sZero(); float M = 0; for (int i : b.shapes) { Shp &s = S[i]; M += s.mass; C += s.mass * Vec3(s.local[0], s.local[1], s.local[2]); } if (M > 0) C /= M; Mat44 I = Mat44::sZero();
    for (int i : b.shapes) { Shp &s = S[i]; if (s.mass <= 0) continue; Mat44 R = Mat44::sRotation(Quat(s.local[3], s.local[4], s.local[5], s.local[6]).Normalized()); Vec3 d = Vec3(s.local[0], s.local[1], s.local[2]) - C; Mat44 J = R.Multiply3x3(Mat44::sScale(s.inertia)).Multiply3x3RightTransposed(R); float dd = d.LengthSq(); for (int c = 0; c < 3; c++) { Vec3 k = J.GetColumn3(c) - s.mass * d[c] * d; k.SetComponent(c, k[c] + s.mass * dd); I.SetColumn3(c, I.GetColumn3(c) + k); } }
    mp.mMass = M > 0 ? M : 1; mp.mInertia = M > 0 ? I : Mat44::sScale(1.0f); mp.mInertia(3, 3) = 1; Ref<Shape> r; if (b.shapes.empty()) return new EmptyShape();
    bool id0 = true; { const float *l = S[b.shapes[0]].local; id0 = Vec3(l[0], l[1], l[2]).IsNearZero(1e-12f) && std::abs(l[6]) > 0.9999999f; }
    if (b.shapes.size() == 1) { Shp &s = S[b.shapes[0]]; if (id0) r = s.leaf; else r = new RotatedTranslatedShape(Vec3(s.local[0], s.local[1], s.local[2]), Quat(s.local[3], s.local[4], s.local[5], s.local[6]).Normalized(), s.leaf); }
    else { StaticCompoundShapeSettings cs; for (int i : b.shapes) { Shp &s = S[i]; cs.AddShape(Vec3(s.local[0], s.local[1], s.local[2]), Quat(s.local[3], s.local[4], s.local[5], s.local[6]).Normalized(), s.leaf); } auto q = cs.Create(*gTemp); if (q.HasError()) { fprintf(stderr, "compound: %s\n", q.GetError().c_str()); return new EmptyShape(); } r = q.Get(); }
    if (M > 0 && !(r->GetCenterOfMass() - C).IsNearZero(1e-8f)) r = new OffsetCenterOfMassShape(r, C - r->GetCenterOfMass()); return r; }
  int grp(Bod &b) { return b.shapes.empty() ? 0 : S[b.shapes.back()].groups; }
  void flush() {
    BodyInterface &I = bi(); if (!kill.empty()) { I.RemoveBodies(kill.data(), (int)kill.size()); I.DestroyBodies(kill.data(), (int)kill.size()); kill.clear(); }
    std::vector<BodyID> addS, addD, chg; std::vector<ObjectLayer> chgL; const BodyLockInterface &L = ps.GetBodyLockInterfaceNoLock();
    for (int i : statNew) { Shp &s = S[i]; if (!s.used || s.body >= 0 || !s.stat.IsInvalid()) continue; BodyCreationSettings c(s.leaf, RVec3(s.local[0], s.local[1], s.local[2]), Quat(s.local[3], s.local[4], s.local[5], s.local[6]).Normalized(), EMotionType::Static, layerOf(s.groups, false)); Body *b = I.CreateBody(c); if (!b) { err = EPhysicsUpdateError(int(err) | 64); continue; } s.stat = b->GetID(); gLeaf[s.stat.GetIndex()] = i; addS.push_back(s.stat); } statNew.clear();
    for (int i : dirty) { Bod &b = B[i]; b.listed = false; if (!b.used) continue; const double *P = gPose + i * 7; const float *v = gVel + i * 6; RVec3 p((Real)P[0], (Real)P[1], (Real)P[2]); Quat q = Quat((float)P[3], (float)P[4], (float)P[5], (float)P[6]).Normalized(); EMotionType mt = b.dynamic ? EMotionType::Dynamic : EMotionType::Static; Vec3 lv(v[0], v[1], v[2]), av(v[3], v[4], v[5]);
      if (!b.made) { MassProperties mp; Ref<Shape> s = build(b, mp); BodyCreationSettings c(s, p, q, mt, layerOf(grp(b), b.dynamic)); c.mAllowDynamicOrKinematic = true; c.mOverrideMassProperties = EOverrideMassProperties::MassAndInertiaProvided; c.mMassPropertiesOverride = mp; c.mAllowSleeping = sleep; c.mLinearDamping = b.damp[0]; c.mAngularDamping = b.damp[1]; c.mMotionQuality = b.ccd ? EMotionQuality::LinearCast : EMotionQuality::Discrete; c.mGravityFactor = b.shapes.empty() ? 0.0f : 1.0f; c.mUseManifoldReduction = b.shapes.size() <= 1; c.mLinearVelocity = lv; c.mAngularVelocity = av; c.mUserData = i; c.mMaxAngularVelocity = 100; c.mApplyGyroscopicForce = gGyro; // Jolt 默认不算陀螺力矩，不对称的块在空中就翻得不对
        Body *o = I.CreateBody(c); if (!o) { err = EPhysicsUpdateError(int(err) | 64); continue; } b.id = o->GetID(); b.made = true; gLeaf[b.id.GetIndex()] = b.shapes.size() == 1 ? b.shapes[0] : -1; (b.dynamic ? addD : addS).push_back(b.id); }
      else { Body *o = L.TryGetBody(b.id);
        if (b.dShape) { gLeaf[b.id.GetIndex()] = b.shapes.size() == 1 ? b.shapes[0] : -1; MassProperties mp; Ref<Shape> s = build(b, mp); I.SetShape(b.id, s, false, EActivation::DontActivate); MotionProperties *m = o->GetMotionPropertiesUnchecked(); m->SetMassProperties(EAllowedDOFs::All, mp); m->SetGravityFactor(b.shapes.empty() ? 0.0f : 1.0f); I.SetUseManifoldReduction(b.id, b.shapes.size() <= 1); }
        if (b.dPose) I.SetPositionAndRotation(b.id, p, q, EActivation::DontActivate);
        if (b.dType) I.SetMotionType(b.id, mt, b.dynamic ? EActivation::Activate : EActivation::DontActivate);
        ObjectLayer l = layerOf(grp(b), b.dynamic); if (o->GetObjectLayer() != l) { chg.push_back(b.id); chgL.push_back(l); I.InvalidateContactCache(b.id); }
        if (b.dDamp) { MotionProperties *m = o->GetMotionPropertiesUnchecked(); m->SetLinearDamping(b.damp[0]); m->SetAngularDamping(b.damp[1]); } if ((b.dVel || b.dType) && b.dynamic) { o->SetLinearVelocityClamped(lv); o->SetAngularVelocityClamped(av); } }
      b.dShape = b.dType = b.dPose = b.dVel = b.dDamp = b.dGroup = false; } dirty.clear(); if (!chg.empty()) I.SetObjectLayers(chg.data(), chgL.data(), (int)chg.size());
    if (!addS.empty()) { auto h = I.AddBodiesPrepare(addS.data(), (int)addS.size()); I.AddBodiesFinalize(addS.data(), (int)addS.size(), h, EActivation::DontActivate); } if (!addD.empty()) { auto h = I.AddBodiesPrepare(addD.data(), (int)addD.size()); I.AddBodiesFinalize(addD.data(), (int)addD.size(), h, EActivation::Activate); }
    if (first) { first = false; ps.OptimizeBroadPhase(); } }
  void step(float h) {
    double a = Clock::now(); gNEv.store(0); gT0 = a; flush(); double b = Clock::now(); gNHit.store(0); gStep++; gInvH = sub / h; gLock = &ps.GetBodyLockInterfaceNoLock(); gContactImpulseHook = hook; if (gSpin) gSpinWhile.store(1); int e = (int)ps.Update(h, sub, gTemp, gJobs); if (gSpin) gSpinWhile.store(0); if (e) err = EPhysicsUpdateError(int(err) | e); double c = Clock::now();
    nHit = min(gNHit.load(), NS); // 线程交上来的次序不定。要报的才排序，结果就每次一样；同一对形状可能分成几个面（地面是许多盒子），过四分之一门槛的先留下，合起来再比
    rep.clear(); for (int i = 0; i < nHit; i++) { const Hit &k = gHit[i]; if (k.pts < 0) continue; float th = min(gTh[k.a], gTh[k.b]); if (k.mag * gInvH > 0.25f * th) rep.push_back(k); }
    std::sort(rep.begin(), rep.end(), [](const Hit &x, const Hit &y) { return x.a != y.a ? x.a < y.a : x.b != y.b ? x.b < y.b : x.n[0] != y.n[0] ? x.n[0] < y.n[0] : x.n[1] != y.n[1] ? x.n[1] < y.n[1] : x.n[2] < y.n[2]; });
    { size_t o = 0, N = rep.size(); for (size_t i = 0; i < N;) { Hit k = rep[i]; size_t j = i + 1; for (; j < N && rep[j].a == k.a && rep[j].b == k.b; j++) { k.mag += rep[j].mag; for (int c = 0; c < 3; c++) k.n[c] += rep[j].n[c]; } i = j; k.mag *= gInvH / sub; for (float &v : k.n) v *= gInvH / sub; if (k.mag > min(gTh[k.a], gTh[k.b])) rep[o++] = k; } rep.resize(o); }
    adj = false; double d = Clock::now(); tm[0] = float(b - a); tm[1] = float(c - b); tm[2] = float(d - c); }
  void read(int n) { double a = Clock::now(); const BodyLockInterface &L = ps.GetBodyLockInterfaceNoLock(); for (int k = 0; k < n; k++) { int i = gList[k]; Bod &b = B[i]; if (!b.made) continue; const Body *o = L.TryGetBody(b.id); RVec3 p = o->GetPosition(); Quat q = o->GetRotation(); Vec3 v = o->GetLinearVelocity(), w = o->GetAngularVelocity(); double *P = gPose + i * 7; float *V = gVel + i * 6; P[0] = p.GetX(); P[1] = p.GetY(); P[2] = p.GetZ(); P[3] = q.GetX(); P[4] = q.GetY(); P[5] = q.GetZ(); P[6] = q.GetW(); V[0] = v.GetX(); V[1] = v.GetY(); V[2] = v.GetZ(); V[3] = w.GetX(); V[4] = w.GetY(); V[5] = w.GetZ(); } tm[3] = float(Clock::now() - a); }
  int touching(int s, int32_t *out, int cap) { if (!adj) { adj = true; std::fill(head.begin(), head.end(), -1); next.resize(nHit * 2 + 2); for (int i = 0; i < nHit; i++) { if (gHit[i].pts < 0) continue; next[i * 2] = head[gHit[i].a]; head[gHit[i].a] = i * 2; next[i * 2 + 1] = head[gHit[i].b]; head[gHit[i].b] = i * 2 + 1; } } int n = 0; for (int e = head[s]; e >= 0 && n < cap; e = next[e]) { const Hit &h = gHit[e >> 1]; if (h.pts <= 0) continue; out[n++] = (e & 1) ? h.a : h.b; } return n; }
};

// ---- 射线和人形胶囊：游戏里现在不在物理线程上做，这里证明能做、要多久 ----
struct MaskF final : ObjectLayerFilter { uint32 l; explicit MaskF(uint32 x) : l(x) {} bool ShouldCollide(ObjectLayer o) const override { ObjectLayerPairFilterMask f; return f.ShouldCollide(l, o); } };
/** n 条射线，buf 里每条 6 个数（起点、终点减起点）；结果写回每条的前两个：走到几成（没中是 -1）、形状号 */
API void w_rays(World *w, int n, int g) { w->flush(); MaskF f(layerOf(g, true)); const NarrowPhaseQuery &q = w->ps.GetNarrowPhaseQueryNoLock(); const BodyLockInterface &L = w->ps.GetBodyLockInterfaceNoLock(); for (int i = 0; i < n; i++) { float *p = &gBuf[i * 6]; RayCastResult r; bool hit = q.CastRay(RRayCast(RVec3(p[0], p[1], p[2]), Vec3(p[3], p[4], p[5])), r, {}, f); p[0] = hit ? r.mFraction : -1; p[1] = hit ? (float)leafOf(*L.TryGetBody(r.mBodyID), r.mSubShapeID2) : -1; } }
/** 人形胶囊（1.8 米高）往 arg[0..2] 的速度走一步；会贴地、会上台阶、会推东西。返回 0 踩着地 1 坡太陡 2 没支撑 3 半空；位置写回 arg[0..2] */
API int w_walk(World *w, float h, int reset) { static Ref<CharacterVirtual> c; if (reset) { Ref<CharacterVirtualSettings> s = new CharacterVirtualSettings(); s->mShape = new RotatedTranslatedShape(Vec3(0, 0.9f, 0), Quat::sIdentity(), new CapsuleShape(0.6f, 0.3f)); s->mMass = 75; s->mMaxSlopeAngle = 0.87f; c = new CharacterVirtual(s, RVec3(gArg[0], gArg[1], gArg[2]), Quat::sIdentity(), 0, &w->ps); return 3; }
  Vec3 v(gArg[0], gArg[1], gArg[2]), g(0, -9.81f, 0); MaskF f(layerOf(0x0002ffff, true)); float y = c->GetGroundState() == CharacterBase::EGroundState::OnGround ? 0 : c->GetLinearVelocity().GetY() - 9.81f * h; c->SetLinearVelocity(Vec3(v.GetX(), y, v.GetZ())); CharacterVirtual::ExtendedUpdateSettings u; c->ExtendedUpdate(h, g, u, {}, f, {}, {}, *gTemp); RVec3 p = c->GetPosition(); gArg[0] = p.GetX(); gArg[1] = p.GetY(); gArg[2] = p.GetZ(); return (int)c->GetGroundState(); }

API float *j_arg() { return gArg; } API double *j_pose() { return gPose; } API float *j_vel() { return gVel; } API int32_t *j_list() { return gList; } API float *j_buf(int n) { if ((int)gBuf.size() < n) gBuf.resize(n); return gBuf.data(); }
API void j_init(int threads, int spin, int timers) {
  static bool up = false; gTimers = timers != 0; gTimerMode = timers; gSpin = spin != 0; if (!up) { up = true; RegisterDefaultAllocator(); Factory::sInstance = new Factory(); RegisterTypes(); gTemp = new TempAllocatorImpl(96 * 1024 * 1024); }
  if (gJobs && threads == gThreads) return; delete gJobs; gThreads = threads;
#ifdef __EMSCRIPTEN_PTHREADS__
  gJobs = threads > 1 ? (JobSystem *)new Timed<JobSystemThreadPool>(2048, 8, threads - 1) : (JobSystem *)new Timed<JobSystemThreadPool>(2048, 8, 0);
#elif defined(__EMSCRIPTEN__)
  gJobs = new Timed<JobSystemSingleThreaded>(2048);
#else
  gJobs = new Timed<JobSystemThreadPool>(2048, 8, threads - 1);
#endif
}
API World *w_new() { return new World(gArg); } API void w_free(World *w) { delete w; }
API int w_body(World *w) { return w->body(gArg); } API void w_dropBody(World *w, int i) { w->dropBody(i); }
API void w_type(World *w, int i, int d) { Bod &b = w->B[i]; b.dynamic = d; b.dType = true; if (!d) for (int k = 0; k < 6; k++) gVel[i * 6 + k] = 0; w->touch(i); }
API void w_poseSet(World *w, int i) { w->B[i].dPose = true; w->touch(i); } API void w_damp(World *w, int i, float l, float a) { Bod &b = w->B[i]; b.damp[0] = l; b.damp[1] = a; b.dDamp = true; w->touch(i); }
API float w_mass(World *w, int i) { float m = 0; for (int s : w->B[i].shapes) m += w->S[s].mass; return m; }
API void w_velSet(World *w, int n) { for (int k = 0; k < n; k++) { int i = gList[k]; w->B[i].dVel = true; w->touch(i); } }
API int w_shape(World *w, int g, int n) { int i = w->shape(gArg, gBuf.data(), n); w->S[i].groups = g; return i; } API void w_dropShape(World *w, int i) { w->dropShape(i); } API void w_groups(World *w, int i, int g) { w->groups(i, g); }
API void w_step(World *w, float h) { w->step(h); } API void w_read(World *w, int n) { w->read(n); }
API int w_reports(World *w) { int n = (int)w->rep.size(); float *o = j_buf(n * 6 + 6); for (int i = 0; i < n; i++) { const Hit &h = w->rep[i]; o[i * 6] = (float)h.a; o[i * 6 + 1] = (float)h.b; o[i * 6 + 2] = h.mag; o[i * 6 + 3] = h.n[0]; o[i * 6 + 4] = h.n[1]; o[i * 6 + 5] = h.n[2]; } return n; }
API int w_touching(World *w, int s) { return w->touching(s, (int32_t *)j_buf(4096), 4096); }
/** 数写在 arg：0-3 同步、解算、收撞击、读回的毫秒；4 接触面 5 接触点 6 体 7 出过的错 */
API void w_stats(World *w) { for (int i = 0; i < 4; i++) gArg[i] = w->tm[i]; int p = 0, u = 0; for (int i = 0; i < w->nHit; i++) if (gHit[i].pts >= 0) { p += gHit[i].pts; u++; } gArg[4] = (float)u; gArg[5] = (float)p; gArg[6] = (float)w->ps.GetNumBodies(); gArg[7] = (float)(int)w->err; }
API const char *j_jobName(int i) { return i < NJ ? gJobName[i].load() : nullptr; } API float j_jobMs(int i) { return i < NJ ? gJobUs[i].exchange(0) * 1e-3f : 0; }
/** 时间线：第 i 条写进 arg（线程、开始、结束毫秒），返回名字；没有了返回 0 */ API const char *j_event(int i) { if (i >= min(gNEv.load(), 8192)) return nullptr; gArg[0] = (float)gEv[i].th; gArg[1] = gEv[i].a; gArg[2] = gEv[i].b; return gEv[i].n; }
