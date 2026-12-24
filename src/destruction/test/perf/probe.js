// 逐帧计时：把各系统的 update/late/渲染、事件派发、GL 上传都包一层，最后列出超过 33 毫秒的帧各花在哪。由 make.py 塞进场景 JSON
window.__probe = (() => {
  const g = __game, c = g.ctx, cur = {}, rows = []; let on = false, last = 0, heap = 0;
  const wrap = (o, m, k) => { const f = o[m]; if (typeof f !== 'function') return; o[m] = function (...a) { const t = performance.now(); try { return f.apply(this, a); } finally { cur[k] = (cur[k] || 0) + performance.now() - t; } }; };
  for (const k of ['player', 'destruction', 'fx', 'lights', 'audio', 'render']) { wrap(c[k], 'update', k); wrap(c[k], 'late', k + 'L'); } wrap(c.render, 'render', 'draw');
  const em = c.bus.emit; c.bus.emit = function (k, e) { const t = performance.now(); em.call(this, k, e); const n = 'ev:' + k; cur[n] = (cur[n] || 0) + performance.now() - t; cur['#' + k] = (cur['#' + k] || 0) + 1; };
  const gl = c.render.renderer.getContext(); for (const m of ['texSubImage2D', 'texImage2D', 'texSubImage3D', 'bufferData', 'bufferSubData', 'linkProgram', 'getProgramParameter', 'readPixels', 'clientWaitSync', 'getQueryParameter']) wrap(gl, m, 'gl:' + m);
  for (const k of ['raycast', 'moveCapsule', 'groundHeight', 'nearbyBodies', 'bodyPose', 'standing', 'damage']) wrap(c.destruction, k, 'D.' + k);
  const D = c.destruction; let lastW = -1;
  // 量 rAF 间隔用独立的一条链
  const tick = () => { requestAnimationFrame(tick); const n = performance.now(); if (on) { const h = performance.memory.usedJSHeapSize; let cpu = 0; for (const k of ['player', 'destruction', 'fx', 'lights', 'audio', 'render', 'playerL', 'destructionL', 'fxL', 'lightsL', 'audioL', 'renderL', 'draw']) cpu += cur[k] || 0; rows.push({ dt: n - last, now: c.time.now, cpu, gc: h < heap - 2e6 ? (heap - h) / 1048576 : 0, tr: c.render.renderer.info.render.triangles, w: window.__destr.last?.last_ms ?? 0, p: { ...cur } }); heap = h; } for (const k in cur) delete cur[k]; last = n; }; requestAnimationFrame(tick);
  return {
    start() { rows.length = 0; on = true; last = performance.now(); D.stats(); }, stop() { on = false; },
    report(name, top = 14) {
      on = false; const R = rows.slice(1), s = R.map(r => r.dt).sort((a, b) => a - b), q = x => +(s[Math.min(s.length - 1, Math.floor(s.length * x))] ?? 0).toFixed(1), avg = f => +(R.reduce((a, r) => a + f(r), 0) / Math.max(1, R.length)).toFixed(2);
      const sum = {}; for (const r of R) for (const k in r.p) sum[k] = (sum[k] || 0) + r.p[k]; for (const k in sum) sum[k] = +(sum[k] / R.length).toFixed(2);
      const line = r => `${r.now.toFixed(2)} 间隔${r.dt.toFixed(0)} 脚本${r.cpu.toFixed(0)}${r.gc ? ' 回收' + r.gc.toFixed(0) + 'M' : ''} 物理步${r.w} | ` + Object.entries(r.p).filter(([k, v]) => k[0] !== '#' && v > 1.2).sort((a, b) => b[1] - a[1]).slice(0, 9).map(([k, v]) => k + ' ' + v.toFixed(1)).join(', ');
      return { name, frames: R.length, avg: avg(r => r.dt), cpu_avg: avg(r => r.cpu), p50: q(.5), p95: q(.95), p99: q(.99), max: q(1), over16: R.filter(r => r.dt > 16.7).length, over33: R.filter(r => r.dt > 33.4).length, tris_max: Math.max(...R.map(r => r.tr)), gcs: R.filter(r => r.gc).length, mean: sum, slow: [...R].sort((a, b) => b.dt - a.dt).slice(0, top).sort((a, b) => a.now - b.now).map(line), destr: D.stats(), gpu: c.render.stats?.().gpu };
    },
    /** 让角色站到楼正面前，准星对着楼的本地坐标 at（x 右、y 上、z 离正面多远） */
    face(id, at, dist = 13) {
      const n = window.__destr.view.insts.find(i => i && (i.name === id)), q = n.pose, yaw = 2 * Math.atan2(q[4], q[6]), hz = n.L.json.size[2] / 2, W = (x, y, z) => [q[0] + x * Math.cos(yaw) + z * Math.sin(yaw), q[1] + y, q[2] - x * Math.sin(yaw) + z * Math.cos(yaw)], T = W(at[0], at[1], hz + (at[2] ?? 0)), S = W(at[0] * 0.3, 0, hz + dist); const d = [T[0] - S[0], T[1] - 1.6, T[2] - S[2]]; c.player.warp([S[0], c.destruction.groundHeight(S[0], S[2]) + 0.02, S[2]], Math.atan2(-d[0], -d[2]), Math.atan2(d[1], Math.hypot(d[0], d[2]))); return S;
    },
    aimAt(id, at) { // 不挪位置，只转头；按真实准星误差迭代几次由调用方每帧调
      const n = window.__destr.view.insts.find(i => i && i.name === id), q = n.pose, yaw = 2 * Math.atan2(q[4], q[6]), hz = n.L.json.size[2] / 2, z = hz + (at[2] ?? 0), T = [q[0] + at[0] * Math.cos(yaw) + z * Math.sin(yaw), q[1] + at[1], q[2] - at[0] * Math.sin(yaw) + z * Math.cos(yaw)], C = c.render.camera.position, d = [T[0] - C.x, T[1] - C.y, T[2] - C.z]; c.player.yaw = Math.atan2(-d[0], -d[2]); c.player.pitch = Math.atan2(d[1], Math.hypot(d[0], d[2]));
    },
    wait: s => new Promise(r => setTimeout(r, s * 1000)),
    async click() { g.mouse('left', true); await this.wait(.06); g.mouse('left', false); },
    /** 沿一层柱子的高度从左到右轰一排，直到楼塌 */
    async wreck(id, xs = [-5, 0, 5, -3, 3], y = 1.6, gap = .75) { g.key('Digit1', true); await this.wait(.08); g.key('Digit1', false); for (const x of xs) { for (let k = 0; k < 4; k++) { this.aimAt(id, [x, y]); await this.wait(.05); } await this.click(); await this.wait(gap); } },
  };
})();
