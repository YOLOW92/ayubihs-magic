// 素材仓：清单、按重要程度加载、解码。用 OfflineAudioContext 解码，点击解锁之前就能准备好，也不会触发自动播放警告。
import { TABLE } from './table';
export interface Info { v: { d: number; lv: number; li: number; sub: number; kb: number; lo?: 1 }[]; loop?: [number, number]; st?: number }
interface Slot { buf: AudioBuffer | null; rev: AudioBuffer | null; p: Promise<AudioBuffer | null> | null }
const REV_MB = 20;
export class Bank {
  info: Record<string, Info> = {}; slots = new Map<string, Slot>(); loadedKB = 0; pcmMB = 0; revMB = 0; count = 0; failed = 0;
  private dec: OfflineAudioContext | null = null; private decLo: OfflineAudioContext | null = null; private revQ: string[] = []; private revLRU: string[] = []; /** 挤掉的倒放缓冲留着重用：一块一两兆，边打边开新的会逼脚本引擎做整体回收，一次卡一两帧 */ private spare = new Map<string, AudioBuffer[]>();
  constructor(private base: string) {}
  async open() {
    const r = await fetch(this.base + 'sounds.json'); if (!r.ok) throw new Error('sounds.json ' + r.status);
    this.info = await r.json(); for (const n in this.info) this.info[n].v.forEach((_, i) => this.slots.set(n + '_' + i, { buf: null, rev: null, p: null }));
  }
  names() { return Object.keys(this.info); }
  get(name: string, i: number) { return this.slots.get(name + '_' + i)?.buf ?? null; }
  /** 任意一个已经能放的变体，没有就 -1 */
  any(name: string) { const n = this.info[name]?.v.length ?? 0; for (let i = 0; i < n; i++) if (this.get(name, i)) return i; return -1; }
  load(name: string, i: number): Promise<AudioBuffer | null> {
    const k = name + '_' + i, s = this.slots.get(k); if (!s) return Promise.resolve(null);
    return s.p ??= (async () => {
      try {
        const r = await fetch(`${this.base}${k}.opus`); if (!r.ok) throw new Error(String(r.status));
        const a = await r.arrayBuffer(); this.loadedKB += a.byteLength / 1024; const lo = this.info[name].v[i].lo; // 没有高频的声音按 24k 解码，内存减半
        const dec = lo ? (this.decLo ??= new OfflineAudioContext(1, 1, 24000)) : (this.dec ??= new OfflineAudioContext(1, 1, 48000)); s.buf = await dec.decodeAudioData(a); this.pcmMB += (s.buf.length * s.buf.numberOfChannels * 4) / 1048576; this.count++; return s.buf;
      } catch (e) { this.failed++; console.warn('声音加载失败', k, String(e)); return null; }
    })();
  }
  /** 按优先级从高到低。first：每个名字只要 1 个变体（先让什么都能响），pre：只要预载类 */
  async loadAll(o: { pre?: boolean; first?: boolean; par?: number } = {}) {
    const q: [string, number][] = []; for (const n in this.info) if (!o.pre || TABLE[n]?.pre) this.info[n].v.forEach((_, i) => { if (!o.first || !i) q.push([n, i]); });
    q.sort((a, b) => (a[1] ? 1 : 0) - (b[1] ? 1 : 0) || (TABLE[b[0]]?.pr ?? 0) - (TABLE[a[0]]?.pr ?? 0));
    const run = async () => { for (let j = q.shift(); j; j = q.shift()) await this.load(j[0], j[1]); }; await Promise.all(Array.from({ length: o.par ?? 4 }, run));
  }
  /** 倒放只用开头这么多秒 */
  seg(name: string) { return (TABLE[name]?.pr ?? 0) >= 8 ? 3.6 : 1.8; }
  hasRev(name: string, i: number) { return !!this.slots.get(name + '_' + i)?.rev; }
  /** 正放过的登记一下，空闲时把倒放缓冲备好 */
  wantRev(name: string, i: number) { const k = name + '_' + i, s = this.slots.get(k); if (!s || s.rev || this.revQ.includes(k)) return; this.revQ.push(k); }
  get revPending() { return this.revQ.length; }
  /** 做一个。返回还有没有 */
  pump() { const k = this.revQ.shift(); if (k) { const j = k.lastIndexOf('_'); this.prep(k.slice(0, j), +k.slice(j + 1)); } return this.revQ.length > 0; }
  prep(name: string, i: number) {
    const k = name + '_' + i, s = this.slots.get(k); if (!s?.buf) return null; if (s.rev) return s.rev;
    const b = s.buf, ch = b.numberOfChannels, len = Math.floor(this.seg(name) * b.sampleRate), n = Math.min(b.length, len), k2 = `${ch}|${len}|${b.sampleRate}`, r = this.spare.get(k2)?.pop() ?? new AudioBuffer({ numberOfChannels: ch, length: len, sampleRate: b.sampleRate });
    for (let c = 0; c < ch; c++) { const d = r.getChannelData(c), q = b.getChannelData(c); for (let i = len - n, j = n - 1; j >= 0; i++, j--) d[i] = q[j]; if (n < len) d.fill(0, 0, len - n); /* 空的垫在前头：播的时候按离结尾多远找位置 */ }
    this.revMB += (len * ch * 4) / 1048576; s.rev = r; this.revLRU.push(k);
    while (this.revMB > REV_MB && this.revLRU.length > 1) { const o = this.slots.get(this.revLRU.shift()!)!; if (o.rev) { const v = o.rev, q = `${v.numberOfChannels}|${v.length}|${v.sampleRate}`; this.revMB -= (v.length * v.numberOfChannels * 4) / 1048576; o.rev = null; (this.spare.get(q) ?? this.spare.set(q, []).get(q)!).push(v); } } return r;
  }
}
