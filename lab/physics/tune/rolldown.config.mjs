// 和 ../rolldown.config.mjs 一样，只多两处：引擎登记表换成 tune/engines.ts，我们编的 Rapier 用 #rjs 引进来
import { resolve } from 'node:path';
const T = process.env.TUNE;
export default { input: process.env.IN, platform: process.env.P, tsconfig: false, /* 不然 lab/physics/tsconfig.json 的 paths 会盖过下面的 #src */ external: [/^node:/], resolve: { alias: { '#src': T + '/src/src', '#rjs': T + '/rjs', '#tune': resolve('lab/physics/tune') } },
  plugins: [{ name: 'engines', resolveId(id, from) { if (id === '../engines/index' && from && !from.includes('/tune/')) return resolve('lab/physics/tune/engines.ts'); } }],
  transform: { define: { __SRC_TAG__: JSON.stringify(process.env.TAG), 'import.meta.env.BASE_URL': '"/"' } }, output: { codeSplitting: false } };
