// 每个声音怎么放：响度按离线测得的 LUFS 归一，这里写的是"站在 ref 米处听到多响"。
export interface Meta {
  /** 目标瞬时响度 LUFS（在 ref 米处） */ db: number;
  /** 参考距离，米：越大的声源越远才开始衰减 */ ref: number;
  /** 优先级 0..10，抢声部用 */ pr: number;
  /** 同名同时最多几个 */ max: number;
  /** 街谷混响、远场混响送出量 */ rv: number; far: number;
  /** 0 全定向，1 完全不定位（铺满） */ wide: number;
  /** bed 是铺底和小撞击，大块砸地时会被压低 */ bus?: 'fx' | 'amb' | 'low' | 'ui' | 'bed'; pre?: boolean;
}
const m = (db: number, ref: number, pr: number, max: number, rv: number, far: number, wide: number, x: Partial<Meta> = {}): Meta => ({ db, ref, pr, max, rv, far, wide, ...x });
export const TABLE: Record<string, Meta> = {
  explosion_near: m(-9, 22, 9, 4, .5, .35, .35, { pre: true }), explosion_mid: m(-12, 32, 8, 4, .5, .6, .35, { pre: true }), explosion_far: m(-17, 45, 8, 3, .2, .8, .5, { pre: true }),
  explosion_huge: m(-7, 40, 10, 2, .45, .7, .5, { pre: true }), sub_boom: m(-14, 30, 7, 3, 0, 0, 1, { bus: 'low', pre: true }),
  concrete_break: m(-20, 7, 5, 6, .35, .08, .1, { pre: true, bus: 'bed' }), concrete_small: m(-29, 5, 2, 5, .3, 0, 0, { pre: true, bus: 'bed' }), slab_impact: m(-16, 12, 7, 4, .4, .2, .2, { pre: true }),
  collapse_crack: m(-18, 26, 9, 2, .4, .3, .3, { pre: true }), collapse_slam: m(-6, 38, 10, 2, .45, .35, .5, { pre: true }), floor_slam: m(-12, 28, 8, 3, .4, .25, .4, { pre: true }), roar_loop: m(-22.5, 30, 8, 1, .25, .2, .6, { pre: true, bus: 'bed' }), rubble_loop: m(-28, 12, 7, 1, .35, .1, .4, { pre: true, bus: 'bed' }), quake: m(-14, 30, 9, 2, .15, .3, .7), ground_crack: m(-16, 12, 7, 5, .4, .2, .15),
  glass_small: m(-26, 6, 3, 5, .35, 0, 0, { pre: true, bus: 'bed' }), glass_pane: m(-20, 8, 5, 6, .4, .05, .1, { pre: true }), glass_facade: m(-15, 16, 8, 3, .5, .15, .35, { pre: true }), glass_loop: m(-27, 10, 5, 1, .4, 0, .4, { bus: 'bed' }),
  metal_groan: m(-25, 12, 6, 3, .5, .15, .2), metal_hit: m(-21, 8, 5, 5, .4, .05, .05, { bus: 'bed' }), car_crash: m(-16, 10, 7, 4, .4, .1, .1), wood_break: m(-19, 7, 4, 4, .35, 0, .05, { bus: 'bed' }),
  fire_loop: m(-21, 6, 5, 5, .15, 0, .15), fire_ignite: m(-17, 9, 6, 3, .25, 0, .15),
  thunder_near: m(-9, 45, 10, 2, .35, .5, .5), thunder_far: m(-17, 90, 8, 2, .1, .6, .7),
  wind_loop: m(-21, 16, 7, 2, .1, 0, .6), tornado_loop: m(-16, 16, 9, 2, .15, .1, .4), whoosh: m(-18, 7, 5, 4, .3, 0, .1),
  frost_spread: m(-23, 9, 6, 3, .4, 0, .25), ice_shatter: m(-18, 8, 5, 5, .45, .05, .1),
  gravity_loop: m(-18, 18, 8, 2, .1, .1, .6), gravity_charge: m(-16, 16, 8, 1, .2, 0, .5), gravity_release: m(-11, 16, 8, 2, .4, .3, .4),
  meteor_loop: m(-16, 40, 9, 1, .2, .3, .4), meteor_in: m(-12, 60, 10, 1, .2, .4, .5),
  spark: m(-25, 6, 3, 4, .3, 0, 0), spark_loop: m(-28, 6, 4, 3, .25, 0, 0), power_down: m(-15, 25, 8, 2, .4, .2, .5),
  car_alarm: m(-28, 8, 4, 2, .55, .1, 0), crossing: m(-38, 8, 1, 1, 0, 0, .1, { bus: 'amb' }),
  step_wet: m(-33, 2, 4, 3, .22, 0, .3), step_concrete: m(-34, 2, 4, 3, .25, 0, .3), step_gravel: m(-31, 2, 4, 3, .2, 0, .3), cloth: m(-43, 2, 1, 2, .05, 0, .5),
  amb_city: m(-36, 1, 10, 1, 0, 0, 1, { bus: 'amb' }), amb_drip: m(-43, 1, 10, 1, 0, 0, 1, { bus: 'amb' }),
  rewind_start: m(-15, 1, 10, 1, .1, 0, 1, { bus: 'ui' }), rewind_loop: m(-21, 1, 10, 1, .1, 0, 1, { bus: 'ui' }), rewind_end: m(-15, 1, 10, 1, .2, .1, 1, { bus: 'ui' }),
};
/** 别人可能猜的名字 */
export const ALIAS: Record<string, string> = {
  footstep: 'step_wet', step: 'step_wet', footstep_wet: 'step_wet', footstep_asphalt: 'step_wet', footstep_concrete: 'step_concrete', footstep_gravel: 'step_gravel', cloak: 'cloth', coat: 'cloth',
  explosion: 'explosion_near', glass: 'glass_pane', thunder: 'thunder_near', wind: 'wind_loop', tornado: 'tornado_loop', fire: 'fire_loop', gravity: 'gravity_loop', meteor: 'meteor_loop', frost: 'frost_spread', alarm: 'car_alarm', rubble: 'rubble_loop', collapse: 'collapse_slam', collapse_small: 'floor_slam', roar: 'roar_loop',
};
