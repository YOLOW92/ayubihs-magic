import { resolve } from 'node:path';
export default { input: process.env.IN, platform: process.env.P, resolve: { alias: { '#src': resolve('.run/physlab/src/src') } }, transform: { define: { __SRC_TAG__: JSON.stringify(process.env.TAG), 'import.meta.env.BASE_URL': '"/"' } }, output: { codeSplitting: false } };
