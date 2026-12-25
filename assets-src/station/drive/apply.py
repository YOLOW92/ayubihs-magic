"""把 drive 接口装进破坏模块：python3 apply.py <工程根目录>。每处都按原文里的一小段定位，找不到或不唯一就停，不会改错地方。
给破坏方向用；车站组自己只在临时副本里跑它。改动：新文件 drive.ts，其余六个文件共十几处，每处一两行。"""
import os, shutil, sys
R = sys.argv[1]; H = os.path.dirname(os.path.abspath(__file__)); D = R + '/src/destruction/'
def ed(f, *L):
    s = open(f).read()
    for a, b in L:
        assert s.count(a) == 1, (f, s.count(a), a); s = s.replace(a, b)
    open(f, 'w').write(s)
ed(R + '/src/core/contracts.ts', ("  readonly rewindDepth: number;\n", """  readonly rewindDepth: number;
  /** 让一个没有地基的整件按时刻表沿直线滑行（电车）。rows 每行 [起始时刻, 起始路程, 速度, 加速度]，位置 = 摆放位置 + dir * 路程；period 为 0 时用绝对时间。
   *  没人碰时不占物理；被打、被撞、被力场拉到，或传 null，当步变成普通动体，带着此刻的速度。hide：路程超出就不画、不碰撞。倒流到脱轨之前自动变回按表走 */
  drive?(id: number, o: { dir: V3; rows: Float64Array; period: number; hide: [number, number] } | null): void;
  /** 这一件现在是不是还在按表走 */
  driven?(id: number): boolean;
"""))
ed(D + 'defs.ts', ("import type { DamageQuery, ForceField, MatKind, V3 } from '../core/contracts';", "import type { DamageQuery, ForceField, MatKind, V3 } from '../core/contracts';\nimport type { Drive } from './drive';"),
   ("  | { c: 'kill'; ext: number }", "  | { c: 'kill'; ext: number }\n  | { c: 'drive'; id: number; o: Drive | null }"), ("  stats: Record<string, number>;\n}", "  stats: Record<string, number>; /** 按时刻表走着的整件：成对 [件号, 体号] */ drv?: number[];\n}"))
ed(D + 'sim/state.ts', ("FINE: 12 }", "FINE: 12, DRIVE: 13 }"), ("import type { Fall } from './fall';", "import type { Fall } from './fall';\nimport { leave, riding, type Run } from '../drive';"), ("  shot = new Map<", "  /** 按时刻表走的整件 */ drives = new Map<number, Run>();\n  shot = new Map<"),
   ("    if (this.bst[b] === s) return; ", "    if (this.bst[b] === s) return; if (s === ACTIVE && this.drives.size && !this.undoing) leave(this, b); "), ("      case J.BST: this.setBst(i, old, true); break;", "      case J.BST: this.setBst(i, old, true); break; case J.DRIVE: this.drives.get(i)!.on = true; break;"),
   ("(fixed ? R.RigidBodyDesc.fixed() :", "(fixed ? this.drives.size && riding(this, b) ? R.RigidBodyDesc.kinematicPositionBased() : R.RigidBodyDesc.fixed() :"), ("const want = fixed ? R.RigidBodyType.Fixed :", "const want = fixed ? this.drives.size && riding(this, b) ? R.RigidBodyType.KinematicPositionBased : R.RigidBodyType.Fixed :"))
ed(D + 'sim/sim.ts', ("import { obbExt, qrot } from './math';", "import { obbExt, qrot } from './math';\nimport { rewindDrives, rides, setDrive, stepDrives } from '../drive';"), ("else if (!this.rewinding) this.cmds.push(c);", "else if (!this.rewinding || c.c === 'drive') this.cmds.push(c);"),
   ("for (const b of s.act) if (s.velDirty[b]) s.pushVel(b);\n", "for (const b of s.act) if (s.velDirty[b]) s.pushVel(b); if (s.drives.size) stepDrives(s, h);\n"), ("    else if (c.c === 'kill') {", "    else if (c.c === 'drive') setDrive(s, c.id, c.o);\n    else if (c.c === 'kill') {"),
   ("this.poseAt(b, k.last[b], n, t); s.sendFlag[b] = 1; }\n", "this.poseAt(b, k.last[b], n, t); s.sendFlag[b] = 1; } if (s.drives.size) rewindDrives(s, t);\n"), ("reset, trem, stats: {", "reset, trem, drv: rides(s), stats: {"))
ed(D + 'view.ts', ("import { rooms, wrap } from './skin';", "import { rooms, wrap } from './skin';\nimport { drivePos, type Drive } from './drive';\nconst NODRV: number[] = [];"),
   ("  /** 收下一个快照 */\n", """  /** 按时刻表走的整件：时刻表、现在还在表上的体、上次画在哪段路程 */ rides = new Map<number, Drive>(); riding = new Map<number, number>(); private rideAt = new Map<number, number>();
  /** 不等快照，直接按公式摆到显示的那一刻 */
  private glide(t: number) { for (const [id, b] of this.riding) { const d = this.rides.get(id); if (!d) continue; const h = this.insts[id].pose, j = b * 8, s = drivePos(d, h, t, this.now, j); if (this.rideAt.get(id) === s) continue; this.rideAt.set(id, s); for (let k = 3; k < 7; k++) this.now[j + k] = h[k]; this.now[j + 7] = 1; for (let k = 0; k < 8; k++) this.a[j + k] = this.b[j + k] = this.now[j + k]; this.drawBody(b); this.hop(b); } }
  /** 收下一个快照 */
"""), ("    this.shake.clear(); for (let i = 0; i < s.trem.length;", "    const drv = s.drv ?? NODRV; if (this.riding.size || drv.length) { for (const id of this.riding.keys()) { let on = false; for (let i = 0; i < drv.length; i += 2) if (drv[i] === id) on = true; if (!on) { this.riding.delete(id); this.rideAt.delete(id); } } for (let i = 0; i < drv.length; i += 2) if (!this.riding.has(drv[i])) this.riding.set(drv[i], drv[i + 1]); }\n    this.shake.clear(); for (let i = 0; i < s.trem.length;"),
   ("    } this.refresh(); if (this.shake.size || this.shaken.size)", "    } if (this.riding.size) this.glide(this.tA + (this.tB - this.tA) * alpha); this.refresh(); if (this.shake.size || this.shaken.size)"))
ed(D + 'index.ts', ("    bodyPos(id, out) {", "    drive(id, o) { if (o) view.rides.set(id, o); cmds.push({ c: 'drive', id, o }); }, driven: id => view.riding.has(id),\n    bodyPos(id, out) {"))
shutil.copy(H + '/drive.ts', D + 'drive.ts'); print('装好了')
