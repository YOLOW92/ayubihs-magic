// 爆炎：掌心推出一团压缩的火，命中处爆开。破坏由近到远分三圈，玻璃靠冲击波后到。
import type { Make } from './core';
import { v3 } from './core';
export const blast: Make = (ctx, core) => ({
  id: 'blast', name: '爆炎', cooldown: 0.55,
  press() {
    ctx.player.pose('cast');
    core.play({ id: 'blast', dur: 1.2, cues: [[0.1, () => {
      const { point, normal } = core.aim(), k = core.tune('爆炸力度'), p = v3(point.addScaledVector(normal, 0.6));
      ctx.bus.emit('spell', { id: 'blast', phase: 'release', pos: v3(core.hand()) });
      ctx.bus.emit('explosion', { pos: p, radius: 5.5 * Math.cbrt(k), strength: k });
      ctx.bus.emit('shake', { pos: p, amount: Math.cbrt(k), duration: 0.6 });
      ctx.destruction.damage({ shape: 'sphere', pos: p, radius: 5 * Math.cbrt(k), amount: 3.2 * k, kind: 'blast', impulse: 13 * k, upBias: 0.25 });
      ctx.destruction.damage({ shape: 'sphere', pos: p, radius: 17 * Math.cbrt(k), amount: 0.28, kind: 'blast', impulse: 2.5 * k, upBias: 0.1 });
    }]] });
  },
});
