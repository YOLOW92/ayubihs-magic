// 塌之前的前兆（docs/FX.md 9.5），纯函数。over 是柱子超载走了多少（0..1，到 1 就断），t 是当下时刻。
// 越接近断，掉渣越密：先一条缝里漏灰，再几处一起掉小渣，最后成串地掉。
export interface Omen { /** 沿楼板缝往下漏的灰线：相对柱顶的水平位置和浓度 */ dust: { x: number; z: number; d: number }[]; /** 掉下来的小渣：相对柱顶的位置、大小、几粒 */ bits: { x: number; z: number; size: number; n: number }[]; /** 这一下响多大（焦耳，声音和特效按它取） */ crack: number }
/** 隔多久来一下（秒）：0.34 秒缩到 0.06 秒 */ export const every = (over: number) => 0.34 - 0.28 * Math.min(1, Math.max(0, over));
export function omen(over: number, r: () => number): Omen {
  const k = Math.min(1, Math.max(0, over)), o: Omen = { dust: [], bits: [], crack: 800 + 9000 * k * k * (0.4 + 0.6 * r()) }, n = 1 + Math.floor(k * 3 * r() + 0.5);
  for (let i = 0; i < n; i++) { const a = r() * 6.283, q = 0.35 + 1.9 * r(), along = r() < 0.5; /* 缝是横平竖直的：顺着梁边走，不是一圈 */ const x = along ? (r() - 0.5) * 2 * q * 1.4 : Math.sign(Math.cos(a)) * 0.32, z = along ? Math.sign(Math.sin(a)) * 0.32 : (r() - 0.5) * 2 * q * 1.4; o.dust.push({ x, z, d: 0.18 + 0.35 * k }); if (r() < 0.35 + 0.5 * k) o.bits.push({ x, z, size: 0.06 + 0.10 * k * r(), n: 2 + Math.floor(4 * k) }); }
  return o;
}
