// 加载画面、开机检查和出错提示。进度条和图片的变清都交给浏览器的合成线程（transition），主线程卡住时也照样往前走。
import { gal } from '../core/flags';
export interface Boot {
  /** 能不能玩。false 时已经把原因写在屏幕上了 */
  check(): Promise<boolean>;
  /** 进入某一阶段。expect 是这一段的估计秒数，进度条按它匀速走到这一段的末尾前一点 */
  stage(name: string): void;
  ready(): void;
  /** 等玩家点"点击开始" */
  click(go: () => void): Promise<void>;
  gone(): void;
  fail(title: string, text: string): void;
  readonly times: Record<string, number>;
}
/** 各阶段的字样和估计秒数（两核机器实测）。玩过一次后改用这台机器自己的时间 */
const STAGES: [string, string, number][] = [
  ['player', gal ? '系好领带' : '穿上雨衣', 1], ['spells', gal ? '系好领带' : '穿上雨衣', 0.1], ['destruction', '唤醒物理', 4], ['city', '摆放街区', 14], ['render', '铺开湿路面', 0.1], ['fx', '铺开湿路面，点火起尘', 13], ['lights', '收集雨声', 0.1], ['audio', '收集雨声', 0.1], ['ui', '收集雨声', 0.1], ['first', '等天色暗下来', 3.3], ['rehearse', '悄悄排练一次坍塌', 8],
];
const KEY = 'shibuya.load.1';

export function createBoot(): Boot {
  const root = document.getElementById('boot')!, cover = root.querySelector<HTMLElement>('.cover')!, bar = root.querySelector<HTMLElement>('.bar b')!, say = root.querySelector<HTMLElement>('.say')!, card = root.querySelector<HTMLElement>('.card')!;
  let est: Record<string, number> = {}; try { est = JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { /* 没存过 */ }
  const w = STAGES.map(s => Math.max(0.05, est[s[0]] > 0 ? est[s[0]] : s[2])), total = w.reduce((a, b) => a + b, 0), times: Record<string, number> = {}; let at = -1, t0 = 0, slow = 0;
  const run = (to: number, sec: number) => { bar.style.transition = `transform ${sec.toFixed(2)}s cubic-bezier(.2,.5,.4,1)`; cover.style.transition = `filter ${sec.toFixed(2)}s linear, opacity 1.2s ease`; bar.style.transform = `scaleX(${to})`; cover.style.filter = `blur(${(26 * (1 - to)).toFixed(1)}px)`; };
  const end = () => { if (at >= 0) times[STAGES[at][0]] = +((performance.now() - t0) / 1000).toFixed(2); clearTimeout(slow); };
  const link = (text: string, f: () => void) => { const b = document.createElement('button'); b.textContent = text; b.onclick = f; card.append(b); return b; };
  const message = (title: string, text: string) => { root.classList.remove('gone', 'live'); root.style.display = ''; root.classList.add('msg'); say.textContent = text; card.querySelector('h1')!.textContent = title; };
  return {
    times,
    async check() {
      const c = document.createElement('canvas'), gl = c.getContext('webgl2', { powerPreference: 'high-performance' });
      if (!gl) { message('这台电脑的浏览器打不开三维画面', '需要 WebGL2。请用新版 Chrome 或 Edge，在设置的“系统”里打开“使用图形加速功能”，然后重启浏览器再来。'); return false; }
      const d = gl.getExtension('WEBGL_debug_renderer_info'), name = String(d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)), soft = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name); gl.getExtension('WEBGL_lose_context')?.loseContext();
      if (!soft || new URLSearchParams(location.search).has('test')) return true;
      message('浏览器没有用上显卡', '现在画面由处理器硬算，会慢到没法玩。请在 Chrome 地址栏打开 chrome://settings/system，开启“使用图形加速功能”后重启浏览器；如果已经开着，多半是显卡驱动没装好。');
      return await new Promise<boolean>(r => { const b = link('仍然进入（会非常慢）', () => { b.remove(); root.classList.remove('msg'); card.querySelector('h1')!.innerHTML = 'Ayubihs<i> </i>Magic'; r(true); }); });
    },
    stage(name) {
      performance.mark('载入 ' + name); end(); const i = STAGES.findIndex(s => s[0] === name); if (i < 0) return; at = i; t0 = performance.now(); const a = w.slice(0, i).reduce((p, q) => p + q, 0) / total, b = a + w[i] / total; run(a + (b - a) * 0.96, w[i]); say.textContent = STAGES[i][1];
      slow = window.setTimeout(() => { say.textContent = STAGES[i][1] + '（比平时慢，还在继续）'; }, Math.max(20, w[i] * 4) * 1000);
    },
    ready() { end(); at = -1; run(1, 0.3); try { localStorage.setItem(KEY, JSON.stringify(times)); } catch { /* 存不了就算了 */ } },
    click(go) {
      root.classList.add('live'); say.textContent = '点击开始';
      return new Promise(r => { const f = (e: Event) => { if (e instanceof KeyboardEvent && !['Enter', 'Space'].includes(e.code)) return; removeEventListener('pointerdown', f); removeEventListener('keydown', f); go(); r(); }; addEventListener('pointerdown', f); addEventListener('keydown', f); });
    },
    gone() { root.classList.add('gone'); setTimeout(() => { if (root.classList.contains('gone')) root.style.display = 'none'; }, 900); },
    fail(title, text) { clearTimeout(slow); message(title, text); if (!card.querySelector('button')) link('重新载入', () => location.reload()); },
  };
}
