// 可以单独关掉的几大件。缺省都开；网址写 名字=0 关掉。画质存成"低"时缺省全关，网址写 名字=1 仍能打开。
// 所有人读网址参数都从这里拿（ctx.params 就是这一份），不要再自己 new URLSearchParams(location.search)，不然看不到缺省值。
import { saved } from '../ui/settings';

/** 人偶、车站、新特效、楼层断面、配乐 */
export const PARTS = ['dummies', 'station', 'fx2', 'ruin', 'music'] as const;
export const params = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
const low = params.has('q') ? params.get('q') === 'low' : !params.has('test') && saved.q === 'low';
if (typeof location !== 'undefined') for (const k of PARTS) if (!params.has(k)) params.set(k, low && k !== 'music' ? '0' : '1');
export const on = (k: typeof PARTS[number]) => params.get(k) === '1';
/** 三栋大楼用哪一版：缺省是整栋能塌的，网址写 towers=0 用原来那三栋（资产名多个 0）。不放进 PARTS：画质低也照样是新楼 */
if (typeof location !== 'undefined' && !params.has('towers')) params.set('towers', '1');
export const oldTowers = params.get('towers') === '0';
/** 主角缺省是粉色短发、衬衫、百褶裙那位；网址写 gal=0 换回穿雨衣的人，她的模型读不出来时也退回雨衣 */
export const gal = params.get('gal') !== '0';
