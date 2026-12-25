// physlab：两个体都只有一个盒子时，宽相位给出的对先用分离轴判离（十五根轴，几十条向量指令），隔得比预判距离还远就不进碰撞缓存。
// 判据和 Jolt 自己的有向盒判离一样是保守的：说离开就一定离开，留下来的照原路走。
#pragma once
#include <Jolt/Physics/Body/Body.h>
#include <Jolt/Physics/Collision/Shape/BoxShape.h>
#include <Jolt/Physics/Collision/CollideShape.h>
#include <Jolt/Physics/Collision/CollisionDispatch.h>
#include <Jolt/Physics/Collision/Shape/ConvexShape.h>
#include <Jolt/Physics/Collision/TransformedShape.h>
JPH_NAMESPACE_BEGIN
extern bool gBoxReject, gBoxSat;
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

/// 盒对盒求接触：陷在一起的，最小分离轴就是十五根里陷得最浅的那根，不用 GJK 加 EPA 去逼近。没碰上只是挨近的，交回通用算法求真正的最近距离。
/// 面和棱差不多浅的时候选面：面给出一整片接触，摞着才稳。
inline void sCollideBoxVsBox(const Shape *inShape1, const Shape *inShape2, Vec3Arg inScale1, Vec3Arg inScale2, Mat44Arg inCOM1, Mat44Arg inCOM2, const SubShapeIDCreator &inID1, const SubShapeIDCreator &inID2, const CollideShapeSettings &inSettings, CollideShapeCollector &ioCollector, const ShapeFilter &inShapeFilter)
{
	if (!gBoxSat || inScale1 != Vec3::sOne() || inScale2 != Vec3::sOne()) { ConvexShape::sCollideConvexVsConvex(inShape1, inShape2, inScale1, inScale2, inCOM1, inCOM2, inID1, inID2, inSettings, ioCollector, inShapeFilter); return; }
	const BoxShape *sa = static_cast<const BoxShape *>(inShape1), *sb = static_cast<const BoxShape *>(inShape2); Vec3 ea = sa->GetHalfExtent(), eb = sb->GetHalfExtent();
	Vec3 t = inCOM1.Multiply3x3Transposed(inCOM2.GetTranslation() - inCOM1.GetTranslation()); Mat44 r = inCOM1.Multiply3x3LeftTransposed(inCOM2);
	Vec3 c[3] = { r.GetColumn3(0), r.GetColumn3(1), r.GetColumn3(2) }, a[3] = { c[0].Abs(), c[1].Abs(), c[2].Abs() }; float lim = inSettings.mMaxSeparationDistance;
	Vec3 fa = t.Abs() - ea - (eb[0] * a[0] + eb[1] * a[1] + eb[2] * a[2]); if (fa.ReduceMax() > lim) return;
	Vec3 tb = r.Multiply3x3Transposed(t), fb = tb.Abs() - eb - Vec3(ea.Dot(a[0]), ea.Dot(a[1]), ea.Dot(a[2])); if (fb.ReduceMax() > lim) return;
	float best = -FLT_MAX; int kind = 0, ia = 0, ib = 0; for (int i = 0; i < 3; ++i) if (fa[i] > best) { best = fa[i]; ia = i; } for (int i = 0; i < 3; ++i) if (fb[i] > best + 1.0e-4f) { best = fb[i]; kind = 1; ib = i; }
	float edge = -FLT_MAX; int ea_i = 0, eb_i = 0; Vec3 one = Vec3::sOne(), tiny = Vec3::sReplicate(1.0e-3f);
	for (int j = 0; j < 3; ++j)
	{
		int k = (j + 1) % 3, l = (j + 2) % 3; Vec3 len2 = one - c[j] * c[j]; // |Ai x Bj|^2
		Vec3 gap = c[j].Cross(t).Abs() - (ea.Swizzle<SWIZZLE_Y, SWIZZLE_X, SWIZZLE_X>() * a[j].Swizzle<SWIZZLE_Z, SWIZZLE_Z, SWIZZLE_Y>() + ea.Swizzle<SWIZZLE_Z, SWIZZLE_Z, SWIZZLE_Y>() * a[j].Swizzle<SWIZZLE_Y, SWIZZLE_X, SWIZZLE_X>()) - (eb[k] * a[l] + eb[l] * a[k]);
		UVec4 ok = Vec3::sGreater(len2, tiny); gap = Vec3::sSelect(Vec3::sReplicate(-FLT_MAX), gap / Vec3::sMax(len2, tiny).Sqrt(), ok);
		for (int i = 0; i < 3; ++i) if (gap[i] > edge) { edge = gap[i]; ea_i = i; eb_i = j; }
	}
	if (edge > lim) return;
	if (max(best, edge) > 0.0f) { ConvexShape::sCollideConvexVsConvex(inShape1, inShape2, inScale1, inScale2, inCOM1, inCOM2, inID1, inID2, inSettings, ioCollector, inShapeFilter); return; }
	Vec3 n, p1, p2; float depth; // 都在盒 1 的坐标里
	if (edge > best * 0.95f + 1.0e-3f)
	{
		Vec3 A = Vec3::sZero(); A.SetComponent(ea_i, 1.0f); Vec3 B = c[eb_i]; n = A.Cross(B).Normalized(); if (n.Dot(t) < 0.0f) n = -n; depth = -edge;
		// 两条棱各取朝向对方的那条，再求两条直线最近的点
		p1 = Vec3::sSelect(-ea, ea, Vec3::sGreaterOrEqual(n, Vec3::sZero())); p1.SetComponent(ea_i, 0.0f); p2 = t; for (int j = 0; j < 3; ++j) if (j != eb_i) p2 -= (c[j].Dot(n) >= 0.0f ? eb[j] : -eb[j]) * c[j];
		Vec3 d = p2 - p1; float ab = A.Dot(B), da = d.Dot(A), db = d.Dot(B), den = 1.0f - ab * ab; float u = (da - ab * db) / den, v = (ab * da - db) / den; p1 += Clamp(u, -ea[ea_i], ea[ea_i]) * A; p2 += Clamp(v, -eb[eb_i], eb[eb_i]) * B;
	}
	else if (kind == 0)
	{
		n = Vec3::sZero(); n.SetComponent(ia, t[ia] < 0.0f ? -1.0f : 1.0f); depth = -best; p2 = t; for (int j = 0; j < 3; ++j) p2 -= (c[j].Dot(n) >= 0.0f ? eb[j] : -eb[j]) * c[j]; p1 = p2 + depth * n;
	}
	else
	{
		n = tb[ib] < 0.0f ? -c[ib] : c[ib]; depth = -best; p1 = Vec3::sSelect(-ea, ea, Vec3::sGreaterOrEqual(n, Vec3::sZero())); p2 = p1 - depth * n;
	}
	if (-depth >= ioCollector.GetEarlyOutFraction()) return;
	CollideShapeResult result(inCOM1 * p1, inCOM1 * p2, inCOM1.Multiply3x3(n), depth, inID1.GetID(), inID2.GetID(), TransformedShape::sGetBodyID(ioCollector.GetContext()));
	if (inSettings.mCollectFacesMode == ECollectFacesMode::CollectFaces) { sa->GetSupportingFace(SubShapeID(), -n, inScale1, inCOM1, result.mShape1Face); sb->GetSupportingFace(SubShapeID(), r.Multiply3x3Transposed(n), inScale2, inCOM2, result.mShape2Face); }
	ioCollector.AddHit(result);
}
JPH_NAMESPACE_END
