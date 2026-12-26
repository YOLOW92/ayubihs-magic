// 撞击：从接触力事件算冲量。小块撞碎、墙被撞穿、大块落地时最靠近撞击面的一层被压扁，上面的接着往下走。
import { HIDDEN, K, M, REST } from '../defs';
import { breakPiece, gone, grind, loose } from './damage';
import { crush } from './fall';
import { bounds, dust, fracture, impact, puff, spark } from './events';
import { CP, distObb, qrotInv } from './math';
import { ACTIVE, FROZEN, GONE, INTACT, PARTIAL, type State } from './state';
import { splitBody, touch } from './structure';

interface Hit { j: number; x: number; y: number; z: number; nx: number; ny: number; nz: number; parts: Set<number>; t: number }
const big = new Map<number, Hit>(), P = new Float64Array(7), V = new Float64Array(3), W = new Float64Array(3), N = new Float64Array(3), F = { x: 0, y: 0, z: 0 };
/** 打碎静止构件要多少焦耳。冻住的柱子只折一半，不然自家掉下来的碎块就能把它敲断 */
const breakE = (s: State, p: number) => 22000 * Math.pow(s.tough[p] * (s.kind[p] === K.column || s.kind[p] === K.core ? Math.sqrt(s.brittle[p]) : s.brittle[p]), 1.5);
const todo: { p: number; b: number; e: number; dv: number }[] = [], press = new Map<number, number>(), pinch = new Map<number, number>(), bear = new Map<number, number>(), heavy = new Map<number, number>();
/** 有没有质量。这一步同步过之后才碎出来的块还没称过，旧碰撞盒却已经记在它名下：拿它去除会得出坏数，写进磨损就再也打不断了 */
const heft = (s: State, b: number) => s.bmass[b] > 0 && s.pmass[b] > 0;
const spare = (s: State) => s.spare();
/** 往下坐的大块蹭到汽车、旁边的楼的那几件 */ const scrape = new Set<number>();
export function clearImpacts() { big.clear(); todo.length = 0; press.clear(); pendingShots.length = 0; }

export function handleContacts(s: State) {
  const h = s.h; todo.length = 0; press.clear(); pinch.clear(); bear.clear(); heavy.clear(); scrape.clear();
  s.q.drainContactForceEvents(e => {
    const mag = e.totalForceMagnitude(), J = mag * h, p1 = s.colPart.get(e.collider1()), p2 = s.colPart.get(e.collider2()); e.totalForce(F); const o1 = p1 === undefined ? s.shotCol.get(e.collider1()) ?? REST : s.owner[p1], o2 = p2 === undefined ? s.shotCol.get(e.collider2()) ?? REST : s.owner[p2]; // 投射物没有对应的块，按它的体算：靠自己的重量也砸得穿
    if (p1 !== undefined) side(p1, o1, p2, o2, J, mag); if (p2 !== undefined) side(p2, o2, p1, o1, J, mag);
    if (p1 === undefined || p2 === undefined) shotHit(s, e.collider1(), e.collider2(), J);
  });
  /** 两边撞前的接近速度：冲量再大，本来没在动的就不算撞（挤出来的不算） */
  function closing(p: number, b: number, ob: number) { s.partPose(p, P); let x = P[0], y = P[1], z = P[2]; if (ob >= 0 && s.alive[ob]) { s.worldCom(ob, W); distObb(P, 0, s.half, p * 3, W[0], W[1], W[2]); x = CP[0]; y = CP[1]; z = CP[2]; } /* 取这件上离对方最近的点：拿长柱子的中心算，转着的板子会显得飞快 */ if (b >= 0) s.velAt(b, x, y, z, V, true); else V.fill(0); let a = V[0], c = V[1], d = V[2]; if (ob >= 0 && s.alive[ob]) { s.velAt(ob, x, y, z, V, true); a -= V[0]; c -= V[1]; d -= V[2]; } return Math.hypot(a, c, d); }
  function side(p: number, b: number, op: number | undefined, ob: number, J: number, mag: number) {
    if (b === HIDDEN) return;
    if (b < 0) { // 静止的构件挨撞或受压：按撞它的那个体的真实质量算
      if (ob < 0 || !s.alive[ob] || !heft(s, ob)) return; const r = s.bmass[ob] / s.pmass[ob]; let dv = J / s.pmass[ob]; if (dv > 0.8) dv = Math.min(dv, 1.2 * closing(p, b, ob)); if (dv > 0.8) todo.push({ p, b: ob, e: 0.5 * s.bmass[ob] * dv * dv, dv }); if (s.parts[ob].length > 1) press.set(p, (press.get(p) ?? 0) + mag * r); return;
    }
    if (!s.alive[b] || !heft(s, b)) return; if (s.falling[b]) { if (ob < 0 && op === undefined) s.leanAt[b] = s.t; if (J > 0.2 * s.pmass[b]) scrape.add(p); return; } if ((s.parts[b].length === 1 || s.lump[b]) && ob >= 0 && s.parts[ob].length > 1 && s.bmass[ob] > 15000) { heavy.set(p, ob); pinch.set(p, (pinch.get(p) ?? 0) + mag * s.bmass[ob] / s.pmass[ob]); } let dv = J / s.pmass[b]; if (dv > 1.1) dv = Math.min(dv, 1.25 * closing(p, b, ob));
    if (s.bst[b] === FROZEN) { if (dv > 1.2 && ob >= 0) { s.setBst(b, ACTIVE); if (dv > 1.5 && s.parts[b].length > 1 && s.blds[s.bbld[b]].car) impact(s, CP[0], CP[1], CP[2], 0, 1, 0, 0.5 * s.bmass[b] * dv * dv, s.blds[s.bbld[b]].mat), dv > 2.2 && smash.push(b, CP[0], CP[1], CP[2], dv); /* 停着的车挨砸：这一下也要响、要瘪 */ } if (s.parts[b].length === 1 && ob >= 0 && s.bmass[ob] > 20 * s.bmass[b] && dv > 6) todo.push({ p, b, e: 0, dv }); return; }
    if (s.parts[b].length > 1 && !s.lump[b]) {
      if (s.bmass[b] > 60000 && !s.blds[s.bbld[b]].car) bear.set(p, (bear.get(p) ?? 0) + mag * s.bmass[b] / s.pmass[b]);
      let k = big.get(b); if (!k) big.set(b, k = { j: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, parts: new Set(), t: s.t }); if (k.t !== s.t) { const q = 0.55; k.j *= q; k.x *= q; k.y *= q; k.z *= q; k.nx *= q; k.ny *= q; k.nz *= q; k.t = s.t; if (k.j < 0.3 * s.pmass[b]) k.parts.clear(); }
      s.partPose(p, P); let x = P[0], y = P[1], z = P[2]; if (op !== undefined && s.mass[op] < s.mass[p]) { s.partPose(op, P); x = P[0]; y = P[1]; z = P[2]; }
      const l = mag || 1; s.velAt(b, x, y, z, V, true); const sg = V[0] * F.x + V[1] * F.y + V[2] * F.z > 0 ? -1 : 1; k.j += J; k.x += x * J; k.y += y * J; k.z += z * J; k.nx += sg * F.x / l * J; k.ny += sg * F.y / l * J; k.nz += sg * F.z / l * J; k.parts.add(p); return;
    }
    if (dv > 1.1) todo.push({ p, b, e: 0.5 * s.bmass[b] * dv * dv, dv });
  }
  // 车被砸：挨着的车窗碎
  for (let i = 0; i < smash.length; i += 5) { const b = smash[i]; if (s.alive[b]) for (const p of s.parts[b].slice()) if (s.owner[p] === b && s.kind[p] === K.glass) { s.partPose(p, P); if (Math.hypot(P[0] - smash[i + 1], P[1] - smash[i + 2], P[2] - smash[i + 3]) < 0.7 + 0.28 * smash[i + 4]) breakPiece(s, p, { crush: true }); } } smash.length = 0;
  let sc = 0; for (const p of scrape) { const b = s.owner[p]; if (b >= 0 && s.falling[b] && ++sc < 6) { crush(s, s.blds[s.bldOf[p]], p, b, s.lv[b * 3 + 1]); s.splitQueue.add(b); } }
  for (const h of todo) { if (h.p !== undefined && s.owner[h.p] === REST) hitStatic(s, h.p, h.b, h.e, h.dv); else if (s.owner[h.p] === h.b && s.alive[h.b]) hitSingle(s, h.p, h.b, h.e, h.dv); }
  // 外来大块压在还站着的楼上：总力和作用点记下来，下面各层柱子要一起扛（撞击力很大，但短，所以做平滑）
  for (const b of s.blds) if (b && b.push.n > 1) b.push.n *= 0.86;
  for (const [p, f] of press) { if (s.owner[p] !== REST || !(f > 0)) continue; const b = s.blds[s.bldOf[p]], g = Math.min(f, b.mass * 40) * 0.14, u = b.push, t = u.n + g, k = g / t, i = p * 7; u.x += (s.loc[i] - u.x) * k; u.y += (s.loc[i + 1] - u.y) * k; u.z += (s.loc[i + 2] - u.z) * k; u.n = t; if (t > b.storeyMass) b.hot = Math.max(b.hot, s.t + 0.3); }
  for (const [p, f] of press) squeeze(s, p, f);
  // 夹在大块底下的散件：扛不住就碎，再碎就成粉。不然几块碎渣能把几百吨的楼顶在半空
  for (const [p, f] of pinch) { const b = s.owner[p]; if (b < 0 || !s.alive[b] || s.fade[b] < Infinity) continue; const i = p * 3, a = Math.pow(8 * s.half[i] * s.half[i + 1] * s.half[i + 2], 2 / 3), m = s.mat[p], cap = a * (m === M.steel || m === M.car ? 6e6 : s.kind[p] === K.wall && s.parent[p] < 0 ? 1.5e5 : 3.2e5); if (heavy.get(p) !== undefined && s.t > s.lively[heavy.get(p)!]) continue; if (f > cap && s.rand() < h * (1 + 8 * (f / cap - 1) ** 2)) { if (s.chunkN[p]) breakPiece(s, p, { crush: true }); else { s.partPose(p, P); grind(s, p); } } }
  // 大块自己压在支点上的那几件也有极限：几百吨压在一块楼板角上，板会被戳穿，于是继续往下坐，直到剩下的够轻
  for (const [p, f] of bear) { const b = s.owner[p]; if (b < 0 || !s.alive[b] || s.st[p] !== INTACT || s.parts[b].length < 2) continue; const k = s.kind[p], stub = s.parent[p] >= 0, g = s.blds[s.bldOf[p]].storeyMass * 9.81, cap = g * (stub ? 0.06 : k === K.column || k === K.core ? 0.45 : k === K.beam ? 0.3 : k === K.slab ? 0.12 : 0.05) * s.brittle[p] * (s.t < s.lively[b] ? 1 : 12); if (!(f >= cap)) continue;
    const w = s.wear[p] + h * Math.min(14, 1.5 + 5 * (f / cap - 1)); if (w < 1) { s.setWear(p, w); continue; } if (stub) { s.setAttach(p, -1); looseStub(s, p); } else breakPiece(s, p, { crush: true, whole: s.rand() > 0.7 * spare(s) }); s.splitQueue.add(b); }
  for (const [b, k] of big) { if (!s.alive[b] || s.parts[b].length < 2) { big.delete(b); continue; } if (k.t === s.t) hitClump(s, b, k); }
}

function hitSingle(s: State, p: number, b: number, e: number, dv: number) {
  s.partPose(p, P); const x = P[0], y = P[1], z = P[2], m = s.mat[p]; if (e > 150 && dv > 2) impact(s, x, y, z, 0, 1, 0, e, m);
  if (dv > 4 && s.mass[p] > 250) dust(s, x, y - s.half[p * 3 + 1], z, 0.5 + s.rad[b], Math.min(0.8, dv / 14), 0, 0.6, 0); if ((m === M.steel || m === M.car) && dv > 5) spark(s, x, y, z, 0, 2, 0, 5);
  if (s.lump[b]) { // 钢筋拉着的几块：摔得够狠就散，不够狠就整块留着
    const h = s.parent[p] >= 0 ? s.parent[p] : p; if (s.t - s.born[b] > 0.08 && dv > (3.4 + 1.6 * s.tough[p] * s.brittle[p]) * (0.75 + 0.8 * s.rand()) && s.st[h] === PARTIAL && s.rand() < 0.15 + spare(s)) { /* 已经忙不过来时多半留着整块，照样是真刚体 */ fracture(s, x, y, z, 0.4 + 0.3 * s.rad[b], m, s.lv.subarray(b * 3, b * 3 + 3), 4); gone(s, h, true); } return; }
  if (s.ruin?.shatter(p, b, dv)) return; if (!s.chunkN[p] || s.t - s.born[b] < 0.05) return; const br = m === M.steel || m === M.car || m === M.plastic ? 14 : m === M.wood ? 7 : 3.6 + 1.2 * s.tough[p] * s.brittle[p];
  if (dv > br * (0.8 + 0.6 * s.rand()) && s.rand() < spare(s)) { for (let k = 0; k < 3; k++) { s.lv[b * 3 + k] = s.lv[b * 3 + k] * 0.6 + s.lv2[b * 3 + k] * 0.4; } breakPiece(s, p, {}); }
}

/** 飞来的东西撞上还站着的构件 */
function hitStatic(s: State, p: number, b: number, e: number, dv: number) {
  if (s.st[p] !== INTACT) { // 断茬
    if (s.parent[p] >= 0 && s.attach[p] >= 0 && e > 6000) { const h = s.attach[p]; touch(s, h); s.partPose(p, P); s.setAttach(p, -1); looseStub(s, p); } return;
  }
  const bl = s.blds[s.bldOf[p]]; s.partPose(p, P); if (e > 200 && dv > 1.5) impact(s, P[0], P[1], P[2], 0, 1, 0, e, s.mat[p]); if (s.parent[p] >= 0) { if (e > 6000) { s.setAttach(p, -1); looseStub(s, p); } return; }
  if (s.kind[p] === K.column || s.kind[p] === K.core) { const j = b * 3, h = s.lv2[j] ** 2 + s.lv2[j + 2] ** 2, u = s.lv2[j + 1]; V[1] = u; e *= h / (h + V[1] ** 2 + 0.01); } // 擦着柱子往下掉的碎块伤不了柱子，横着撞上来的才算
  const need = breakE(s, p) * (bl.fixed && s.kind[p] !== K.glass ? 1e6 : 1); if (!(e >= need)) { if (e > need * 0.2) { s.setWear(p, Math.min(1, s.wear[p] + 0.5 * e / need)); touch(s, p); } return; }
  s.velAt(b, P[0], P[1], P[2], V, true); const v = Math.hypot(V[0], V[1], V[2]) || 1, r = Math.max(1.2, Math.min(4, s.rad[b] * 1.3)); s.worldCom(b, W);
  breakPiece(s, p, { blow: { x: W[0], y: W[1], z: W[2], r: Math.hypot(W[0] - P[0], W[1] - P[1], W[2] - P[2]) + r, amount: 40, impulse: Math.min(12, v * 0.55), dx: V[0] / v, dy: V[1] / v, dz: V[2] / v, up: 0 } }); if (s.owner[p] === HIDDEN) { bl.dirty = true; bl.hot = Math.max(bl.hot, s.t + 0.5); }
  if (s.alive[b]) keepGoing(s, b, 0.85 * Math.sqrt(Math.max(0, 1 - need / e))); // 撞穿了，带着剩下的速度继续走
}
function looseStub(s: State, c: number) { loose(s, c, false, 2); }
/** 恢复一部分撞前速度 */
function keepGoing(s: State, b: number, k: number) { for (let i = b * 3; i < b * 3 + 3; i++) { s.lv[i] += (s.lv2[i] - s.lv[i]) * k; s.av[i] += (s.av2[i] - s.av[i]) * k; } s.velDirty[b] = 1; s.touchBody(b); }

/** 静止构件被大块压着：超过承受力就慢慢压坏 */
function squeeze(s: State, p: number, f: number) {
  if (s.owner[p] !== REST || s.st[p] === GONE) return; const b = s.blds[s.bldOf[p]]; if (b.fixed) return; if (s.parent[p] >= 0) { if (f > 40000) { const h = s.parent[p]; if (s.st[h] === PARTIAL && s.owner[h] === REST) gone(s, h, true); else { s.setAttach(p, -1); looseStub(s, p); } } return; }
  const g = b.storeyMass * 9.81, cap = g * (s.kind[p] === K.column || s.kind[p] === K.core ? 0.5 : s.kind[p] === K.slab ? 0.06 : s.kind[p] === K.beam ? 0.12 : 0.05) * Math.max(0.3, s.tough[p]) * s.brittle[p]; if (!(f >= cap)) return;
  const w = s.wear[p] + s.h * ((f / cap - 1) ** 2 * 6 + 1); s.setWear(p, Math.min(1.01, w)); if (w > 1) { breakPiece(s, p, { crush: true }); b.dirty = true; b.hot = Math.max(b.hot, s.t + 0.5); }
}

/** 一大片连着的构件撞上东西 */
function hitClump(s: State, b: number, k: Hit) {
  s.velAt(b, k.x / k.j, k.y / k.j, k.z / k.j, V, true); const dv = Math.min(k.j / s.pmass[b], 1.2 * Math.hypot(V[0], V[1], V[2])); if (dv < 1.6 || s.t < s.cool[b]) return; const bl = s.blds[s.bbld[b]], x = k.x / k.j, y = k.y / k.j, z = k.z / k.j, nl = Math.hypot(k.nx, k.ny, k.nz) || 1, nx = k.nx / nl, ny = k.ny / nl, nz = k.nz / nl, L = s.parts[b], M0 = s.bmass[b], E = 0.5 * M0 * dv * dv;
  impact(s, x, y, z, nx, ny, nz, E, bl.car ? bl.mat : M.concrete);
  if (bl.car) { // 车和街道物件：狠撞才掉零件
    k.j = 0; s.cool[b] = s.t + 0.12; let br = 1; for (const p of L) br = Math.min(br, s.brittle[p]); if (dv < 5 * Math.sqrt(br)) return; // 冻透的轻轻一摔就碎
    for (const p of L.slice()) { if (s.owner[p] !== b || s.parent[p] >= 0) continue; s.partPose(p, P); const d = Math.hypot(P[0] - x, P[1] - y, P[2] - z), a = (dv - 4 * Math.sqrt(s.brittle[p])) / 7 * Math.max(0, 1 - d / 3.2); if (a > s.tough[p] * s.brittle[p] * (0.6 + 0.8 * s.rand())) breakPiece(s, p, {}); }
    if (dv > 6 && (bl.mat === M.car || bl.mat === M.steel)) spark(s, x, y, z, nx * 3, ny * 3 + 1, nz * 3, 14); splitBody(s, b); return;
  }
  qrotInv(N, 0, s.pose, b * 7 + 3, nx, ny, nz); const hitParts = new Set(k.parts); savePre(s, b); k.j = 0; k.x = k.y = k.z = k.nx = k.ny = k.nz = 0; k.parts.clear(); s.cool[b] = s.t + 0.05;
  const cols: number[] = []; let lo = 99, hi = -99; for (const p of L) if ((s.kind[p] === K.column || s.kind[p] === K.core) && s.st[p] === INTACT && s.parent[p] < 0) { cols.push(p); lo = Math.min(lo, s.floor[p]); hi = Math.max(hi, s.floor[p]); }
  const o = bounds(s, [...hitParts]); dust(s, x, o.min[1] + 0.3, z, Math.min(6, 1.5 + dv * 0.4), Math.min(1, dv / 7), 0, 1, 0);
  if (Math.abs(N[1]) > 0.55 && cols.length) {
    const f = N[1] > 0 ? lo : hi, row = cols.filter(p => s.floor[p] === f), cy = row.reduce((a, p) => a + s.loc[p * 7 + 1], 0) / row.length; let up = 0; for (const p of L) if (N[1] > 0 ? s.loc[p * 7 + 1] > cy : s.loc[p * 7 + 1] < cy) up += s.mass[p];
    // 压扁一层要的能量按"这栋楼自己一层从一层高掉下来"折算，和资产单位无关
    const need = bl.storeyMass * 14 * row.length / Math.max(1, bl.storeys.find(q => s.floor[q.cols[0]] === f)?.cols.length ?? row.length), frac = 0.5 * up * dv * dv / need;
    if (frac > 0.3) { s.lively[b] = Math.max(s.lively[b], Math.min(s.t + 2.5, Math.max(bl.releasedAt, s.born[b]) + 7));
      // 整块猛地一震：上面几层的玻璃大多保不住，墙也震裂几块
      for (const p of L.slice()) if (s.owner[p] === b && s.st[p] === INTACT && s.parent[p] < 0) { const d = Math.abs(s.floor[p] - f); if (s.kind[p] === K.glass ? s.rand() < 0.75 - 0.13 * d : s.kind[p] === K.wall && d < 3 && s.rand() < 0.05 * Math.min(2, frac)) breakPiece(s, p, { crush: true, whole: s.kind[p] === K.wall && s.rand() < 0.5 }); }
      const n = Math.min(row.length, Math.ceil(row.length * Math.min(1, frac))); row.sort((p, q) => d2(s, p, x, z) - d2(s, q, x, z)); const all = n === row.length; for (let i = 0; i < n; i++) breakPiece(s, row[i], { crush: true });
      const pr = 0.7 * Math.min(1, frac), side: number[] = []; for (const p of L.slice()) if (s.owner[p] === b && s.floor[p] === f && s.parent[p] < 0 && s.st[p] !== GONE && s.kind[p] !== K.slab && s.kind[p] !== K.beam && s.kind[p] !== K.column) side.push(p);
      for (const p of side) if (s.kind[p] === K.glass || s.rand() < pr) crushLight(s, p);
      if (all) puff(s, bl, o, Math.min(1, 0.5 + frac * 0.2)); s.ev.push({ k: 'shake', e: { pos: [x, y, z], amount: Math.min(1, up / 4e5), duration: 0.5 } }); if (all && up > bl.storeyMass * 0.5) s.ev.push({ k: 'collapse', e: { pos: [x, y, z], size: [bl.def.size[0], 3, bl.def.size[2]], mass: up / 1000, building: bl.name } });
      const go = Math.sqrt(Math.max(0, 1 - Math.min(1, need / (0.5 * up * dv * dv)) * 0.45)); if (all) crackSlabs(s, b, hitParts, Math.min(1, frac));
      splitBody(s, b, undefined); // 还压着地的一片保持撞后速度，上面的接着往下走
      if (all) for (let q = 0; q < s.nb; q++) if (s.alive[q] && s.bbld[q] === bl.id && s.parts[q].length > 1 && s.bst[q] === ACTIVE && (q === b || s.born[q] === s.t) && !s.parts[q].some(p => hitParts.has(p))) { copyPre(s, q, go); s.cool[q] = s.t + 0.1; }
      return;
    }
  }
  // 侧着撞、或没几层了：撞点附近碎，连接沿撞击面断开
  const r = Math.min(7, 1.6 + dv * 0.45), a = Math.min(4, dv / 3.2); for (const p of L.slice()) { if (s.owner[p] !== b || s.parent[p] >= 0 || s.st[p] === GONE) continue; s.partPose(p, P); const d = Math.hypot(P[0] - x, P[1] - y, P[2] - z); if (s.kind[p] === K.glass ? dv > 2 && d < r * 3 : hitParts.has(p) ? a > s.tough[p] * s.brittle[p] * (0.5 + s.rand()) : d < r && a * (1 - d / r) > s.tough[p] * s.brittle[p] * (0.5 + s.rand())) breakPiece(s, p, { crush: true, whole: s.rand() > 0.6 * spare(s) }); }
  crackSlabs(s, b, hitParts, Math.min(1, dv / 9)); if (dv > 4) for (const p of L) if (s.parent[p] < 0) { const i = p - bl.base; for (let e = bl.adj0[i]; e < bl.adj0[i + 1]; e++) if (s.rand() < (dv - 3) * 0.02) s.cutLink(bl.adjLink[e]); }
  splitBody(s, b);
}
const d2 = (s: State, p: number, x: number, z: number) => { s.partPose(p, P); return (P[0] - x) ** 2 + (P[2] - z) ** 2; };
/** 被压扁那层里的东西：轻的隔断、天花、家具一半直接成灰，不值得给它们算物理 */
function crushLight(s: State, p: number) { if (s.mass[p] < 160 && s.kind[p] !== K.glass) { if (s.rand() < 0.5) grind(s, p); else breakPiece(s, p, { crush: true, whole: true }); } else breakPiece(s, p, { crush: true, whole: s.rand() > 0.7 * spare(s) }); }
/** 贴地的那片楼板之间断开 */
function crackSlabs(s: State, b: number, hit: Set<number>, k: number) { const bl = s.blds[s.bbld[b]]; for (const p of hit) { if (s.owner[p] !== b || s.parent[p] >= 0) continue; const i = p - bl.base; for (let a = bl.adj0[i]; a < bl.adj0[i + 1]; a++) if (s.rand() < (0.45 + 0.35 * spare(s)) * k) s.cutLink(bl.adjLink[a]); if (s.st[p] === INTACT && s.rand() < 0.45 * k && s.rand() < spare(s)) breakPiece(s, p, { crush: true }); } }
/** q 从 b 里分出来（同一坐标系）：按 b 撞前的运动乘 k 给速度 */
const PRE = new Float64Array(9);
function savePre(s: State, b: number) { s.worldCom(b, W); for (let c = 0; c < 3; c++) { PRE[c] = W[c]; PRE[3 + c] = s.lv2[b * 3 + c]; PRE[6 + c] = s.av2[b * 3 + c]; } }
function copyPre(s: State, q: number, k: number) {
  s.recalc(q); s.worldCom(q, W); const i = q * 3, x = W[0] - PRE[0], y = W[1] - PRE[1], z = W[2] - PRE[2]; V[0] = PRE[3] + PRE[7] * z - PRE[8] * y; V[1] = PRE[4] + PRE[8] * x - PRE[6] * z; V[2] = PRE[5] + PRE[6] * y - PRE[7] * x;
  for (let c = 0; c < 3; c++) { s.lv[i + c] = V[c] * k; s.av[i + c] = PRE[6 + c] * k; s.lv1[i + c] = s.lv2[i + c] = s.lv[i + c]; s.av1[i + c] = s.av2[i + c] = s.av[i + c]; } s.velDirty[q] = 1; s.touchBody(q);
}
/** 投射物第一次撞上：结算它带的伤害 */
const pendingShots: number[] = [], smash: number[] = [];
function shotHit(s: State, c1: number, c2: number, J: number) { for (const [b, o] of s.shot) { if (o.doneAt < Infinity || !s.rb[b] || J < s.pmass[b] * 1.5) continue; if (s.shotCol.get(c1) === b || s.shotCol.get(c2) === b) { o.doneAt = s.t; pendingShots.push(b); } } }
export function takeShots() { return pendingShots.splice(0); }
