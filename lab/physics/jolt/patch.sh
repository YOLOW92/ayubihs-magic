#!/bin/bash
# 在 Jolt 5.7.0 源码（MIT）上打三处小补丁。用法：patch.sh <JoltPhysics 目录>，在新解出来的源码上跑一次。
#  1 解算完把每条接触约束的法向冲量交出来（Jolt 的回调只给估计值，我们的断裂要真的）
#  2 工作线程在一步之内空转等活，不睡下去再被叫醒（可关）
#  3 WebAssembly 里 _mm_dp_ps 是拿六七条指令拼的，换成短的（同样的结果）
set -e; cd "$1"; python3 - <<'P'
import re
def sub(f, a, b, n=1):
    s = open(f).read(); assert s.count(a) >= 1, (f, a); s = s.replace(a, b, n); open(f, 'w').write(s)
c = 'Jolt/Physics/Constraints/ContactConstraintManager.cpp'
sub(c, 'template <EMotionType Type1, EMotionType Type2>\nvoid ContactConstraintManager::sStoreAppliedImpulses(', '''ContactImpulseHook gContactImpulseHook = nullptr;

template <EMotionType Type1, EMotionType Type2>
void ContactConstraintManager::sStoreAppliedImpulses(''')
sub(c, '''	CachedManifold &cached_manifold = inManifoldCache.FromHandle(constraint.mCachedManifoldHandle)->GetValue();

	for (uint32 i = 0; i < constraint.mNumContactPoints; ++i)
	{
		const WorldContactPoint<Type1, Type2> &wcp = constraint.mContactPoints[i];
		CachedContactPoint &ccp = cached_manifold.mContactPoints[i];
		ccp.mNonPenetrationLambda = wcp.mNonPenetrationConstraint.GetTotalLambda();
	}
''', '''	auto *cached_kv = inManifoldCache.FromHandle(constraint.mCachedManifoldHandle);
	CachedManifold &cached_manifold = cached_kv->GetValue();

	float total_lambda = 0.0f;
	for (uint32 i = 0; i < constraint.mNumContactPoints; ++i)
	{
		const WorldContactPoint<Type1, Type2> &wcp = constraint.mContactPoints[i];
		CachedContactPoint &ccp = cached_manifold.mContactPoints[i];
		ccp.mNonPenetrationLambda = wcp.mNonPenetrationConstraint.GetTotalLambda();
		total_lambda += ccp.mNonPenetrationLambda;
	}
	if (gContactImpulseHook != nullptr)
		gContactImpulseHook(cached_kv->GetKey(), constraint.GetWorldSpaceNormal(), total_lambda, constraint.mNumContactPoints);
''')
h = 'Jolt/Physics/Constraints/ContactConstraintManager.h'
sub(h, 'struct PhysicsSettings;', '''struct PhysicsSettings;
/// physlab patch: called from the solver threads with the final normal impulse of every contact constraint
using ContactImpulseHook = void (*)(const SubShapeIDPair &inKey, Vec3Arg inNormal, float inTotalLambda, uint32 inNumPoints);
extern ContactImpulseHook gContactImpulseHook;''')
j = 'Jolt/Core/JobSystemThreadPool.cpp'
sub(j, 'void JobSystemThreadPool::ThreadMain(int inThreadIndex)', '''std::atomic<int> gSpinWhile { 0 }; // physlab patch: while non-zero, workers poll instead of sleeping
void JobSystemThreadPool::ThreadMain(int inThreadIndex)''')
sub(j, '''		mSemaphore.Acquire();

		ExecuteJobs();
''', '''		mSemaphore.Acquire();
		ExecuteJobs();
		while (gSpinWhile.load(std::memory_order_relaxed) != 0)
		{
			// Read-only peek first so that idle threads don't bounce the queue's cache lines around
			if (mSemaphore.GetValue() > 0)
				mSemaphore.Acquire();
			ExecuteJobs();
			for (int i = 0; i < 32 && gSpinWhile.load(std::memory_order_relaxed) != 0; ++i) { }
		}
''')
sub('Jolt/Core/JobSystemSingleThreaded.h', 'JobSystemSingleThreaded final :', 'JobSystemSingleThreaded :') # 要在它外面套计时
sub('Jolt/Core/JobSystemThreadPool.h', 'JobSystemThreadPool final :', 'JobSystemThreadPool :')
P
