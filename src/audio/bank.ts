// 素材仓：清单、懒加载、解码。用 OfflineAudioContext 解码，点击解锁之前就能准备好，也不会触发自动播放警告。
import { TABLE } from './table';
export interface Info { v: { d: number; lv: number; li: number; sub: number; kb: number; lo?: 1 }[]; loop?: [number, number]; st?: number }
interface Slot { buf: AudioBuffer | null; rev: AudioBuffer | null; p: Promise<AudioBuffer | null> | null }
export class Bank {
  info: Record<string, Info> = {}; slots = new Map<string, Slot>(); loadedKB = 0; pcmMB = 0; count = 0; failed = 0;
  private dec: OfflineAudioContext | null = null; private decLo: OfflineAudioContext | null = null;
  constructor(private base: string) {}
  async open() {
    const r = await fetch(this.base + 'sounds.json'); if (!r.ok) throw new Error('sounds.json ' + r.status);
    this.info = await r.json(); for (const n in this.info) this.info[n].v.forEach((_, i) => this.slots.set(n + '_' + i, { buf: null, rev: null, p: null }));
  }
  names() { return Object.keys(this.info); }
  get(name: string, i: number) { return this.slots.get(name + '_' + i)?.buf ?? null; }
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
  /** 默认并发 4 个，按清单顺序。pre=true 只载预载类 */
  async loadAll(pre: boolean, par = 4) {
    const q: [string, number][] = []; for (const n in this.info) if (!pre || TABLE[n]?.pre) this.info[n].v.forEach((_, i) => q.push([n, i]));
    const run = async () => { for (let j = q.shift(); j; j = q.shift()) await this.load(j[0], j[1]); }; await Promise.all(Array.from({ length: par }, run));
  }
  /** 倒放缓冲，第一次用到才做 */
  reversed(name: string, i: number, make: (c: number, n: number, sr: number) => AudioBuffer) {
    const s = this.slots.get(name + '_' + i); if (!s?.buf) return null; if (s.rev) return s.rev;
    const b = s.buf, r = make(b.numberOfChannels, b.length, b.sampleRate);
    for (let c = 0; c < b.numberOfChannels; c++) { const d = r.getChannelData(c); d.set(b.getChannelData(c)); d.reverse(); }
    this.pcmMB += (b.length * b.numberOfChannels * 4) / 1048576; return (s.rev = r);
  }
}
