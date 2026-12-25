#!/bin/bash
# 在 Jolt 5.7.0 源码（MIT）上打三处小补丁。用法：patch.sh <JoltPhysics 目录>，在新解出来的源码上跑一次。
#  1 解算完把每条接触约束的法向冲量交出来（Jolt 的回调只给估计值，我们的断裂要真的）
#  2 工作线程在一步之内空转等活，不睡下去再被叫醒（可关）
#  3 WebAssembly 里 _mm_dp_ps 是拿六七条指令拼的，换成短的（同样的结果）
set -e; W=$(cd "$(dirname "$0")"; pwd); cd "$1"; cp "$W/boxbox.h" Jolt/Physics/; python3 - <<'P'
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
# 4 盒对盒先判离（boxbox.h）；5 从队列里一次取八对，少抢一点
p = 'Jolt/Physics/PhysicsSystem.cpp'
sub(p, 'JPH_NAMESPACE_BEGIN', '#include "boxbox.h"\n\nJPH_NAMESPACE_BEGIN\n\nbool gBoxReject = true, gBoxSat = true; int gPairBatch = 8;')
sub(p, '''	// Check if the contact points from the previous frame are reusable and if so copy them
	bool pair_handled = false;''', '''	if (gBoxReject && sBoxesApart(*body1, *body2, mPhysicsSettings.mSpeculativeContactDistance))
		return;

	// Check if the contact points from the previous frame are reusable and if so copy them
	bool pair_handled = false;''')
sub(p, '''				// Copy the body pair out of the buffer
				const BodyPair bp = context->mBodyPairs[read_queue_idx * ioStep->mMaxBodyPairsPerQueue + pair_idx % ioStep->mMaxBodyPairsPerQueue];
''', '''				// Copy the body pairs out of the buffer
				BodyPair bp[16];
				uint32 num_bp = min(uint32(queue.mWriteIdx) - pair_idx, uint32(gPairBatch));
				if (num_bp > uint32(gPairBatch)) num_bp = 1; // Other threads moved the read index past our copy, the exchange below fails
				for (uint32 i = 0; i < num_bp; ++i)
					bp[i] = context->mBodyPairs[read_queue_idx * ioStep->mMaxBodyPairsPerQueue + (pair_idx + i) % ioStep->mMaxBodyPairsPerQueue];
''')
sub(p, 'if (queue.mReadIdx.compare_exchange_strong(pair_idx, pair_idx + 1))', 'if (queue.mReadIdx.compare_exchange_strong(pair_idx, pair_idx + num_bp))')
sub(p, '					ProcessBodyPair(contact_allocator, bp);', '					for (uint32 i = 0; i < num_bp; ++i)\n						ProcessBodyPair(contact_allocator, bp[i]);')
# 6 接触约束的编号和位置：原来每条接触都抢一次全局计数器，改成一次领 32 个，用不完的空位在收尾时挤掉
sub(h, '''		EPhysicsUpdateError		mErrors = EPhysicsUpdateError::None;								///< Errors reported on this allocator
''', '''		EPhysicsUpdateError		mErrors = EPhysicsUpdateError::None;								///< Errors reported on this allocator
		uint32					mConstraintIdx = 0, mConstraintIdxEnd = 0, mConstraintOffset = 0;	///< physlab: block of constraints reserved by this allocator
''')
sub(h, '''	/// Handle used to keep track of the current body pair
	using BodyPairHandle''', '''	/// physlab: hand back the unused part of the reserved block / squeeze out all unused slots (single threaded, before building islands)
	void						FinishAllocator(ContactAllocator &ioContactAllocator);
	void						CompactConstraints(IslandBuilder &ioIslandBuilder);

	/// Handle used to keep track of the current body pair
	using BodyPairHandle''')
sub(h, 'class PhysicsUpdateContext;', 'class PhysicsUpdateContext;\nclass IslandBuilder;')
sub(h, 'CreateConstraint(bool &ioActivateAndLinkBodies', 'CreateConstraint(ContactAllocator &ioContactAllocator, bool &ioActivateAndLinkBodies')
sub(h, '''	/// Context used for this physics update
	PhysicsUpdateContext *		mUpdateContext;
''', '''	/// Context used for this physics update
	PhysicsUpdateContext *		mUpdateContext;

	/// physlab: unused constraint slots of this step
	static constexpr uint32		cConstraintBlock = 32;
	static constexpr uint32		cConstraintStride = (cMaxConstraintSize + 15) & ~uint32(15);
	static constexpr uint32		cMaxHoles = 16384;
	struct Hole					{ uint32 mBegin, mEnd; };
	Array<Hole>					mHoles;
	atomic<uint32>				mNumHoles { 0 };
''')
sub(c, 'ContactConstraintManager::CreateConstraint(bool &ioActivateAndLinkBodies', 'ContactConstraintManager::CreateConstraint(ContactAllocator &ioContactAllocator, bool &ioActivateAndLinkBodies')
sub(c, 'CreateConstraint<Type1, Type2>(link_bodies,', 'CreateConstraint<Type1, Type2>(ioContactAllocator, link_bodies,')
sub(c, 'CreateConstraint<Type1, Type2>(ioActivateAndLinkBodies,', 'CreateConstraint<Type1, Type2>(ioContactAllocator, ioActivateAndLinkBodies,')
sub(c, '''	uint64 constraint_idx_and_constraint_offset = mNumConstraintsAndNextConstraintOffset.fetch_add((uint64(constraint_size) << 32) + 1, memory_order_relaxed);
	uint32 constraint_idx = uint32(constraint_idx_and_constraint_offset);
	if (constraint_idx >= mMaxConstraints)
		return nullptr;
''', '''	if (ioContactAllocator.mConstraintIdx == ioContactAllocator.mConstraintIdxEnd)
	{
		uint64 block = mNumConstraintsAndNextConstraintOffset.fetch_add((uint64(cConstraintBlock * cConstraintStride) << 32) + cConstraintBlock, memory_order_relaxed);
		uint32 first = uint32(block);
		if (first >= mMaxConstraints)
			return nullptr;
		ioContactAllocator.mConstraintIdx = first;
		ioContactAllocator.mConstraintIdxEnd = min(first + cConstraintBlock, mMaxConstraints);
		ioContactAllocator.mConstraintOffset = uint32(block >> 32);
	}
	uint32 constraint_idx = ioContactAllocator.mConstraintIdx++;
	uint32 constraint_offset = ioContactAllocator.mConstraintOffset;
	ioContactAllocator.mConstraintOffset += constraint_size;
''')
sub(c, '''	uint32 constraint_offset = uint32(constraint_idx_and_constraint_offset >> 32);
	JPH_ASSERT(constraint_offset + constraint_size <= mMaxConstraints * cMaxConstraintSize);
''', '')
sub(c, 'mTempAllocator->Allocate(mMaxConstraints * cMaxConstraintSize)', 'mTempAllocator->Allocate(mMaxConstraints * cConstraintStride)')
sub(c, 'mTempAllocator->Free(mConstraints, mMaxConstraints * cMaxConstraintSize)', 'mTempAllocator->Free(mConstraints, mMaxConstraints * cConstraintStride)')
sub(c, 'bool ContactConstraintManager::WereBodiesInContact(', '''void ContactConstraintManager::FinishAllocator(ContactAllocator &ioContactAllocator)
{
	if (ioContactAllocator.mConstraintIdx != ioContactAllocator.mConstraintIdxEnd)
	{
		uint32 i = mNumHoles.fetch_add(1, memory_order_relaxed);
		if (i >= cMaxHoles) { Trace("physlab: out of hole slots"); std::abort(); }
		mHoles[i] = { ioContactAllocator.mConstraintIdx, ioContactAllocator.mConstraintIdxEnd };
		ioContactAllocator.mConstraintIdx = ioContactAllocator.mConstraintIdxEnd;
	}
}

void ContactConstraintManager::CompactConstraints(IslandBuilder &ioIslandBuilder)
{
	uint32 num_holes = mNumHoles.exchange(0), num = GetNumConstraints(), unused = 0;
	if (num_holes == 0)
		return;
	QuickSort(mHoles.begin(), mHoles.begin() + num_holes, [](const Hole &inA, const Hole &inB) { return inA.mBegin < inB.mBegin; });
	for (uint32 i = 0; i < num_holes; ++i)
		unused += mHoles[i].mEnd - mHoles[i].mBegin;
	uint32 new_num = num - unused, last_hole = num_holes, src = num; // src: one past the slot we take the next constraint from
	for (uint32 i = 0; i < num_holes; ++i)
		for (uint32 dst = mHoles[i].mBegin; dst < mHoles[i].mEnd && dst < new_num; ++dst)
		{
			while (last_hole > 0 && src == mHoles[last_hole - 1].mEnd)
				src = mHoles[--last_hole].mBegin;
			--src;
			mConstraintIdxToOffset[dst] = mConstraintIdxToOffset[src];
			ioIslandBuilder.MoveContactLink(src, dst);
		}
	mNumConstraintsAndNextConstraintOffset = new_num;
}

bool ContactConstraintManager::WereBodiesInContact(''')
sub(c, 'mMaxConstraints = min(', 'mHoles.resize(cMaxHoles);\n	mMaxConstraints = min(')
i = 'Jolt/Physics/IslandBuilder.h'
sub(i, '	void					LinkContact(uint32 inContactIndex, uint32 inIndexInActiveBodyList);', '	void					LinkContact(uint32 inContactIndex, uint32 inIndexInActiveBodyList);\n\n	/// physlab: contact inFrom gets renumbered to inTo\n	void					MoveContactLink(uint32 inFrom, uint32 inTo)					{ mContactLinks[inTo] = mContactLinks[inFrom]; }')
sub(p, '						sFinalizeContactAllocator(*ioStep, contact_allocator);', '						mContactManager.FinishAllocator(contact_allocator);\n						sFinalizeContactAllocator(*ioStep, contact_allocator);')
sub(p, '	mIslandBuilder.Finalize(mBodyManager', '	mContactManager.CompactConstraints(mIslandBuilder);\n	mIslandBuilder.Finalize(mBodyManager')
# 7 岛：半空里的碎块一块就是一座岛，几千座一座一座地抢编号。岛按大小排过序，排到小的就一次领 16 座
for v in ('Velocity', 'Position'):
    sub(p, 'uint32 island_idx = ioStep->mSolve%sConstraintsNextIsland++;' % v, '''if (next_island == end_island)
			{
				uint32 batch = 1, peek = ioStep->mSolve%sConstraintsNextIsland.load(memory_order_relaxed);
				if (peek < mIslandBuilder.GetNumIslands())
				{
					uint32 *b, *e;
					mIslandBuilder.GetContactsInIsland(peek, b, e);
					if (e - b <= 8)
						batch = 16;
				}
				next_island = ioStep->mSolve%sConstraintsNextIsland.fetch_add(batch);
				end_island = next_island + batch;
			}
			uint32 island_idx = next_island++;''' % (v, v))
s = open(p).read(); a = '	bool check_islands = true, check_split_islands = mPhysicsSettings.mUseLargeIslandSplitter;\n'; assert s.count(a) == 2, s.count(a); open(p, 'w').write(s.replace(a, a + '	uint32 next_island = 0, end_island = 0;\n'))
# 8 一批体一起换层（停稳、醒来都要换）：一个一个换，宽相位的树会长出一串只有一个体的枝
b = 'Jolt/Physics/Body/BodyInterface'
sub(b + '.h', '	ObjectLayer					GetObjectLayer(const BodyID &inBodyID) const; ///<', '	void						SetObjectLayers(BodyID *ioBodies, const ObjectLayer *inLayers, int inNumber); ///< physlab: no locking, shuffles ioBodies\n	ObjectLayer					GetObjectLayer(const BodyID &inBodyID) const; ///<')
sub(b + '.cpp', 'void BodyInterface::SetObjectLayer(', '''void BodyInterface::SetObjectLayers(BodyID *ioBodies, const ObjectLayer *inLayers, int inNumber)
{
	int num = 0;
	for (int i = 0; i < inNumber; ++i)
	{
		Body *body = mBodyLockInterface->TryGetBody(ioBodies[i]);
		if (body == nullptr || body->GetObjectLayer() == inLayers[i])
			continue;
		body->SetObjectLayerInternal(inLayers[i], mBodyManager->GetBroadPhaseLayerInterface());
		if (body->IsInBroadPhase())
			ioBodies[num++] = body->GetID();
	}
	mBroadPhase->NotifyBodiesLayerChanged(ioBodies, num);
}

void BodyInterface::SetObjectLayer(''')
# 9 盒对盒的专用求接触（boxbox.h），登记在 RegisterTypes 里最后
r = 'Jolt/RegisterTypes.cpp'
sub(r, 'JPH_NAMESPACE_BEGIN', '#include "Physics/boxbox.h"\n\nJPH_NAMESPACE_BEGIN')
sub(r, '	EmptyShape::sRegister();', '	EmptyShape::sRegister();\n	CollisionDispatch::sRegisterCollideShape(EShapeSubType::Box, EShapeSubType::Box, sCollideBoxVsBox);')
k = 'Jolt/Physics/Collision/Shape/ConvexShape.h'
t = open(k).read(); i = t.index('	static void						sCollideConvexVsConvex('); e = t.index(';', i); d = t[i:e + 1]; t = t[:i] + t[e + 1:]; m = '	// Register shape functions with the registry'; assert t.count(m) == 1; t = t.replace(m, d + ' // physlab: made public\n\n' + m); open(k, 'w').write(t)
# 10 大岛分批的两个数改成可调（试出更合适的）
l = 'Jolt/Physics/LargeIslandSplitter'
t = open(l + '.h').read(); t = t.replace('static constexpr uint	cSplitCombineTreshold = 32;', 'static inline uint	cSplitCombineTreshold = 32;').replace('static constexpr uint	cBatchSize = 16;', 'static inline uint	cBatchSize = 16;'); i = t.index('	static inline uint	cSplitCombineTreshold'); t = t[:i] + '\npublic:\n' + t[i:]; j = t.index('\n', t.index('static inline uint	cBatchSize')); t = t[:j] + '\nprivate:' + t[j:]; open(l + '.h', 'w').write(t)
P
