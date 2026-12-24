import { readFileSync } from 'node:fs';
import { groundBoxes } from '../sim/ground';
const b = readFileSync('height.bin'), y = new Int16Array(b.buffer, b.byteOffset, b.length / 2), t = performance.now(), g = groundBoxes({ x0: -120, z0: -120, step: 0.25, nx: 960, nz: 960, y, scale: 0.001 }); console.log(g.length, performance.now() - t, 'max', Math.max(...g.map(q => q[4])));
