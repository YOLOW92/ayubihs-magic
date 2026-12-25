// 三种画法同一份打包，网址切换：?draw=main 现在这样；gl 只把 GL 命令放到线程里执行；world 整个游戏搬进线程
import { openGLThread } from './glthread';
import { nop } from './nop';
const q = new URLSearchParams(location.search), m = q.get('draw') ?? 'main';
if (m === 'world') (await import('./world.page')).start(+(q.get('sync') ?? 3));
else {
  const gl = m === 'gl' ? await openGLThread({ alpha: true, depth: false, stencil: false, antialias: false, premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'high-performance' }, +(q.get('every') ?? 256)) : null;
  if (gl) (globalThis as { __gl?: unknown }).__gl = gl; else if (q.has('nop')) nop(); await import('../src/main'); // 开不成就是现在的老路
}
