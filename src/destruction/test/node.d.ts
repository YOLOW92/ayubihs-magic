// 测试只在 node 里跑，用到的就这两个；不引整套 node 类型，免得影响别的模块
declare module 'node:fs' { export function readFileSync(p: string, enc: 'utf8'): string; export function readdirSync(p: string): string[] }
