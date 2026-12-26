// 下载失败自己再试。整个游戏只下一次素材，丢一个文件就是缺一栋楼；而 Windows 上连接一挤就直接被拒（Linux 会悄悄重连），网页版还会碰上断网、限流。
// 引入一次就把这条线程的 fetch 换掉，页面和各个线程的入口都要在最前面引。只管 GET；404 这类重试也没用的照原样交回去。
const raw = globalThis.fetch.bind(globalThis), WAIT = [120, 350, 900, 2200, 5000];
const again = (s: number) => s === 408 || s === 425 || s === 429 || s >= 500;
globalThis.fetch = async (input, init) => {
  if (init?.method && init.method !== 'GET' || typeof input === 'object' && 'method' in input && input.method !== 'GET') return raw(input, init);
  for (let i = 0; ; i++) {
    try { const r = await raw(typeof input === 'object' && 'clone' in input ? input.clone() : input, init); if (!again(r.status) || i >= WAIT.length) return r; await r.body?.cancel(); }
    catch (e) { if (i >= WAIT.length || init?.signal?.aborted) throw e; }
    await new Promise<void>(k => setTimeout(k, WAIT[i] * (.7 + Math.random() * .6))); // 错开，别又一起挤
  }
};
export {};
