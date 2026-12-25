// 计算线程。加一件活：在这里登记一行
import '../../core/hypot'; // 和主线程同一个 Math.hypot，结果才逐位相同
import { serve, type Make } from './calc';
import { place } from './place';
import { cull } from './cull';
import { sprites } from './sprites';
import { cloth } from './cloth';
import { lights } from './lights';
serve({ place, cullMain: cull, cullRefl: cull, sprMain: sprites, sprRefl: sprites, cloth, lights } as unknown as Record<string, Make<never>>);
