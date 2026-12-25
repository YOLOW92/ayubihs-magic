import { resolve } from 'node:path';
const J = resolve('.run/judge'), T = resolve('.run/tune');
export default { input: process.env.IN, platform: process.env.P, tsconfig: false, external: [/^node:/],
  resolve: { alias: { '#src': J + '/' + (process.env.SRCV ?? 'src') + '/src', '#rjs': T + '/rjs', '#tune': resolve('lab/physics/tune') } },
  plugins: [{ name: 'idx', resolveId(id, from) { if (id === '../tune/engines' && process.env.SRCV !== 'tsrc') return resolve('lab/physics/judge/notune.ts'); if (id === '../engines/index' && from && !from.includes('/tune/')) return resolve('lab/physics/judge/index.ts'); } }],
  transform: { define: { __SRC_TAG__: JSON.stringify(process.env.TAG), 'import.meta.env.BASE_URL': '"/"' } }, output: { codeSplitting: false } };
