// check_gal.ts 的第一条 import：随机数固定下来，GAL=1 时像网址写了 gal=1
{ let s = 1234567; Math.random = () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 1) / 0x80000000; }; }
(globalThis as never as Record<string, unknown>).location = { search: process.env.GAL === '1' ? '?gal=1' : '?gal=0', href: 'http://x/' };
export {};
