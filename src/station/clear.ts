// 街区给车站让位：只在网址带 station=1 时由 src/city 在摆放之前调一次。改的是内存里的摆放表，layout.json 不动。
// 坐标都在 plan.json 的 clear，出处见 docs/STATION.md 第 3 节。
import type { Layout } from '../city/props';
import plan from './plan.json';
export { dig, hole, patchMap } from './ground';
export { shrubs } from './plaza';
const C = plan.clear, [HX0, HZ0, HX1, HZ1] = C.ground;
const near = (x: number, z: number, a: number, b: number) => Math.hypot(x - a, z - b) < 0.4;
/** 这一点落在让位的范围里：近圈楼的四边形、碰撞盒、招牌灯按它剔 */
export const skip = (x: number, z: number): boolean => { for (const r of C.rects) if (x >= r[0] && x <= r[2] && z >= r[1] && z <= r[3]) return true; return false; };
/** 站房、付费通道有自己的地面，地铁口是个洞：井盖、落叶、纸屑不许落在这些地方。广场和雨棚底下照落 */
export const indoor = (x: number, z: number): boolean => x > 47.4 && x < 62 && z > 17.9 && z < 58.3 || x >= 59 && x < 75 && z > 29.9 && z < 38.3 || x > HX0 - 0.4 && x < HX1 + 0.4 && z > HZ0 - 0.4 && z < HZ1 + 0.4;
/** 站房的墙圈（中心 x、z，半宽 x、z，角度），给尘潮的到达场当实心用。雨棚底下不算 */
export const halls: [number, number, number, number, number][] = [[54.7, 23.9, 7.3, 6, 0], [54.7, 48.2, 7.3, 9.9, 0], [53.3, 34.1, 5.9, 4.2, 0]];
/** 就地改摆放表：去掉让位的物件和树，补两棵树，高架只留到车站北端，停着的电车换成车站自己的，机位表接上车站的 */
export function prune(L: Layout): void {
  // 全城构件批次按没有车站开的（580 万顶点、920 万索引），车站放进来超一成，会整块重开成一倍半，多占一百多兆。趁一件都还没放，先按够用的开
  const b = (window as unknown as { __destr?: { view?: { batch: { opaque: { _maxVertexCount: number; _maxIndexCount: number; _nextVertexStart: number; setGeometrySize(v: number, i: number): void } } } } }).__destr?.view?.batch.opaque; if (b && b._nextVertexStart === 0) b.setGeometrySize(b._maxVertexCount + 2e5, b._maxIndexCount + 6e5);
  L.items = L.items.filter(i => !skip(i.p[0], i.p[2]) && !C.items.some(([a, x, z]) => a === i.a && near(i.p[0], i.p[2], x as number, z as number)));
  L.trees = [...L.trees.filter(t => !C.trees.some(([x, z]) => near(t[0], t[1], x, z))), ...C.addTrees as Layout['trees']];
  L.rail.z1 = C.railZ1; L.rail.train.n = 0; Object.assign(L.views, plan.views);
}
