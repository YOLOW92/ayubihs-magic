// 原样源码的那份包里没有榨干那条路（它要改过的游戏代码），占个位
import type { Engine } from '../core/flat';
const no = (name: string): Engine => ({ name, note: '在 t*.mjs 里', async make() { throw new Error('用 t*.mjs'); } }); export const tuneNpm = no('tune-npm'), tuneAll = no('tune-all');
