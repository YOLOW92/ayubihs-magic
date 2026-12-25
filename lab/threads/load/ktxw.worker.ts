import { read } from 'three/examples/jsm/libs/ktx-parse.module.js';
import { ZSTDDecoder } from 'three/examples/jsm/libs/zstddec.module.js';
onmessage = async e => {
  try {
    const [b, z] = await Promise.all([fetch(e.data as string).then(r => { if (!r.ok) throw new Error(String(r.status)); return r.arrayBuffer(); }), (async () => { const z = new ZSTDDecoder(); await z.init(); return z; })()]);
    const c = read(new Uint8Array(b)) as unknown as { vkFormat: number; pixelWidth: number; pixelHeight: number; layerCount: number; supercompressionScheme: number; levels: { levelData: Uint8Array; uncompressedByteLength: number }[] }; if (c.vkFormat !== 145 && c.vkFormat !== 146) throw new Error('不是 BC7：' + c.vkFormat);
    const mips = c.levels.map((l, i) => { const d = c.supercompressionScheme === 2 ? z.decode(l.levelData, l.uncompressedByteLength) : l.levelData; return { data: d.byteLength === d.buffer.byteLength ? d : d.slice(), width: Math.max(1, c.pixelWidth >> i), height: Math.max(1, c.pixelHeight >> i) }; });
    postMessage({ w: c.pixelWidth, h: c.pixelHeight, layers: c.layerCount, mips }, { transfer: mips.map(m => m.data.buffer as ArrayBuffer) });
  } catch (x) { postMessage({ err: String(x) }); }
};
