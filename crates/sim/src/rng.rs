/// SplitMix64: tiny, integer-only and identical on every target.
#[derive(Clone, Debug)]
pub struct Rng(u64);

impl Rng {
    pub const fn new(seed: u64) -> Self {
        Self(seed)
    }

    /// Folds a 32-byte hash into the generator so every seed byte affects the output.
    pub fn from_seed(seed: &[u8; 32]) -> Self {
        let mut rng = Self(0);
        for (i, byte) in seed.iter().enumerate() {
            rng.0 ^= (*byte as u64) << ((i % 8) * 8);
            if i % 8 == 7 {
                rng.0 = rng.next_u64();
            }
        }
        rng
    }

    pub fn next_u64(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        z ^ (z >> 31)
    }

    /// Uniform-enough value in `0..n` (`n` is always tiny here, so modulo bias is negligible).
    pub fn below(&mut self, n: u32) -> u32 {
        if n == 0 {
            return 0;
        }
        ((self.next_u64() >> 32) as u32) % n
    }

    /// Value in `-spread..=spread`.
    pub fn jitter(&mut self, spread: i32) -> i32 {
        self.below(2 * spread as u32 + 1) as i32 - spread
    }

    /// True `percent` times out of 100.
    pub fn chance(&mut self, percent: u32) -> bool {
        self.below(100) < percent
    }
}
