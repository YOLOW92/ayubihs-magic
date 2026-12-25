// 游戏里正式用的那份接法（src/destruction/engine）。源码要用 SRC=work custom/bundle.sh 打
import { fresh } from '#src/destruction/test/host';
import type { Engine } from '../core/flat';
export const game: Engine = { name: 'game', note: '自写解算器，走游戏里正式的接法；WASM=放两份 wasm 的目录', make() { throw new Error('只能跑整局'); }, native: o => fresh(o.threads) };
