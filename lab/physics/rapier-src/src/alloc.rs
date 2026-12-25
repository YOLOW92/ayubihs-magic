//! 换掉默认分配器。std 在 wasm 上只有一个带全局锁的 dlmalloc，八条线程一起算接触时全堵在锁上。
//! 这里每条线程自己留一排按大小分格的空闲表，拿和还都不用锁；攒多了才成批交回公共表。超过 32 KB 或对齐超过 16 的走一个加锁的 dlmalloc。
//!
//! **一步之内绝不涨内存。** V8 里一条线程 memory.grow 以后，别的线程要等到下次处理中断才知道新的大小；这之前它们对新地址做 memory.copy
//! 会报越界（实测两条线程约每百次启动撞上一次）。所以底下的内存自己划：开局就要足 256 MB（没碰过的页不占真内存），
//! 余量不到 64 MB 时由调用线程在两步之间先涨好。
use core::alloc::{GlobalAlloc, Layout};
use core::sync::atomic::{AtomicBool, Ordering};
use core::arch::wasm32::{memory_grow, memory_size};
use dlmalloc::{Allocator, Dlmalloc};
const N: usize = 84; const BIG: usize = 32768; const CHUNK: usize = 1 << 18;
/// 1 KB 以内每 16 字节一格，往上每翻一倍分 4 格
#[inline(always)] fn class(n: usize) -> usize { if n <= 1024 { (n.max(1) - 1) >> 4 } else { let k = usize::BITS as usize - 1 - (n - 1).leading_zeros() as usize; 64 + (k - 10) * 4 + (((n - 1) >> (k - 2)) & 3) } }
#[inline(always)] fn size(c: usize) -> usize { if c < 64 { (c + 1) << 4 } else { let q = c - 64; (5 + (q & 3)) << (8 + q / 4) } }
const PAGE: usize = 65536; const ROOM: usize = 64 << 20;
unsafe extern "C" { static __heap_base: u8; }
static mut TOP: usize = 0; static mut END: usize = 0;
struct Region;
unsafe impl Allocator for Region {
    fn alloc(&self, n: usize) -> (*mut u8, usize, u32) { unsafe {
        if TOP == 0 { TOP = (&raw const __heap_base as usize).next_multiple_of(PAGE); END = memory_size(0) * PAGE; }
        let n = n.next_multiple_of(PAGE); if TOP + n > END && !grow(n) { return (core::ptr::null_mut(), 0, 0); }
        let p = TOP; TOP += n; (p as *mut u8, n, 0) } }
    fn remap(&self, _: *mut u8, _: usize, _: usize, _: bool) -> *mut u8 { core::ptr::null_mut() }
    fn free_part(&self, _: *mut u8, _: usize, _: usize) -> bool { false }
    fn free(&self, _: *mut u8, _: usize) -> bool { false }
    fn can_release_part(&self, _: u32) -> bool { false }
    fn allocates_zeros(&self) -> bool { true }
    fn page_size(&self) -> usize { PAGE }
}
unsafe fn grow(n: usize) -> bool { unsafe { let p = n.div_ceil(PAGE); if memory_grow(0, p) == usize::MAX { return false; } END = memory_size(0) * PAGE; true } }
struct Big { lock: AtomicBool, heap: Dlmalloc<Region> }
static mut BIGS: Big = Big { lock: AtomicBool::new(false), heap: Dlmalloc::new_with_allocator(Region) };
fn big<R>(f: impl FnOnce(&mut Dlmalloc<Region>) -> R) -> R { unsafe { let g = &mut *(&raw mut BIGS); while g.lock.swap(true, Ordering::Acquire) { core::hint::spin_loop() } let r = f(&mut g.heap); g.lock.store(false, Ordering::Release); r } }
/// 两步之间由调用线程调用：余量不够就先涨
pub fn headroom() { big(|_| unsafe { if TOP != 0 && END - TOP < ROOM { let _ = grow(ROOM); } }) }
struct System; #[allow(non_snake_case)]
impl System {
    unsafe fn alloc(&self, y: Layout) -> *mut u8 { big(|h| unsafe { h.malloc(y.size(), y.align()) }) }
    unsafe fn dealloc(&self, p: *mut u8, y: Layout) { big(|h| unsafe { h.free(p, y.size(), y.align()) }) }
    unsafe fn realloc(&self, p: *mut u8, y: Layout, n: usize) -> *mut u8 { big(|h| unsafe { h.realloc(p, y.size(), y.align(), n) }) }
}
struct Local { free: [*mut u8; N], n: [u32; N], at: usize, end: usize }
#[thread_local] static mut L: Local = Local { free: [core::ptr::null_mut(); N], n: [0; N], at: 0, end: 0 };
struct Shared { lock: AtomicBool, head: *mut u8 }
static mut G: [Shared; N] = [const { Shared { lock: AtomicBool::new(false), head: core::ptr::null_mut() } }; N];
fn locked<R>(c: usize, f: impl FnOnce(&mut *mut u8) -> R) -> R { unsafe { let g = &mut *(&raw mut G[c]); while g.lock.swap(true, Ordering::Acquire) { core::hint::spin_loop() } let r = f(&mut g.head); g.lock.store(false, Ordering::Release); r } }
#[inline(always)] unsafe fn next(p: *mut u8) -> *mut *mut u8 { p as *mut *mut u8 }
#[cold] #[inline(never)] unsafe fn refill(c: usize) -> *mut u8 { unsafe {
    let l = &mut *(&raw mut L);
    // 公共表里一串一串地放：每串第二个字存下一串的头
    let run = locked(c, |h| { let p = *h; if !p.is_null() { *h = *next(p).add(1); } p });
    if !run.is_null() { l.free[c] = *next(run); let mut k = 0; let mut p = l.free[c]; while !p.is_null() { k += 1; p = *next(p); } l.n[c] = k; return run; }
    let s = size(c); if l.at + s > l.end { let p = System.alloc(Layout::from_size_align_unchecked(CHUNK, 16)); if p.is_null() { return p; } l.at = p as usize; l.end = l.at + CHUNK; }
    let p = l.at as *mut u8; l.at += s; p } }
#[cold] #[inline(never)] unsafe fn spill(c: usize) { unsafe { let l = &mut *(&raw mut L); let run = l.free[c]; l.free[c] = core::ptr::null_mut(); l.n[c] = 0; locked(c, |h| { *next(run).add(1) = *h; *h = run; }); } }
pub struct Pool;
unsafe impl GlobalAlloc for Pool {
    #[inline] unsafe fn alloc(&self, y: Layout) -> *mut u8 { unsafe { if y.size() > BIG || y.align() > 16 { return System.alloc(y); } let c = class(y.size()); let l = &mut *(&raw mut L); let p = l.free[c]; if p.is_null() { return refill(c); } l.free[c] = *next(p); l.n[c] -= 1; p } }
    #[inline] unsafe fn dealloc(&self, p: *mut u8, y: Layout) { unsafe { if y.size() > BIG || y.align() > 16 { return System.dealloc(p, y); } let c = class(y.size()); let l = &mut *(&raw mut L); *next(p) = l.free[c]; l.free[c] = p; l.n[c] += 1; if l.n[c] as usize * size(c) > CHUNK / 2 + 64 * size(c) { spill(c) } } }
    #[inline] unsafe fn realloc(&self, p: *mut u8, y: Layout, n: usize) -> *mut u8 { unsafe {
        let (a, b) = (y.size() > BIG || y.align() > 16, n > BIG || y.align() > 16); if a && b { return System.realloc(p, y, n); } if !a && !b && class(y.size()) == class(n) { return p; }
        let q = self.alloc(Layout::from_size_align_unchecked(n, y.align())); if !q.is_null() { core::ptr::copy_nonoverlapping(p, q, y.size().min(n)); self.dealloc(p, y); } q } }
}
