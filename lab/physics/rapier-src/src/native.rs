//! 原生程序：读 .scene（没有外力的那几个）走若干步，只用来看“同一份代码不进 wasm 是什么样”和用 perf 找热点。
//! native 场景 线程数 秒数 遍数
use rp::World;
fn main() {
    let a: Vec<String> = std::env::args().collect(); let b = std::fs::read(&a[1]).unwrap(); let n: usize = a[2].parse().unwrap(); let secs: f32 = a[3].parse().unwrap(); let reps: usize = a[4].parse().unwrap();
    let hn = u32::from_le_bytes(b[4..8].try_into().unwrap()) as usize; let head = std::str::from_utf8(&b[8..8 + hn]).unwrap(); let mut o = 8 + hn; let mut arr = std::collections::HashMap::new();
    for q in head.split("{\"name\":\"").skip(1) { let name = q.split('"').next().unwrap(); let Some(m) = q.split("\"n\":").nth(1) else { continue }; let m: usize = m.split(|c: char| !c.is_ascii_digit()).next().unwrap().parse().unwrap(); if !q.contains("\"type\"") { continue } arr.insert(name.to_string(), b[o..o + m * 4].to_vec()); o += (m * 4 + 7) & !7; }
    let f = |k: &str| arr[k].chunks_exact(4).map(|c| f32::from_le_bytes(c.try_into().unwrap())).collect::<Vec<f32>>(); let i = |k: &str| arr[k].chunks_exact(4).map(|c| i32::from_le_bytes(c.try_into().unwrap())).collect::<Vec<i32>>();
    let (t, bd, si, sh, pts, bx) = (i("bodyType"), f("body"), i("shapeInt"), f("shape"), f("points"), f("boxes"));
    #[cfg(feature = "mt")] rayon::ThreadPoolBuilder::new().num_threads(n).use_current_thread().build_global().unwrap();
    for (k, v) in a.iter().skip(5).enumerate() { unsafe { rp::knob(k as u32, v.parse().unwrap()) } }
    for r in 0..reps {
        let mut w = World::new(22.0, 0, false, true); let mut dynl = vec![];
        for (k, p) in bd.chunks_exact(16).enumerate() { let d = t[k * 2] == 1; let id = w.body(d, t[k * 2 + 1] == 1, p); if d { dynl.push(id as i32) } }
        for (q, d) in si.chunks_exact(5).zip(sh.chunks_exact(16)) { let mut p = [0f32; 17]; p[..16].copy_from_slice(&d[..16]); p[16] = f32::INFINITY; let (off, c) = (q[3] as usize, q[4] as usize); let s: &[f32] = match q[1] { 1 => &pts[off * 3..(off + c) * 3], 3 => &bx[off * 10..(off + c) * 10], _ => &[] }; w.shape(q[0], q[1] as u32, q[2] as u32, &p, s); }
        let steps = (secs * 60.0) as usize; let mut ms = vec![]; let mut sum = [0f64; 56]; let mut out = vec![0f32; dynl.len() * 13];
        for _ in 0..steps { let t = std::time::Instant::now(); w.step(1.0 / 60.0); w.read(&dynl, &mut out); ms.push(t.elapsed().as_secs_f64() * 1e3); for k in 0..56 { sum[k] += w.time[k] / steps as f64 } }
        let mean = ms.iter().sum::<f64>() / steps as f64; ms.sort_by(f64::total_cmp); let h = out.iter().fold(2166136261u32, |h, v| (h ^ v.to_bits()).wrapping_mul(16777619));
        println!("第{r}遍 线程{n} 平均 {mean:.2} p95 {:.2} 最慢 {:.2} 指纹 {h:x} | {}", ms[steps * 95 / 100], ms[steps - 1], ["step", "user", "detect", "broad", "broad2", "narrow", "island", "collect", "solver", "assemble", "resolve", "update", "ccd"].iter().zip(sum).map(|(k, v)| format!("{k} {v:.2}")).collect::<Vec<_>>().join("  "));
        println!("    分段 {}", (0..35).map(|k| format!("{k}:{:.2}", sum[15 + k])).collect::<Vec<_>>().join(" "));
    }
}
