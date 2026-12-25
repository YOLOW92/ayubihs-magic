// 测试只在 node 里跑，用到的就这几个；不引整套 node 类型，免得影响别的模块
declare module 'node:worker_threads' { export class Worker { constructor(code: string, o: { eval: boolean; workerData: unknown }); once(k: string, f: (e?: unknown) => void): void; unref(): void; terminate(): Promise<number> } }
declare module 'node:fs' { export function readFileSync(p: string, enc: 'utf8'): string; export function readdirSync(p: string): string[]; export function writeFileSync(p: string, d: Uint8Array): void }
declare const Buffer: { from(s: string | Uint8Array): Uint8Array; concat(l: Uint8Array[]): Uint8Array };
