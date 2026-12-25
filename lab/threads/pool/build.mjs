// node lab/threads/pool/build.mjs <输出目录>：测试（node 用）和跑分网页各一份
import { rolldown } from 'rolldown'; import { copyFileSync, mkdirSync } from 'node:fs'; import { dirname, join } from 'node:path'; import { fileURLToPath } from 'node:url';
const d = dirname(fileURLToPath(import.meta.url)), out = process.argv[2]; mkdirSync(out, { recursive: true });
for (const n of ['test', 'pool.worker', 'msg.worker', 'bench']) { const b = await rolldown({ input: join(d, n + '.ts'), platform: 'node', external: [/^node:/] }); await b.write({ file: join(out, n + '.mjs'), format: 'esm', codeSplitting: false }); }
copyFileSync(join(d, 'bench.html'), join(out, 'index.html')); copyFileSync(join(d, 'bench.py'), join(out, 'bench.py'));
