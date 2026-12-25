import type { Input } from './contracts';
export function createInput(el: HTMLElement): Input & { endFrame(): void } {
  const held = new Set<string>(), down = new Set<string>(), up = new Set<string>();
  const mouse = { dx: 0, dy: 0, wheel: 0, left: false, right: false, leftPressed: false, leftReleased: false, cancelled: false };
  const key = (c: string, d: boolean) => { if (d) { if (!held.has(c)) down.add(c); held.add(c); } else { if (held.has(c)) up.add(c); held.delete(c); } };
  const btn = (b: number, d: boolean) => { if (b === 0) { if (d && !mouse.left) mouse.leftPressed = true; if (!d && mouse.left) mouse.leftReleased = true; mouse.left = d; } if (b === 2) mouse.right = d; };
  const locked = () => document.pointerLockElement === el;
  addEventListener('keydown', e => { if (e.repeat) return; key(e.code, true); if (['Space', 'Tab', 'AltLeft'].includes(e.code)) e.preventDefault(); });
  addEventListener('keyup', e => key(e.code, false));
  // 失焦、暂停是打断，不是松手：蓄着的法术收掉，不能自己打出去
  const cancel = () => { for (const c of [...held]) key(c, false); if (mouse.left) mouse.cancelled = true; mouse.left = mouse.right = mouse.leftPressed = mouse.leftReleased = false; };
  addEventListener('blur', cancel);
  addEventListener('mousemove', e => { if (locked()) { mouse.dx += e.movementX; mouse.dy += e.movementY; } });
  addEventListener('mousedown', e => { if (locked()) btn(e.button, true); });
  addEventListener('mouseup', e => btn(e.button, false));
  // 只在锁着鼠标时算数，不然在面板里滚一下就换掉手上的法术。一格滚轮换一个；触控板连着来的小增量攒够一格才算
  let roll = 0, rollAt = -1e9;
  addEventListener('wheel', e => { if (!locked() || !e.deltaY) return; const t = performance.now(), d = e.deltaY * (e.deltaMode ? 33 : 1), fresh = t - rollAt > 220 || roll * d < 0; rollAt = t; if (fresh) { roll = Math.sign(d) * 1e-6; mouse.wheel += Math.sign(d); return; } roll += d; if (Math.abs(roll) >= 50) { mouse.wheel += Math.sign(d); roll = Math.sign(d) * 1e-6; } }, { passive: true });
  addEventListener('contextmenu', e => e.preventDefault());
  return {
    down: c => held.has(c), pressed: c => down.has(c), released: c => up.has(c), mouse,
    get locked() { return locked(); },
    inject(e) { if (e.key) key(e.key, e.down); if (e.mouse) btn(e.mouse === 'left' ? 0 : 2, e.down); mouse.dx += e.dx ?? 0; mouse.dy += e.dy ?? 0; },
    endFrame() { down.clear(); up.clear(); mouse.dx = mouse.dy = mouse.wheel = 0; mouse.leftPressed = mouse.leftReleased = mouse.cancelled = false; },
    cancel,
  };
}
