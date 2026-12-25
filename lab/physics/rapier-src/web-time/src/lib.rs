pub use core::time::Duration;
#[cfg(target_arch = "wasm32")]
mod imp {
    use super::Duration;
    #[link(wasm_import_module = "env")]
    unsafe extern "C" { fn now() -> f64; }
    #[derive(Clone, Copy, Debug, PartialEq, PartialOrd)]
    pub struct Instant(f64);
    impl Instant {
        pub fn now() -> Self { Self(unsafe { now() }) }
        pub fn duration_since(&self, o: Self) -> Duration { Duration::from_secs_f64((self.0 - o.0).max(0.0) / 1000.0) }
        pub fn elapsed(&self) -> Duration { Self::now().duration_since(*self) }
    }
}
#[cfg(target_arch = "wasm32")]
pub use imp::Instant;
#[cfg(not(target_arch = "wasm32"))]
pub use std::time::Instant;
