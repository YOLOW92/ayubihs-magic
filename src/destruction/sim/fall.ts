// 整栋往下坐。大块不当刚体去砸地（那样要么弹住、要么像积木散开），而是按"压溃面"推进：
//   铰链：断了一侧的柱子，另一侧那排先不断，上部绕着它朝缺口歪过去，歪到十几度才把它压断。
//   压溃：大块下端碰到碎料堆的那些构件当场碎掉、留在原地成为石堆的一部分，上面的带着剩下的速度继续下来；每压掉一层都损失一些速度。
//   开裂：走一段以后沿竖向裂成两三片，各走各的；外墙、玻璃一路往下掉。
//   收尾：只剩一两层高时拆成十来块板，按普通刚体砸在石堆上。
// 所以倒塌最费的那几秒里，大块和几百块碎渣之间没有接触要算。
import { K, M, REST } from '../defs';
import { breakPiece, grind, loose } from './damage';
import { bounds, puff } from './events';
import { qrot, qrotInv } from './math';
import { ACTIVE, GONE, INTACT, tall, type Bld, type State } from './state';
import { splitBody, touch } from './structure';

const G = 9.81;
/** 大楼的主片歪过这么多（弧度，约 13 度）就不再加速，往回刹：要的是一层层坐下去，不是整栋放倒 */
const CAP = 0.22;
/** 大楼的外皮从断口往上剥，每秒爬几米 */
const CLIMB = 25;
export interface Hinge { /** 铰链中点（世界） */ x: number; y: number; z: number; /** 朝哪边倒（世界水平） */ dx: number; dz: number; cols: number[]; max: number }
export interface Fall { b: number; bld: number; t0: number; end: number; hinge: Hinge | null; /** 铰链断开的时刻 */ snap: number; /** 阻力倍数，各片不同 */ k: number; res: number; ate: number; said: number; cut: number; n0: number; k2: number; /** 正在以多快歪（弧度每秒）。碰到汽车之类的不算数，靠上旁边的楼才听解算器的 */ w: number; /** 上一步定下的竖向速度（只有大楼用），刚开始或刚松手时没有 */ vy: number; /** 压溃面走到第几层，-1 是还没数过 */ lvl: number; /** 下沿几时碰到地 */ hit: number; /** 有一声压层还没报出去 */ due: boolean; /** 前几回是什么时候裂的（只有大楼用） */ cuts: number[]; /** 每回裂开之前的阻力倍数：倒回去要还原，不然来回几次就越塌越慢 */ ks: number[] }
const C = new Float64Array(3), T = new Float64Array(3), P = new Float64Array(7), FY = new Float32Array(25), FL = new Float32Array(25);

export function startFall(s: State, b: Bld, body: number, hinge: Hinge | null, from?: Fall) {
  s.falling[body] = 1; s.regroup(body); s.lively[body] = Infinity; s.recalc(body); // 塌的时候只有外皮的柱梁有碰撞盒，质心要重算
  s.worldCom(body, C); let k2 = 0, m = 0;
  for (const p of s.parts[body]) { s.partPose(p, P); const w = s.mass[p]; m += w; k2 += w * ((P[0] - C[0]) ** 2 + (P[1] - C[1]) ** 2 + (P[2] - C[2]) ** 2); }
  s.falls.push({ b: body, bld: b.id, t0: s.t, end: Infinity, hinge, snap: hinge ? Infinity : from ? from.snap : s.t, k: from ? from.k * (0.82 + 0.36 * s.rand()) : 1, res: 0, ate: 0, said: s.t, cut: from ? s.t + 9 : s.t + (hinge ? 1.5 : 0.45) + 0.4 * s.rand(), n0: s.parts[body].length, k2: 0.67 * k2 / Math.max(m, 1), w: from ? from.w : 0, vy: NaN, lvl: -1, hit: Infinity, due: false, cuts: from ? from.cuts.slice() : [], ks: from ? from.ks.slice() : [] });
}
/** 倒流松手：晚于现在的塌落作废，当时还没结束的接着走 */
export function rewindFalls(s: State) {
  while (s.falls.length && s.falls[s.falls.length - 1].t0 > s.t) s.falls.pop(); s.falling.fill(0);
  for (const f of s.falls) { if (f.end > s.t) f.end = Infinity; if (f.hinge && f.snap > s.t) f.snap = Infinity; f.said = Math.min(f.said, s.t); f.res = 0; f.w = 0; f.vy = NaN; f.lvl = -1; if (f.hit > s.t) f.hit = Infinity; f.due = false; while (f.cuts.length && f.cuts[f.cuts.length - 1] > s.t) { f.cut = f.cuts.pop()!; f.k = f.ks.pop()!; } if (f.end === Infinity) { if (s.alive[f.b] && s.bbld[f.b] === f.bld) { s.falling[f.b] = 1; s.lively[f.b] = Infinity; } else f.end = s.t; } }
}
function finish(s: State, f: Fall) { f.end = s.t; if (!s.alive[f.b]) return; s.falling[f.b] = 0; s.lively[f.b] = s.t + 2; s.massDirty[f.b] = 1; s.touchBody(f.b); s.regroup(f.b); }

export function stepFalls(s: State) {
  const L = s.falls; for (let i = 0, n = L.length; i < n; i++) if (L[i].end > s.t) one(s, L[i]);
  while (L.length && L[0].end < s.t - 100) L.shift();
}
function one(s: State, f: Fall) {
  const b = f.b, bl = s.blds[f.bld], h = s.h, j = b * 3; if (!s.alive[b] || s.fade[b] < Infinity || s.parts[b].length < 6) { finish(s, f); return; } if (s.massDirty[b]) s.recalc(b);
  const lv = s.lv, av = s.av; s.worldCom(b, C); qrot(T, 0, s.pose, b * 7 + 3, 0, 1, 0); const tilt = Math.acos(Math.min(1, T[1])), H = f.hinge, TL = tall(bl);
  if (TL && H && f.snap > s.t && s.t - f.t0 < 0.5) { av[j] = av[j + 1] = av[j + 2] = lv[j] = lv[j + 2] = 0; lv[j + 1] = Math.max(-1.4, lv[j + 1] - 5 * h); push(s, b); } // 大楼先往下沉半秒，再绕着没断的那排歪
  else if (H && f.snap > s.t) {
    const rx = C[0] - H.x, ry = C[1] - H.y, rz = C[2] - H.z, d = rx * H.dx + rz * H.dz, ax = H.dz, az = -H.dx; // 转轴 = 上 × 倒向
    const w = f.w = Math.max(0.03, av[j] * ax + av[j + 2] * az) + (G * Math.max(0.3, d)) / (d * d + ry * ry + f.k2) * h; av[j] = ax * w; av[j + 1] = 0; av[j + 2] = az * w;
    lv[j] = -av[j + 2] * ry; lv[j + 1] = av[j + 2] * rx - av[j] * rz + G * h - (TL ? 1 : 0) /* 大楼边歪边往下坐，不然沉半秒以后像卡住 */; lv[j + 2] = av[j] * ry; push(s, b);
    if (tilt > H.max || s.t - f.t0 > (TL ? 1.4 : 2.4)) { f.snap = s.t; for (const p of H.cols) if (s.owner[p] === REST && s.st[p] === INTACT) breakPiece(s, p, { crush: true, grind: 0.35 }); puff(s, bl, bounds(s, H.cols), 0.6); s.ev.push({ k: 'shake', e: { pos: [H.x, H.y, H.z], amount: 0.5, duration: 0.5 } }); }
  }
  // 压溃面：下端低于碎料堆的构件碎掉；顺便记下大块下沿的高度（本地 5x5 格），好压碎还站着的
  const R = s.pose, i7 = b * 7, qx = R[i7 + 3], qy = R[i7 + 4], qz = R[i7 + 5], qw = R[i7 + 6], m10 = 2 * (qx * qy + qz * qw), m11 = 1 - 2 * (qx * qx + qz * qz), m12 = 2 * (qy * qz - qx * qw), hx = bl.def.size[0] / 2, hz = bl.def.size[2] / 2, hit: number[] = [], S = s.parts[b]; FY.fill(1e9); let lo = 1e9, hi = -1e9, near = s.heap.top + 0.1;
  for (const p of S) {
    const i = p * 7, k = p * 3, lx = s.loc[i], ly = s.loc[i + 1], lz = s.loc[i + 2], ey = s.lbox[k + 1]; if (ly - ey < lo) lo = ly - ey; if (ly + ey > hi) hi = ly + ey;
    if (s.mass[p] > 200) { const c = cell(lx, hx) + 5 * cell(lz, hz); if (ly - ey < FY[c]) FY[c] = ly - ey; }
    const y = R[i7 + 1] + m10 * lx + m11 * ly + m12 * lz - Math.abs(m10) * s.lbox[k] - Math.abs(m11) * ey - Math.abs(m12) * s.lbox[k + 2]; if (y > near) continue;
    s.partPose(p, P); if (y < s.heap.high(P[0], P[2]) + 0.03) hit.push(p);
  }
  let ate = 0; const vy = Math.min(0, lv[j + 1]);
  for (let n = 0; n < hit.length && n < 30; n++) { const p = hit[n]; if (s.owner[p] !== b) continue; ate += s.mass[p]; crush(s, bl, p, b, vy); }
  // 还站着的部分被大块压进来：同样碎掉
  let stand = 0; const own = bl.rest; if (own) for (let q = 0; q < bl.nP; q++) {
    const p = bl.base + q; if (s.owner[p] !== REST || s.st[p] === GONE) continue; const i = p * 7, top = s.rest[i + 1] + s.lbox[p * 3 + 1]; if (H && f.snap > s.t && H.cols.includes(p)) continue;
    qrotInv(T, 0, R, i7 + 3, s.rest[i] - R[i7], top - R[i7 + 1], s.rest[i + 2] - R[i7 + 2]); if (Math.abs(T[0]) > hx + 1.6 || Math.abs(T[2]) > hz + 1.6 || T[1] < FY[cell(T[0], hx) + 5 * cell(T[2], hz)] + 0.3) continue;
    if (++stand > 24) break; ate += s.mass[p] * 0.8; crush(s, bl, p, REST, vy); touch(s, p);
    if (s.rand() < 0.4) { let best = -1, bd = 9; for (let t = 0; t < 14; t++) { const o = S[Math.floor(s.rand() * S.length)]; if (o === undefined || s.owner[o] !== b || s.loc[o * 7 + 1] > lo + 3) continue; const d = Math.hypot(s.loc[o * 7] - T[0], s.loc[o * 7 + 2] - T[2]); if (d < bd) { bd = d; best = o; } } if (best >= 0) crush(s, bl, best, b, vy); }
  }
  // 压到的汽车、贩卖机：砸瘪（碎块本来就做成压弯的样子），不让它们把几百吨的楼垫住
  if (lv[j + 1] < -0.5) for (const c of s.blds) { if (!c?.car) continue; const q = s.owner[c.base]; if (q < 0 || !s.alive[q] || s.parts[q].length < 2 || Math.abs(s.pose[q * 7] - C[0]) > 26 || Math.abs(s.pose[q * 7 + 2] - C[2]) > 26) continue;
    qrotInv(T, 0, R, i7 + 3, s.pose[q * 7] - R[i7], s.pose[q * 7 + 1] + Math.min(1.1, c.def.size[1] * 0.8) - R[i7 + 1], s.pose[q * 7 + 2] - R[i7 + 2]); if (Math.abs(T[0]) > hx + 0.8 || Math.abs(T[2]) > hz + 0.8 || T[1] < FY[cell(T[0], hx) + 5 * cell(T[2], hz)] || T[1] > hi) continue;
    if (s.bst[q] !== ACTIVE) s.setBst(q, ACTIVE); for (const p of s.parts[q].slice()) if (s.owner[p] === q) { if (s.parent[p] >= 0) grind(s, p); else breakPiece(s, p, { crush: true, carry: 0.2 }); } }
  // 大楼够得着旁边能拆的楼、电杆、路灯：还在原位的件压碎。先按格的包围盒筛，每步最多 12 件
  if (TL && lv[j + 1] < -0.5) { let n = 0; const r = s.rad[b]; for (const c of s.blds) {
    if (!c || c === bl || c.car || c.fixed || !c.rest || c.nP < 2 || c.min[0] > C[0] + r || c.max[0] < C[0] - r || c.min[2] > C[2] + r || c.max[2] < C[2] - r) continue;
    for (const g of c.cells) {
      if (n >= 12) break; const a = g.min, z = g.max, e = 0.5 * Math.hypot(z[0] - a[0], z[1] - a[1], z[2] - a[2]); qrotInv(T, 0, R, i7 + 3, (a[0] + z[0]) / 2 - R[i7], (a[1] + z[1]) / 2 - R[i7 + 1], (a[2] + z[2]) / 2 - R[i7 + 2]); if (Math.abs(T[0]) > hx + e || Math.abs(T[2]) > hz + e || T[1] < lo - e || T[1] > hi + e) continue;
      for (const p of g.parts) { if (n >= 12) break; if (s.owner[p] !== REST || s.st[p] === GONE) continue; const i = p * 7; qrotInv(T, 0, R, i7 + 3, s.rest[i] - R[i7], s.rest[i + 1] - R[i7 + 1], s.rest[i + 2] - R[i7 + 2]); if (Math.abs(T[0]) > hx || Math.abs(T[2]) > hz || T[1] < FY[cell(T[0], hx) + 5 * cell(T[2], hz)] || T[1] > hi) continue; n++; crush(s, c, p, REST, vy); touch(s, p); }
    } } }
  s.sweep(); if (!s.alive[b]) { finish(s, f); return; } f.res += ((ate > 0 ? 1 : 0) - f.res) * Math.min(1, h * 9); f.ate += ate;
  if (f.snap <= s.t) {
    if (TL) floors(s, bl, f, hit.length > 3);
    if (TL && lv[j + 1] > f.vy - 3.5 * h) lv[j + 1] = f.vy - 3.5 * h; // 蹭着邻楼的墙、卡在碎堆上最多抵掉六成多重力，不会整块停在半空两三秒
    // 每压掉一层损失一些速度：上面剩得越少，慢得越多。底下咬住了地面，水平方向不打滑，像倒立摆一样继续歪
    const M0 = s.bmass[b], a = TL ? G * f.k * (lv[j + 1] / (own > 80 ? 8.5 : 10.5)) ** 2 /* 大楼越快顶得越狠，落到每秒十来米就不再加速：一层层压下去要四到六秒，不是自由落体 */ : G * f.k * Math.min(own > 80 ? 1.15 : 0.7, 0.3 + 0.75 * bl.storeyMass / M0) * f.res; if (lv[j + 1] < -1.2) lv[j + 1] = Math.min(-1.2, lv[j + 1] + a * h);
    const u0 = H ? av[j] * H.dz - av[j + 2] * H.dx : 0, u = s.t - s.leanAt[b] < 0.1 ? u0 : Math.max(u0, f.w); if (H) { const d = Math.sin(tilt) * (hi - lo) * 0.5, w = tilt < (TL ? CAP : 0.55) ? u + 0.5 * G * d / (d * d + f.k2 + 20) * h : u * (1 - (TL ? 8 : 2.5) * h); f.w = w; av[j] += H.dz * (w - u0); av[j + 2] -= H.dx * (w - u0); const g = Math.min(1, h * 5 * f.res), up = Math.min(7, (hi - lo) * 0.4); lv[j] += (H.dx * w * up - lv[j]) * g; lv[j + 2] += (H.dz * w * up - lv[j + 2]) * g; }
    else { const q = TL ? (tilt > CAP ? 8 : 1.3) : 0.3; av[j] *= 1 - q * h; av[j + 2] *= 1 - q * h; lv[j] *= 1 - 2 * h * f.res; lv[j + 2] *= 1 - 2 * h * f.res; }
    if (TL && tilt > CAP * 0.7) { const q = 1 - (2 + 28 * Math.min(1, (tilt / CAP - 0.7) / 0.3)) * h; av[j] *= q; av[j + 2] *= q; f.w *= q; } // 上面只管倒向那一个分量；竖裂时 roll 给的侧向转速、一路磕着碎堆蹭出来的转速也要刹，不然歪到四十到七十多度，剩一截慢慢蹭十秒
    if (TL && tilt > CAP) { const ux = 2 * (qx * qy - qz * qw), uz = 2 * (qy * qz + qx * qw), l = Math.hypot(ux, uz) || 1, x = uz / l, z = -ux / l, q = av[j] * x + av[j + 2] * z + tilt - CAP; if (q > 0) { av[j] -= q * x; av[j + 2] -= q * z; } } // 歪过头的不许再往外歪，慢慢扳回来
    av[j + 1] *= 1 - 2 * h; f.vy = lv[j + 1]; push(s, b); shed(s, bl, f);
  }
  if (TL && f.due) floorEvent(s, bl, f, C, hx, hz, vy);
  if (!TL && f.ate > bl.storeyMass * 0.5 && s.t - f.said > 0.28) { f.said = s.t; f.ate = 0; const o = bounds(s, S.slice(0, 1)); o.min[0] = C[0] - hx; o.max[0] = C[0] + hx; o.min[2] = C[2] - hz; o.max[2] = C[2] + hz; o.min[1] = s.heap.high(C[0], C[2]); puff(s, bl, o, Math.min(1, 0.45 - vy * 0.05)); s.ev.push({ k: 'shake', e: { pos: [C[0], 1, C[2]], amount: Math.min(1, s.bmass[b] / 5e5), duration: 0.45 } }); s.ev.push({ k: 'collapse', e: { pos: [C[0], o.min[1] + 1, C[2]], size: [bl.def.size[0], 3, bl.def.size[2]], mass: s.bmass[b] / 1000, building: bl.name } }); }
  const height = hi - lo, slow = f.snap <= s.t && s.t - Math.max(f.snap, f.t0) > (TL ? 2.5 : 0.7) && lv[j + 1] > -1.3 && f.res > 0.2;
  if (f.snap <= s.t && (height < 5.4 || slow || s.t - f.t0 > (TL ? 12 : 9) || S.length < Math.max(f.n0 * 0.12, TL ? 45 : 0) /* 大楼裂剩的小块不再一层层压，散开直接掉，不然最后几十件要拖到九秒多 */)) { finish(s, f); shatter(s, b, Math.max(3, Math.min(11, Math.round(S.length / 16)))); return; }
  if (s.t > f.cut && f.snap <= s.t) { f.cut = Infinity; if (TL) { if (S.length > 90 && height > 9) crackTall(s, bl, f); } else if (S.length > 150 && height > 9) crackApart(s, bl, f); }
}
const cell = (v: number, h: number) => Math.max(0, Math.min(4, Math.floor((v / h + 1) * 2.5)));
function push(s: State, b: number) { s.velDirty[b] = 1; s.touchBody(b); }

/** 一件被压碎：外皮往外崩，里面的留在原地叠起来，轻的和塞不下的成细料 */
export function crush(s: State, bl: Bld, p: number, own: number, vy: number) {
  const k = s.kind[p], m = s.mass[p]; if (s.parent[p] >= 0) { if (s.rand() < 0.5 || m < 60) grind(s, p); else { s.setAttach(p, -1); loose(s, p, false, 1.5, own, 0.1); } return; }
  if (k === K.glass || s.mat[p] === M.glass) { breakPiece(s, p, { crush: true }); return; }
  // 忙的时候轻的才成渣；几百公斤的板、梁、墙整块掉下来压在一起，一件一个体，比碎成几块还省，堆里也才有一层层的楼板
  s.partPose(p, P); const q = s.spare(), skin = s.skin[p], busy = s.rand() > 0.12 + 1.1 * q; if ((m < 45 && s.rand() > 0.25 * q) || (busy && (m < 260 || s.act.length > s.budget * 1.08))) { grind(s, p); return; }
  let ox = 0, oz = 0; if (skin) { const c = bl.pose, x = P[0] - c[0], z = P[2] - c[2], l = Math.hypot(x, z) || 1, v = (0.8 + 3.2 * s.rand() ** 1.5) * Math.min(1.2, 0.35 - vy * 0.09); ox = x / l * v; oz = z / l * v; }
  const flat = k === K.slab && tall(bl) /* 大楼的楼板多半整块平着掉，叠成一摞 */, whole = !s.chunkN[p] || busy || s.rand() < (flat ? 0.55 : k === K.slab ? 0.16 : k === K.beam ? 0.25 : m < 150 ? 0.6 : 0.04); breakPiece(s, p, { crush: true, whole, grind: (skin ? 0.3 : 0.42) + 0.5 * (1 - q), carry: 0.16, ox, oz, tumble: flat ? 0.35 : skin ? 2.4 : 0.9 });
}
/** 一路往下掉的外墙、玻璃、招牌：掉得越久坏得越多 */
function shed(s: State, bl: Bld, f: Fall) {
  const L = s.parts[f.b], h = s.h, TL = tall(bl), T0 = s.t - (TL ? f.snap : Math.max(f.t0, f.snap)), top = TL ? (bl.storeys[f.lvl]?.y ?? 0) + 4 + CLIMB * T0 : Infinity /* 大楼的外皮从断口往上一层层掉，不是整面一起掉 */; let n = L.length * h * Math.min(1, 0.25 + T0); while (n > 0 && s.rand() < n) {
    n--; const p = L[Math.floor(s.rand() * L.length)]; if (p === undefined || s.owner[p] !== f.b) continue; if (s.parent[p] >= 0 || s.loc[p * 7 + 1] > top) continue; const k = s.kind[p], r = s.rand();
    if (k === K.glass) { if (r < 0.9) breakPiece(s, p, { crush: true }); continue; } if (!s.skin[p] || s.act.length > s.budget * 0.9) continue; if (r > (k === K.wall ? 0.13 : k === K.sign || k === K.prop || k === K.stair ? 0.3 : 0)) continue;
    s.partPose(p, P); const x = P[0] - bl.pose[0], z = P[2] - bl.pose[2], l = Math.hypot(x, z) || 1, v = 0.6 + 2 * s.rand(); breakPiece(s, p, { crush: true, whole: s.rand() < 0.4, grind: 0.15, carry: 1, ox: x / l * v, oz: z / l * v, tumble: 1.6 }); s.splitQueue.add(f.b);
  }
}
/** 大楼的压溃面：碎料堆上沿现在顶到第几层。每越过一层顿一下，紧挨着的上面两层外皮崩开 */
function floors(s: State, bl: Bld, f: Fall, first: boolean) {
  let n = 0, y = 0; for (let c = 0; c < 25; c++) if (FY[c] < 1e8) { FL[n++] = FY[c]; } if (!n) return; FL.subarray(0, n).sort(); y = FL[n >> 1] + 0.3; // 25 格里居中的那个：个别吊着的、提前没了的不算
  let l = 0; while (l < bl.storeys.length && bl.storeys[l].y < y) l++; if (first && f.hit === Infinity) { f.hit = s.t; f.due = true; } if (f.lvl < 0) { f.lvl = l; return; } if (l <= f.lvl) return;
  f.lvl = l; if (s.falls.every(g => g === f || g.bld !== f.bld || g.end < s.t - 2 || g.t0 > s.t || g.lvl < l)) f.due = true; /* 几片先后压到同一层只响头一下，不然一声接一声像打拍子 */ s.lv[f.b * 3 + 1] *= 0.88; const L = s.parts[f.b].filter(p => s.skin[p] && s.parent[p] < 0 && (s.floor[p] === l || s.floor[p] === l + 1)), v = -s.lv[f.b * 3 + 1]; let m = 0;
  for (const p of L) {
    if (m >= 20) break; if (s.owner[p] !== f.b) continue; const k = s.kind[p]; if (k === K.glass) { if (s.rand() < 0.6) { breakPiece(s, p, { crush: true }); m++; } continue; }
    if (k !== K.wall && k !== K.sign || s.mass[p] > 2500 || s.rand() > 0.4 * s.spare() + 0.1) continue; s.partPose(p, P); const x = P[0] - bl.pose[0], z = P[2] - bl.pose[2], q = Math.hypot(x, z) || 1, o = 1 + (0.1 + 0.25 * s.rand()) * v; m++;
    breakPiece(s, p, { crush: true, whole: s.rand() < 0.45, grind: 0.15, carry: 0.9, ox: x / q * o, oz: z / q * o, tumble: 1.8 }); s.splitQueue.add(f.b);
  }
}
/** 压扁一层报一声：几片各压各的，整栋楼隔满 .28 秒才报下一声 */
function floorEvent(s: State, bl: Bld, f: Fall, c: ArrayLike<number>, hx: number, hz: number, vy: number) {
  for (const g of s.falls) if (g.bld === f.bld && g.said <= s.t && s.t - g.said < 0.28) return; f.said = s.t; f.due = false; const y = s.heap.high(c[0], c[2]);
  puff(s, bl, { min: [c[0] - hx, y, c[2] - hz], max: [c[0] + hx, y, c[2] + hz] }, Math.min(1, 0.45 - vy * 0.05)); s.ev.push({ k: 'shake', e: { pos: [c[0], 1, c[2]], amount: Math.min(1, s.bmass[f.b] / 5e5), duration: 0.45 } }); s.ev.push({ k: 'collapse', e: { pos: [c[0], y + 1, c[2]], size: [bl.def.size[0], 3, bl.def.size[2]], mass: s.bmass[f.b] / 1000, building: bl.name } });
}
/** 大楼裂开：头一回顺着长边裂成两三片（中间那片带着井筒先往下掉，两边的朝里靠），过一会儿各片再前后裂开，屋顶就不再是平平一整块往下降 */
function crackTall(s: State, bl: Bld, f: Fall) {
  const L = s.parts[f.b], H = f.hinge, first = !f.cuts.length; let ax = bl.def.size[0] >= bl.def.size[2] ? 0 : 2; if (H) { qrotInv(T, 0, bl.pose, 3, H.dx, 0, H.dz); ax = Math.abs(T[0]) < Math.abs(T[2]) ? 0 : 2; } if (!first) ax = 2 - ax;
  f.cuts.push(s.t); f.ks.push(f.k); let lo = 1e9, hi = -1e9; for (const p of L) { const v = s.loc[p * 7 + ax]; if (v < lo) lo = v; if (v > hi) hi = v; } const w = hi - lo; if (w < 9) return;
  const three = first && w > 17, at = three ? [lo + w * (0.24 + 0.12 * s.rand()), hi - w * (0.24 + 0.12 * s.rand())] : [lo + w * (0.38 + 0.24 * s.rand())], off = at.map(() => Array.from({ length: 24 }, () => (s.rand() - 0.5) * 3)); // 裂口按层错开，不是一刀切
  const side = (p: number) => { const v = s.loc[p * 7 + ax], q = Math.max(0, Math.min(23, s.floor[p])); let i = 0; while (i < at.length && v > at[i] + off[i][q]) i++; return i; }, set = new Set(L), home = new Map<number, number>(); for (const p of L) home.set(p, s.parent[p] >= 0 ? -1 : side(p));
  for (const p of L.slice()) {
    if (s.parent[p] >= 0) continue; const i = p - bl.base, a = home.get(p)!; let cut = 0; for (let e = bl.adj0[i]; e < bl.adj0[i + 1]; e++) { const q = bl.base + bl.adjTo[e]; if (set.has(q) && home.get(q) !== a) { s.cutLink(bl.adjLink[e]); cut++; } } if (!cut || s.owner[p] !== f.b) continue;
    if (s.kind[p] === K.glass) breakPiece(s, p, { crush: true }); else if (s.kind[p] !== K.column && s.rand() < 0.2 * s.spare()) breakPiece(s, p, { crush: true, grind: 0.3, carry: 0.9 });
  }
  splitBody(s, f.b); if (!s.alive[f.b]) return; const all = [f]; for (let q = 0; q < s.nb; q++) if (s.alive[q] && s.born[q] === s.t && s.bbld[q] === bl.id && s.parts[q].length > 40 && q !== f.b && !s.falling[q]) { startFall(s, bl, q, null, f); const g = s.falls[s.falls.length - 1]; g.hinge = H; g.snap = f.snap; g.lvl = f.lvl; g.hit = f.hit; g.said = f.said; all.push(g); }
  for (const g of all) {
    let n = 0, m = 0; for (const p of s.parts[g.b]) { const h = home.get(p); if (h !== undefined && h >= 0) { n += h; m++; } } const i = Math.round(n / Math.max(1, m)), j = g.b * 3, mid = three && i === 1; g.cut = g.cuts.length < 3 ? s.t + 0.7 + 0.9 * s.rand() : Infinity;
    g.k = f.k * (mid ? 0.8 : 0.95 + 0.4 * s.rand()); s.lv[j + 1] += mid ? -1.4 : 0.9 * s.rand(); g.vy = NaN; roll(s, g.b, bl, first && three ? (mid ? 0.02 : -0.03 - 0.05 * s.rand()) : 0.02 + 0.06 * s.rand());
  }
}
/** 竖着裂开：两片各有各的阻力和歪法，裂口按层错开，不是一刀切 */
function crackApart(s: State, bl: Bld, f: Fall) {
  const L = s.parts[f.b], H = f.hinge; let ax = bl.def.size[0] >= bl.def.size[2] ? 1 : 0; if (H) { qrotInv(T, 0, bl.pose, 3, H.dx, 0, H.dz); ax = Math.abs(T[0]) < Math.abs(T[2]) ? 1 : 0; } // 裂面顺着倒的方向，左右两片
  const half = bl.def.size[ax ? 0 : 2] / 2, at = (s.rand() - 0.5) * half * 0.7, off = Array.from({ length: 24 }, () => (s.rand() - 0.5) * 2.6), set = new Set(L), side = (p: number) => s.loc[p * 7 + (ax ? 0 : 2)] > at + off[Math.max(0, Math.min(23, s.floor[p]))];
  for (const p of L.slice()) { if (s.parent[p] >= 0) continue; const i = p - bl.base, a = side(p); let cut = 0; for (let e = bl.adj0[i]; e < bl.adj0[i + 1]; e++) { const q = bl.base + bl.adjTo[e]; if (set.has(q) && side(q) !== a) { s.cutLink(bl.adjLink[e]); cut++; } } if (cut && s.owner[p] === f.b && s.kind[p] !== K.column && s.rand() < 0.22 * s.spare()) breakPiece(s, p, { crush: true, grind: 0.3, carry: 0.9 }); else if (cut && s.kind[p] === K.glass) breakPiece(s, p, { crush: true }); }
  splitBody(s, f.b); for (let q = 0; q < s.nb; q++) if (s.alive[q] && s.born[q] === s.t && s.bbld[q] === bl.id && s.parts[q].length > 40 && q !== f.b && !s.falling[q]) {
    startFall(s, bl, q, null, f); const g = s.falls[s.falls.length - 1]; g.hinge = H; g.snap = f.snap; f.k *= 0.9 + 0.3 * s.rand(); roll(s, q, bl, 0.05 + 0.08 * s.rand()); roll(s, f.b, bl, 0.03 + 0.06 * s.rand());
  }
}
/** 往自己那一侧歪一点 */
function roll(s: State, b: number, bl: Bld, w: number) { s.worldCom(b, C); const x = C[0] - bl.pose[0], z = C[2] - bl.pose[2], l = Math.hypot(x, z) || 1; s.av[b * 3] += z / l * w; s.av[b * 3 + 2] -= x / l * w; push(s, b); }

/** 拆成 n 堆，每堆是几块连着的板和梁：最后落在石堆顶上的那些 */
export function shatter(s: State, b: number, n: number) {
  if (!s.alive[b]) return; const bl = s.blds[s.bbld[b]], L = s.parts[b].filter(p => s.parent[p] < 0), g = new Map<number, number>(), seed: number[] = []; if (!L.length) return;
  for (let i = 0; i < n; i++) seed.push(L[Math.floor(s.rand() * L.length)]); for (const p of L) { let best = 0, bd = 1e9; seed.forEach((q, i) => { const d = (s.loc[p * 7] - s.loc[q * 7]) ** 2 + (s.loc[p * 7 + 2] - s.loc[q * 7 + 2]) ** 2 + 2.5 * (s.loc[p * 7 + 1] - s.loc[q * 7 + 1]) ** 2; if (d < bd) { bd = d; best = i; } }); g.set(p, best); }
  for (const p of L) { const i = p - bl.base, w = s.kind[p] === K.wall || s.kind[p] === K.column; for (let e = bl.adj0[i]; e < bl.adj0[i + 1]; e++) { const q = bl.base + bl.adjTo[e]; if (g.get(q) !== g.get(p) || (w && s.rand() < 0.4)) s.cutLink(bl.adjLink[e]); } }
  for (const p of L) { if (s.owner[p] !== b) continue; const k = s.kind[p]; if (k === K.glass) breakPiece(s, p, { crush: true }); else if (k === K.column ? s.rand() < 0.55 : k === K.wall && s.rand() < 0.75) breakPiece(s, p, { crush: true, grind: 0.4 + 0.5 * (1 - s.spare()), carry: 0.6 }); else if (k === K.slab && s.rand() < (tall(bl) ? 0.35 : 0.86)) breakPiece(s, p, { crush: true, grind: 0.12, carry: 0.7, tumble: 0.6 });
    else if ((k === K.prop || k === K.sign || k === K.stair) && s.half[p * 3 + 1] > 0.7) { const x = (s.rand() - 0.5) * 3, z = (s.rand() - 0.5) * 3, q = loose(s, p, false, 1, b, 0.7); if (q >= 0) { s.av[q * 3] += z; s.av[q * 3 + 2] -= x; } } } // 屋顶的架子、水箱、楼梯不会还端端正正立着
  splitBody(s, b, (_l, _c, v) => { for (let k = 0; k < 3; k++) { v[k] = v[k] * 0.55 + (s.rand() - 0.5) * 1.6; v[3 + k] = v[3 + k] * 0.6 + (s.rand() - 0.5) * 0.9; } });
  if (s.alive[b]) { for (let k = 0; k < 3; k++) { s.lv[b * 3 + k] *= 0.6; s.av[b * 3 + k] += (s.rand() - 0.5) * 0.4; } push(s, b); }
}
