import type { Ctx, Audio3 } from '../core/contracts';
export function create(_: Ctx): Audio3 { return { name: 'audio', play: () => ({ stop() {} }), unlock() {} }; }
