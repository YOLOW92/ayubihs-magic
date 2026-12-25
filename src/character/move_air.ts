// 腾空：起飞拉长身体，悬停时四肢各自滞后地飘，前飞前倾、一腿后伸，侧飞侧倾，急停往后仰。没有动捕可用，提膝的腿来自 CMU 49_18，其余是弹簧。
import { BI, type Body, type Sense } from './act';
import { tilt, turnBone } from './move_clip';
import { clamp, damp, noise1, qnlerp, smooth, type F32 } from './qmath';
import { newPose, type Pose, type Rig } from './rig';
/** 二阶弹簧：x 追 g，f 赫兹，z 阻尼 */
const spr = (s: F32, i: number, g: number, f: number, z: number, h: number) => { const w = 6.2832 * f; s[i + 1] += ((g - s[i]) * w * w - 2 * z * w * s[i + 1]) * h; s[i] += s[i + 1] * h; return s[i]; };
export function createHover(rig: Rig) {
  const s = new Float32Array(32), H = newPose(), M = newPose(); let knee = 1, side = 0, next = 0, seed = 1, t = 0, lx = 0, lz = 0, af = 0, al = 0, rise = 0;
  return {
    lead: () => side,
    reset(x: number, z: number) { s.fill(0); t = 0; lx = x; lz = z; af = al = 0; rise = 1; knee = 0; seed = (seed * 7 + 3) % 97; side = seed & 1; next = 1.6; },
    pose(dt: number, q: Sense, b: Body, p: Pose, up: Pose, idle: Pose) {
      const v = b.vel, sh = Math.sin(b.heading), ch = Math.cos(b.heading), vf = v.x * sh + v.z * ch, vl = v.x * ch - v.z * sh; t += dt; if (dt > 0) { const x = (v.x - lx) / dt, z = (v.z - lz) / dt, k = 1 - Math.exp(-16 * dt); af += (x * sh + z * ch - af) * k; al += (x * ch - z * sh - al) * k; } lx = v.x; lz = v.z;
      // 每 2 到 4 秒换一条腿提着
      if (t > next) { seed = (seed * 31 + 17) % 997; next = t + 2 + (seed % 100) / 50; side ^= 1; } knee = damp(knee, side ? -1 : 1, 3.2, dt); rise = damp(rise, clamp((v.y - 3) / 5, 0, 1), 5, dt);
      const c = rig.clips.m_hov, kl = clamp(knee, 0, 1), kr = clamp(-knee, 0, 1); rig.sample(c, 40 + Math.sin(t * .9) * 9, H); // 49_18：右膝抬到胯高，左腿撑着
      p.set(idle); // 上身用站姿，手由手势层给
      const lift = (.78 + .15 * smooth(0, 4, Math.abs(vf))) * (1 - rise * .75), T = [BI.thighL, BI.calfL, BI.footL, BI.toeL, BI.thighR, BI.calfR, BI.footR, BI.toeR]; for (let i = 0; i < 4; i++) { const l = 3 + T[i] * 4, r = 3 + T[i + 4] * 4, g = 3 + T[i + 4] * 4; M[l] = H[g]; M[l + 1] = -H[g + 1]; M[l + 2] = -H[g + 2]; M[l + 3] = H[g + 3]; qnlerp(p, r, p, r, H, r, lift * kr); qnlerp(p, l, p, l, M, l, lift * kl); }
      for (const i of T) qnlerp(p, 3 + i * 4, p, 3 + i * 4, up, 3 + i * 4, rise * .8);
      const n = dt > .017 ? 2 : 1, h = dt / n; for (let k = 0; k < n; k++) { // 身体先动，腿和头晚到
        spr(s, 0, clamp(vf * .066 + af * .026, -.5, .62), 1.15, .62, h); spr(s, 2, clamp(vl * .06 + al * .026, -.46, .46), 1.1, .62, h); spr(s, 4, s[0], .95, .34, h); spr(s, 6, s[0], .72, .3, h); spr(s, 8, s[2], .85, .34, h); spr(s, 10, s[2], .7, .3, h); spr(s, 12, s[0], 1.7, .6, h); spr(s, 14, clamp(v.y * .022, -.2, .22), 1.3, .5, h); }
      const F = s[0], L = s[2], a = noise1(t * .8, 11), d = noise1(t * .63, 12);
      // 腿像挂着的摆：身体前倾时留在后面，急停时甩到前面
      const tr = smooth(.12, .5, F); turnBone(p, BI.thighL, 1, 0, 0, -.10 - (s[4] - F) * 1.1 + tr * (.42 * kr - .10 * kl) + a * .06 + s[14] * .5); turnBone(p, BI.thighR, 1, 0, 0, -.02 - (s[6] - F) * 1.1 + tr * (.42 * kl - .10 * kr) + d * .06 + s[14] * .5);
      turnBone(p, BI.calfL, 1, 0, 0, .30 + tr * .25 * kr + a * .08); turnBone(p, BI.calfR, 1, 0, 0, .24 + tr * .25 * kl + d * .08); turnBone(p, BI.footL, 1, 0, 0, .42 + a * .08); turnBone(p, BI.footR, 1, 0, 0, .46 + d * .08);
      turnBone(p, BI.thighL, 0, 0, 1, .07 + (s[8] - L) * .9); turnBone(p, BI.thighR, 0, 0, 1, -.07 + (s[10] - L) * .9);
      // 躯干拱一点，头始终抬着看前面
      turnBone(p, BI.spine1, 1, 0, 0, -.08 - F * .22 + s[14] * .5); turnBone(p, BI.chest, 1, 0, 0, -.04 - F * .16 + noise1(t * .5, 13) * .03); turnBone(p, BI.neck, 1, 0, 0, -s[12] * .28); turnBone(p, BI.head, 1, 0, 0, -s[12] * .3); turnBone(p, BI.spine2, 0, 0, 1, L * .25 + d * .03); turnBone(p, BI.neck, 0, 0, 1, L * .4);
      tilt(p, F + noise1(t * .45, 14) * .06, L + noise1(t * .38, 15) * .06, 0); const w = smooth(.2, .9, t); p[0] += Math.sin(t * 1.32) * .02 * w; p[1] += Math.sin(t * 2.2) * .035 * w - .02; p[2] += Math.sin(t * .93 + 1) * .015 * w; void q;
    },
  };
}
