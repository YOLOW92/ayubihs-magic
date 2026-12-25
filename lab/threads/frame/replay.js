// 查“画面变没变”用：同一份源码跑两遍，物理线程给的东西本来就不一样，没法逐帧比。
// 先录一遍物理线程发来的全部消息（存浏览器自带的库里），之后每份打包都放这一份录像，主线程吃到的东西逐字节相同。MODE 由 run.py 换成 rec 或 play。
(() => {
  // 楼和摆件是谁先下载完谁先摆，件号每次不同：下载排成一队，一个读完才放下一个
  const F = window.fetch.bind(window); let line = Promise.resolve(); window.fetch = (...a) => { const p = line.then(() => F(...a)).then(async r => new Response(r.status === 204 || r.status === 304 ? null : await r.arrayBuffer(), { status: r.status, headers: r.headers })); line = p.catch(() => 0); return p; };
  const W = window.Worker, mode = 'MODE', open = () => new Promise(r => { const q = indexedDB.open('rec', 1); q.onupgradeneeded = () => q.result.createObjectStore('g'); q.onsuccess = () => r(q.result); });
  const G = [[]]; let warm = null, tape = null;
  if (mode === 'play') tape = open().then(d => new Promise(r => { const q = d.transaction('g').objectStore('g').get('all'); q.onsuccess = () => r(q.result); }));
  window.__save = () => open().then(d => new Promise(r => { const t = d.transaction('g', 'readwrite'); t.objectStore('g').put({ G, warm }, 'all'); t.oncomplete = () => r(G.length); }));
  window.Worker = function (u, o) {
    const w = new W(u, o), pm = w.postMessage.bind(w); let on = false, at = 0;
    w.postMessage = (m, t) => {
      if (m && m.k === 'init' && 'maxBodies' in m) { on = true; if (mode === 'rec') w.addEventListener('message', e => { const d = e.data; if (d.k === 'warm') warm = d; else if (d.k === 'sync') G.push([]); else if (d.k !== 'ready') G[G.length - 1].push(structuredClone(d)); }); else { setTimeout(() => w.onmessage({ data: { k: 'ready' } }), 0); return; } }
      if (!on || mode === 'rec') return pm(m, t);
      if (m.k === 'warm') tape.then(T => w.onmessage({ data: T.warm })); if (m.k === 'sync') tape.then(T => { for (const d of T.G[at++] || []) w.onmessage({ data: structuredClone(d) }); w.onmessage({ data: { k: 'sync', id: m.id } }); });
    }; return w;
  };
})();
