// 把一个 ts 自检脚本打成单个文件给 node 跑：node tools/bundle.mjs 入口.ts 出口.mjs（命令行版遇到动态引入会要求拆成好几个文件）
import { rolldown } from 'rolldown';
const [, , input, file] = process.argv, b = await rolldown({ input, platform: 'node', logLevel: 'silent' }); await b.write({ file, codeSplitting: false });
