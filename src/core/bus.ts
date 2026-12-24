import type { Bus } from './contracts';
export function createBus(): Bus {
  const m = new Map<string, Set<(e: never) => void>>();
  return {
    on(k, f) { let s = m.get(k); if (!s) m.set(k, s = new Set()); s.add(f as never); return () => s.delete(f as never); },
    emit(k, e) { const s = m.get(k); if (s) for (const f of s) (f as (e: unknown) => void)(e); },
  };
}
export function mulberry(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
