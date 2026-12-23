use sha2::{Digest, Sha256};

/// Same bytes as `seal_hash` in the contract, where a test compares the two. Round 0 seals only a
/// salt, before the match and seat numbers exist.
pub fn seal_hash(match_id: u32, round: u32, seat: u32, drawing: &[u8], salt: &[u8]) -> Vec<u8> {
    let mut hasher = Sha256::new();
    hasher.update(round.to_be_bytes());
    if round > 0 {
        hasher.update(match_id.to_be_bytes());
        hasher.update(seat.to_be_bytes());
    }
    hasher.update(salt);
    hasher.update(drawing);
    hasher.finalize().to_vec()
}
