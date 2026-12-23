use sha2::{Digest, Sha256};

/// Same bytes as `seal_hash` in the contract, for rounds 1 and up.
pub fn seal_hash(match_id: u32, round: u32, seat: u32, drawing: &[u8], salt: &[u8]) -> Vec<u8> {
    let mut hasher = Sha256::new();
    hasher.update(round.to_be_bytes());
    hasher.update(match_id.to_be_bytes());
    hasher.update(seat.to_be_bytes());
    hasher.update(salt);
    hasher.update(drawing);
    hasher.finalize().to_vec()
}
