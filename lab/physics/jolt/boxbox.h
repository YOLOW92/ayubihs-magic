// physlab：两个体都只有一个盒子时，宽相位给出的对先用分离轴判离（十五根轴，几十条向量指令），隔得比预判距离还远就不进碰撞缓存。
// 判据和 Jolt 自己的有向盒判离一样是保守的：说离开就一定离开，留下来的照原路走。
#pragma once
#include <Jolt/Physics/Body/Body.h>
#include <Jolt/Physics/Collision/Shape/BoxShape.h>
JPH_NAMESPACE_BEGIN
extern bool gBoxReject;
/// true：两个盒子相隔超过 inMargin
JPH_INLINE bool sBoxesApart(const Body &inA, const Body &inB, float inMargin)
{
	const Shape *sa = inA.GetShape(), *sb = inB.GetShape();
	if (sa->GetSubType() != EShapeSubType::Box || sb->GetSubType() != EShapeSubType::Box) return false;
	Vec3 ea = static_cast<const BoxShape *>(sa)->GetHalfExtent(), eb = static_cast<const BoxShape *>(sb)->GetHalfExtent();
	Mat44 ra = Mat44::sRotation(inA.GetRotation()), rb = Mat44::sRotation(inB.GetRotation());
	Vec3 t = ra.Multiply3x3Transposed(Vec3(inB.GetCenterOfMassPosition() - inA.GetCenterOfMassPosition())), m = Vec3::sReplicate(inMargin + 1.0e-4f);
	Mat44 r = ra.Multiply3x3LeftTransposed(rb); Vec3 c0 = r.GetColumn3(0), c1 = r.GetColumn3(1), c2 = r.GetColumn3(2), a0 = c0.Abs(), a1 = c1.Abs(), a2 = c2.Abs();
	Vec3 x(eb.SplatX()), y(eb.SplatY()), z(eb.SplatZ());
	if (Vec3::sGreater(t.Abs() - ea - (x * a0 + y * a1 + z * a2), m).TestAnyXYZTrue()) return true;
	Vec3 tb = r.Multiply3x3Transposed(t), pa(ea.Dot(a0), ea.Dot(a1), ea.Dot(a2));
	if (Vec3::sGreater(tb.Abs() - eb - pa, m).TestAnyXYZTrue()) return true;
	auto spread = [ea](Vec3 a) { return ea.Swizzle<SWIZZLE_Y, SWIZZLE_X, SWIZZLE_X>() * a.Swizzle<SWIZZLE_Z, SWIZZLE_Z, SWIZZLE_Y>() + ea.Swizzle<SWIZZLE_Z, SWIZZLE_Z, SWIZZLE_Y>() * a.Swizzle<SWIZZLE_Y, SWIZZLE_X, SWIZZLE_X>(); };
	UVec4 h = Vec3::sGreater(c0.Cross(t).Abs() - spread(a0) - (y * a2 + z * a1), m);
	h = UVec4::sOr(h, Vec3::sGreater(c1.Cross(t).Abs() - spread(a1) - (x * a2 + z * a0), m));
	h = UVec4::sOr(h, Vec3::sGreater(c2.Cross(t).Abs() - spread(a2) - (x * a1 + y * a0), m));
	return h.TestAnyXYZTrue();
}
JPH_NAMESPACE_END
