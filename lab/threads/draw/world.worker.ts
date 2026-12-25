// 整个游戏放进线程：先把页面才有的东西补上假的，再跑 src/main.ts，那边一行不改。页面那头是 world.page.ts。
// 补的只有四样：相对网址、document/window（界面的元素操作攒成一批发回页面照做）、按键鼠标、图片解码。声音没补：AudioContext 线程里没有。
type Msg = { init?: Init; ev?: [string, Record<string, unknown>]; node?: [number, string, Record<string, unknown>]; lock?: boolean; hidden?: boolean };
interface Init { cv: OffscreenCanvas; base: string; search: string; w: number; h: number; store: Record<string, string>; ctl: SharedArrayBuffer | null; keys: SharedArrayBuffer | null; sync: number }
const G = self as any, page = G.postMessage.bind(G) as (m: unknown, t?: Transferable[]) => void; let ops: unknown[][] = [], ids = 0;
const nodes = new Map<number, El>(), send = (...a: unknown[]) => { if (!ops.length) queueMicrotask(flush); ops.push(a); }; const flush = () => { if (ops.length) { const o = ops; ops = []; page({ dom: o }); } };
/** 假元素：读的是自己记着的值，写的攒起来发给页面 */
class El extends EventTarget {
  id = ++ids; private v: Record<string, unknown> = {}; private kids = new Map<string, El>(); children: El[] = []; private cls = new Set<string>(); classList: any; style: any;
  constructor(born?: unknown[]) {
    super(); nodes.set(this.id, this); if (born) send(born[0], this.id, ...born.slice(1)); const me = this;
    this.classList = { add: (...c: string[]) => { for (const k of c) if (!me.cls.has(k)) { me.cls.add(k); send('cls', me.id, k, true); } }, remove: (...c: string[]) => { for (const k of c) if (me.cls.has(k)) { me.cls.delete(k); send('cls', me.id, k, false); } }, contains: (k: string) => me.cls.has(k), toggle(k: string, on = !me.cls.has(k)) { on ? this.add(k) : this.remove(k); return on; }, replace(a: string, b: string) { this.remove(a); this.add(b); } };
    this.style = new Proxy({} as Record<string, string>, { get: (t, k: string) => k === 'setProperty' ? (n: string, x: string) => { if (t[n] !== x) { t[n] = x; send('sty', me.id, n, x); } } : t[k] ?? '', set: (t, k: string, x: string) => { if (t[k] !== x) { t[k] = x; send('sty', me.id, k, x); } return true; } });
    for (const k of ['textContent', 'innerHTML', 'hidden', 'type', 'min', 'max', 'step', 'value', 'checked', 'id_']) Object.defineProperty(this, k, { get: () => me.v[k] ?? '', set: x => { me.v[k] = x; if (k === 'innerHTML' || k === 'textContent') me.children = []; send('set', me.id, k, x); } });
    for (const k of ['onclick', 'oninput', 'onchange', 'ondblclick']) { let f: unknown = null; Object.defineProperty(this, k, { get: () => f, set: x => { if (!f) { send('on', me.id, k.slice(2)); super.addEventListener(k.slice(2), e => (f as (e: Event) => void)?.(e)); } f = x; } }); }
  }
  get className() { return [...this.cls].join(' '); } set className(x: string) { this.cls = new Set(x.split(' ').filter(Boolean)); send('set', this.id, 'className', x); }
  querySelector(s: string) { if (s === 'button' && !this.children.some(c => c)) return null; let e = this.kids.get(s); if (!e) this.kids.set(s, e = new El(['q', this.id, s])); return e; }
  append(...c: unknown[]) { for (const x of c) if (x instanceof El) { this.children.push(x); send('app', this.id, x.id); } } remove() { send('call', this.id, 'remove'); } blur() { send('call', this.id, 'blur'); } animate(k: unknown, o: unknown) { send('call', this.id, 'animate', k, o); }
  requestPointerLock() { flush(); page({ lock: true }); return Promise.resolve(); } override addEventListener(t: string, f: any, o?: any) { send('on', this.id, t); super.addEventListener(t, f, o); }
}
class KeyboardEvent extends Event { }
/** 声音只补到载入不报错：清单当作读不到，游戏静音跑 */
class AudioBuffer { private d: Float32Array[]; sampleRate: number; length: number; constructor(o: { numberOfChannels: number; length: number; sampleRate: number }) { this.length = o.length; this.sampleRate = o.sampleRate; this.d = Array.from({ length: o.numberOfChannels }, () => new Float32Array(o.length)); } getChannelData(i: number) { return this.d[i]; } copyToChannel(a: Float32Array, i: number) { this.d[i].set(a); } }
const wrapped = <T extends new (...a: any[]) => any>(K: T, base: () => string) => class extends K { constructor(...a: any[]) { if (typeof a[0] === 'string') a[0] = new URL(a[0], base()).href; super(...a); } };
/** 图片在线程里没有 <img>：解成位图。翻转在解码时做掉，和页面里上传时翻是同一个结果 */
let I!: Init;
function setup(m: Init) {
  I = m; const doc = Object.assign(new EventTarget(), { baseURI: m.base, hidden: false, pointerLockElement: null as El | null, activeElement: null, timeline: { currentTime: null }, exitPointerLock: () => page({ lock: false }) }) as any, byId = new Map<string, El>(); let used = false;
  doc.getElementById = (id: string) => { let e = byId.get(id); if (!e) byId.set(id, e = new El(['id', id])); return e; }; doc.createElement = (t: string) => t === 'canvas' ? canvas() : new El(['new', t]); doc.createElementNS = (_n: string, t: string) => t === 'canvas' ? canvas(true) : new El(['new', t]);
  const canvas = (real = false) => { const c = (real && !used ? (used = true, m.cv) : new OffscreenCanvas(4, 4)) as any; c.style ??= {}; c.remove ??= () => { }; return c; };
  const store = { getItem: (k: string) => m.store[k] ?? null, setItem: (k: string, v: string) => { m.store[k] = v; page({ save: [k, v] }); } }, rawFetch = self.fetch.bind(self);
  Object.assign(G, { window: G, document: doc, localStorage: store, innerWidth: m.w, innerHeight: m.h, devicePixelRatio: 1, KeyboardEvent, AudioBuffer, HTMLElement: El, Request: wrapped(Request, () => m.base), fetch: (u: RequestInfo | URL, o?: RequestInit) => String(u).includes('assets/audio/') ? Promise.reject(new Error('线程里没有声音')) : rawFetch(typeof u === 'string' ? new URL(u, m.base).href : u, o) });
  if (m.keys) { // 屏幕要新画面时，先等页面把这一拍的按键鼠标写完（页面主线程闲着，通常早写好了），再做这一帧。不等的话鼠标会晚一帧
    const c = new Int32Array(m.ctl!), k = new Int32Array(m.keys), raf = self.requestAnimationFrame.bind(self); let r = 0, tick = 0; const drain = () => { const w = Atomics.load(c, 0); for (; r !== w; r = r + 1 | 0) { const i = (r & 255) * 4, [t, a, x, y] = [k[i], k[i + 1], k[i + 2], k[i + 3]]; fire(TYPES[t], t < 2 ? { code: CODES[a], repeat: false } : t < 4 ? { button: a } : t === 4 ? { movementX: x, movementY: y } : { deltaY: x / 64, deltaMode: a }); } }; let seen = -1;
    G.requestAnimationFrame = (f: FrameRequestCallback) => raf(t => { if (seen !== t) { seen = t; if (m.sync) { const n = Atomics.load(c, 1); if (n === tick) Atomics.wait(c, 1, n, m.sync); tick = Atomics.load(c, 1); } drain(); } f(t); });
  }
}
export const TYPES = ['keydown', 'keyup', 'mousedown', 'mouseup', 'mousemove', 'wheel'], CODES = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyE', 'KeyR', 'KeyH', 'KeyB', 'Space', 'ShiftLeft', 'Tab', 'Backspace', 'Escape', 'Enter', 'AltLeft', ...Array.from({ length: 9 }, (_, i) => 'Digit' + (i + 1))];
const fire = (t: string, f: Record<string, unknown>, at: EventTarget = self) => { const e = t.startsWith('key') ? new KeyboardEvent(t) : new Event(t); for (const k in f) Object.defineProperty(e, k, { value: f[k] }); at.dispatchEvent(e); };
for (const t of ['error', 'unhandledrejection']) self.addEventListener(t, e => page({ err: String((e as ErrorEvent).message ?? ((e as PromiseRejectionEvent).reason as Error)?.stack ?? (e as PromiseRejectionEvent).reason) }));
self.onmessage = async (e: MessageEvent<Msg>) => {
  const m = e.data; if (m.init) {
    setup(m.init); if (m.init.search.includes('nop=')) (await import('./nop')).nop(); const T = await import('three'); // three 的贴图读取器要 <img>，换成位图
    T.TextureLoader.prototype.load = function (u: string, ok?: (t: any) => void, _p?: unknown, no?: (e: unknown) => void) { const t = new T.Texture<any>(); fetch(u).then(r => { if (!r.ok) throw new Error(u + ' ' + r.status); return r.blob(); }).then(b => createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })).then(b => { t.image = b; t.needsUpdate = true; ok?.(t); }).catch(e => no?.(e)); return t; };
    await import('../src/main'); return; }
  if (m.lock !== undefined) { const d = G.document; d.pointerLockElement = m.lock ? d.getElementById('app') : null; d.dispatchEvent(new Event('pointerlockchange')); } else if (m.hidden !== undefined) { G.document.hidden = m.hidden; G.document.dispatchEvent(new Event('visibilitychange')); }
  else if (m.node) { const n = nodes.get(m.node[0]); if (n) { if ('value' in m.node[2]) { (n as any).value = m.node[2].value; (n as any).checked = m.node[2].checked; } fire(m.node[1], {}, n); } } else if (m.ev) { if (m.ev[0] === 'resize') { G.innerWidth = m.ev[1].w; G.innerHeight = m.ev[1].h; } fire(m.ev[0], m.ev[1]); }
};
