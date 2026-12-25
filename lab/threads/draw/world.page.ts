// 页面那头：开画布交给线程，收按键鼠标、照着线程发来的单子改界面。游戏本身在 world.worker.ts 里。
import url from './world.worker.ts?worker&url';
const CODES = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyE', 'KeyR', 'KeyH', 'KeyB', 'Space', 'ShiftLeft', 'Tab', 'Backspace', 'Escape', 'Enter', 'AltLeft', ...Array.from({ length: 9 }, (_, i) => 'Digit' + (i + 1))];
/** sync：线程每帧最多等页面几毫秒，等它把这一拍的输入写完；0 是不等 */
export function start(sync = 3) {
  const cv = document.createElement('canvas'), app = document.getElementById('app')!, off = cv.transferControlToOffscreen(), w = new Worker(new URL(url, location.href).href + location.search, { type: 'module' }), N = new Map<number, HTMLElement>(), store: Record<string, string> = {}; app.append(cv);
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; store[k] = localStorage.getItem(k)!; } } catch { /* 读不了就当没有 */ }
  const iso = self.crossOriginIsolated, ctl = iso ? new SharedArrayBuffer(64) : null, keys = iso ? new SharedArrayBuffer(256 * 16) : null, c = ctl && new Int32Array(ctl), k = keys && new Int32Array(keys);
  /** 有共享内存就写表，线程一帧开头当场读到；没有就发消息，赶不上的晚一帧 */
  const put = (t: number, a: number, x: number, y: number, name: string, f: Record<string, unknown>) => { if (c && k) { const i = (c[0] & 255) * 4; k[i] = t; k[i + 1] = a; k[i + 2] = x; k[i + 3] = y; Atomics.add(c, 0, 1); } else w.postMessage({ ev: [name, f] }); };
  addEventListener('keydown', e => { if (e.repeat) return; if (['Space', 'Tab', 'AltLeft'].includes(e.code)) e.preventDefault(); const i = CODES.indexOf(e.code); if (i >= 0) put(0, i, 0, 0, 'keydown', { code: e.code, repeat: false }); }); addEventListener('keyup', e => { const i = CODES.indexOf(e.code); if (i >= 0) put(1, i, 0, 0, 'keyup', { code: e.code }); });
  addEventListener('mousedown', e => put(2, e.button, 0, 0, 'mousedown', { button: e.button })); addEventListener('mouseup', e => put(3, e.button, 0, 0, 'mouseup', { button: e.button })); addEventListener('mousemove', e => put(4, 0, e.movementX, e.movementY, 'mousemove', { movementX: e.movementX, movementY: e.movementY }));
  addEventListener('wheel', e => put(5, e.deltaMode, Math.round(e.deltaY * 64), 0, 'wheel', { deltaY: e.deltaY, deltaMode: e.deltaMode }), { passive: true }); addEventListener('contextmenu', e => e.preventDefault()); for (const t of ['blur', 'pointerdown']) addEventListener(t, () => w.postMessage({ ev: [t, {}] }));
  addEventListener('resize', () => w.postMessage({ ev: ['resize', { w: innerWidth, h: innerHeight }] })); document.addEventListener('pointerlockchange', () => w.postMessage({ lock: document.pointerLockElement === app })); document.addEventListener('visibilitychange', () => w.postMessage({ hidden: document.hidden }));
  if (c) { const beat = () => { requestAnimationFrame(beat); Atomics.add(c, 1, 1); Atomics.notify(c, 1); }; requestAnimationFrame(beat); }
  w.onmessage = e => {
    const m = e.data; if (m.err) { console.error('游戏线程：' + m.err); return; } if (m.save) { try { localStorage.setItem(m.save[0], m.save[1]); } catch { /* 存不了就算了 */ } return; } if (m.lock !== undefined) { if (m.lock) void (app.requestPointerLock() as unknown as Promise<void>)?.catch?.(() => { }); else document.exitPointerLock(); return; } if (!m.dom) return;
    for (const [op, id, a, b, d] of m.dom) { if (op === 'id') { N.set(id, document.getElementById(a)!); continue; } if (op === 'new') { N.set(id, document.createElement(a)); continue; } if (op === 'q') { const x = N.get(a)?.querySelector<HTMLElement>(b); if (x) N.set(id, x); continue; } const n = N.get(id) as any; if (!n) continue;
      if (op === 'set') n[a] = b; else if (op === 'cls') n.classList.toggle(a, b); else if (op === 'sty') { if (a.startsWith('--')) n.style.setProperty(a, b); else n.style[a] = b; } else if (op === 'app') { const x = N.get(a); if (x) n.append(x); } else if (op === 'call') n[a](b, d); else if (op === 'on') n.addEventListener(a, () => w.postMessage({ node: [id, a, 'value' in n ? { value: n.value, checked: n.checked } : {}] })); }
  };
  w.onerror = e => console.error('游戏线程：' + e.message); w.postMessage({ init: { cv: off, base: document.baseURI, search: location.search, w: innerWidth, h: innerHeight, store, ctl, keys, sync } }, [off]);
}
