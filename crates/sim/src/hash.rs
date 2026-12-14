/// Deterministic 64-bit FNV-1a hasher for `no_std` state hashing.
///
/// Always encodes multi-byte integers in little-endian order so native,
/// WASM, and Soroban builds produce bit-identical digests.
pub struct StateHasher {
    state: u64,
}

const FNV_OFFSET_BASIS: u64 = 0xcbf2_9ce4_8422_2325;
const FNV_PRIME: u64 = 0x0100_0000_01b3;

impl StateHasher {
    #[inline]
    pub const fn new() -> Self {
        Self {
            state: FNV_OFFSET_BASIS,
        }
    }

    #[inline]
    pub fn write_u8(&mut self, v: u8) {
        self.state ^= v as u64;
        self.state = self.state.wrapping_mul(FNV_PRIME);
    }

    #[inline]
    pub fn write_i8(&mut self, v: i8) {
        self.write_u8(v as u8);
    }

    #[inline]
    pub fn write_bool(&mut self, v: bool) {
        self.write_u8(if v { 1 } else { 0 });
    }

    #[inline]
    pub fn write_bytes(&mut self, bytes: &[u8]) {
        let mut i = 0;
        while i < bytes.len() {
            self.write_u8(bytes[i]);
            i += 1;
        }
    }

    #[inline]
    pub fn write_i32(&mut self, v: i32) {
        self.write_bytes(&v.to_le_bytes());
    }

    #[inline]
    pub fn write_u32(&mut self, v: u32) {
        self.write_bytes(&v.to_le_bytes());
    }

    #[inline]
    pub fn write_u64(&mut self, v: u64) {
        self.write_bytes(&v.to_le_bytes());
    }

    #[inline]
    pub const fn finish(&self) -> u64 {
        self.state
    }
}

impl Default for StateHasher {
    #[inline]
    fn default() -> Self {
        Self::new()
    }
}

/// Formats a 64-bit hash as 16 lowercase ASCII hex bytes without heap allocation.
pub const fn hash_to_hex_bytes(hash: u64) -> [u8; 16] {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = [0u8; 16];
    let mut i = 0;
    while i < 16 {
        let shift = (15 - i) * 4;
        let nibble = ((hash >> shift) & 0xf) as usize;
        out[i] = HEX[nibble];
        i += 1;
    }
    out
}
