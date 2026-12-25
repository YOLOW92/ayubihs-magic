// check.ts 的第一条 import：角色材质那边一加载就读 location，node 里没有，先垫一个空的
(globalThis as never as Record<string, unknown>).location ??= { search: '', href: 'http://x/' };
export {};
