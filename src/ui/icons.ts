// 九个法术的图标和准星。全部手写路径：24 格、1.5 线宽、圆头，只用线不用面。
import type { SpellId } from '../core/contracts';

const P: Record<SpellId, string> = {
  // 一团火，里面一个小火苗
  blast: '<path d="M12.6 3c.6 3.6 5 5.4 5 10.4a5.6 5.6 0 0 1-11.2 0c0-2.3 1.1-3.9 2.5-5.2.2 1.5.8 2.4 1.7 2.8C10.4 8 11 5.2 12.6 3z"/><path d="M12.2 14c.9 1 1.5 1.7 1.5 2.8a1.7 1.7 0 0 1-3.4 0c0-1.1.9-1.7 1.9-2.8z"/>',
  // 地面裂开
  quake: '<path d="M2.5 8.5h6.2l1.7 3.6-2 3 2.3 5.4"/><path d="M21.5 8.5h-5.7l-2.3 3.3 2 3.2-1.7 5.5"/><path d="M4 13h2M18.5 13H20.5"/>',
  // 光线绕过一个看不见的点
  gravity: '<path d="M2.5 5.5c5.5 0 5.3 3 9.5 3s4-3 9.5-3"/><path d="M2.5 18.5c5.5 0 5.3-3 9.5-3s4 3 9.5 3"/><path d="M2.5 12h4.7M16.8 12h4.7"/><circle cx="12" cy="12" r=".9" fill="currentColor"/>',
  lightning: '<path d="M13.6 2.8 6.2 13.4h5l-1.4 7.8 8-11.2h-5.3z"/>',
  wind: '<path d="M2.8 9.2h11a2.7 2.7 0 1 0-2.6-3.5"/><path d="M2.8 13h15.3a2.8 2.8 0 1 1-2.7 3.7"/><path d="M5 16.8h6"/>',
  frost: '<path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9"/><path d="M9.8 4.7 12 6.9l2.2-2.2M9.8 19.3 12 17.1l2.2 2.2M4.7 10.9l3-.8-.8-3M19.3 13.1l-3 .8.8 3M19.3 10.9l-3-.8.8-3M4.7 13.1l3 .8-.8 3"/>',
  // 龙卷，底下一点火
  firestorm: '<path d="M4 4.5c4.5 1.4 11.5 1.4 16 0"/><path d="M6 8.5c3.6 1.1 8.8 1.1 12.2 0"/><path d="M8.3 12.3c2.4.8 5.4.8 7.8 0"/><path d="M12.6 14.3c.2 1.7 2.4 2.4 2.4 4.6a2.8 2.8 0 0 1-5.6 0c0-1.1.5-1.8 1.1-2.4.1.7.4 1.1.9 1.3-.1-1.4.2-2.7 1.2-3.5z"/>',
  // 冰块裂开
  shatter: '<path d="M11 3 5 7.5v8.7l5.3 4.3"/><path d="m14 3.5 5 4v9L13.5 21"/><path d="m11 3 1.8 5.2-2.6 3.3 2.6 3.5-2.5 5.5"/><path d="m14 3.5 1.5 4.7-2.6 3.3 2.6 3.5-2 6"/>',
  meteor: '<circle cx="8.3" cy="15.7" r="4.8"/><path d="M6.8 14.2c.5-.7 1.2-1 2-1"/><path d="M12.3 9.7 20.5 3M14.3 13.4 21 8.2M8.6 7.8 13 4"/>',
};
export const icon = (id: SpellId) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${P[id]}</svg>`;

// 准星：都是同一个中心点，外面的记号随法术略变。64 格，中心 32,32；先描一道半透明黑边，亮处也看得见
const R: Record<SpellId, string> = {
  blast: '<path d="M32 21v5M32 38v5M21 32h5M38 32h5"/>',
  quake: '<path d="M20 39h8l2-3 4 6 2-3h8"/>',
  gravity: '<path d="M22 27a11.2 11.2 0 0 1 20 0M22 37a11.2 11.2 0 0 0 20 0"/>',
  lightning: '<path d="M32 18v8M27 41l5-3 5 3"/>',
  wind: '<path d="M32 21a11 11 0 0 1 11 11M32 43a11 11 0 0 1-11-11"/>',
  frost: '<path d="M32 21v4.5M32 38.5V43M22.5 26.5l3.9 2.2M37.6 35.3l3.9 2.2M41.5 26.5l-3.9 2.2M26.4 35.3l-3.9 2.2"/>',
  firestorm: '<path d="M22 24h20M25 40h14M32 40v4"/>',
  shatter: '<path d="M24 24l4 4M40 24l-4 4M24 40l4-4M40 40l-4-4"/>',
  meteor: '<path d="M24 22l8 5 8-5M21 32h4M39 32h4M32 39v4"/>',
};
export const RING = 2 * Math.PI * 17;
export function reticle(id: SpellId) {
  const m = R[id];
  return `<svg viewBox="0 0 64 64" fill="none" stroke-linecap="round" stroke-linejoin="round"><g stroke="#000" stroke-opacity=".32" stroke-width="3.2">${m}</g><g stroke="currentColor" stroke-width="1.4">${m}</g></svg>`;
}
