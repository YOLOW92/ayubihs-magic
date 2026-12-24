import type { Ctx, Fx } from '../core/contracts';
export function create(_: Ctx): Fx { return { name: 'fx', spawn: () => ({ set() {}, stop() {}, alive: false }) }; }
