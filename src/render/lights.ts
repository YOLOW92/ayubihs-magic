import type { Ctx, Lights } from '../core/contracts';
export function create(_: Ctx): Lights { return { name: 'lights', flash: o => ({ pos: o.pos, intensity: o.intensity, stop() {} }), skyFlash() {} }; }
