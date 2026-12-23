//! A Stellar account controlled by a passkey.
//!
//! Players sign in with Face ID, a fingerprint or a security key instead of a wallet. The account
//! approves one call per match, which names the session key that plays it. It holds no funds and
//! has no admin; whoever has the passkey is the owner.
#![no_std]

#[cfg(test)]
mod test;

use soroban_sdk::auth::{Context, CustomAccountInterface};
use soroban_sdk::crypto::Hash;
use soroban_sdk::{Bytes, BytesN, Env, Vec, contract, contracterror, contractimpl, contracttype};

/// What a browser's `navigator.credentials.get()` returns, with the signature as raw `r || s`.
#[contracttype]
#[derive(Clone)]
pub struct Assertion {
    pub authenticator_data: Bytes,
    pub client_data_json: Bytes,
    pub signature: BytesN<64>,
}

#[contracterror]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Error {
    /// The passkey signed something other than this transaction.
    WrongChallenge = 1,
    /// The device did not check who is holding it.
    NotVerified = 2,
}

#[contracttype]
enum Key {
    Owner,
}

/// Browsers must write these first members in exactly this order (WebAuthn, section 5.8.1.1), so
/// the challenge can be checked without a JSON parser.
const CLIENT_DATA_START: &[u8; 36] = b"{\"type\":\"webauthn.get\",\"challenge\":\"";
const CHALLENGE_CHARS: usize = 43;
/// Byte and bit of the "user verified" flag in the authenticator data.
const FLAGS_AT: u32 = 32;
const USER_VERIFIED: u8 = 0x04;

const KEEP_LEDGERS: u32 = 30 * 17_280;

#[contract]
pub struct Passkey;

#[contractimpl]
impl Passkey {
    /// `owner` is the passkey's uncompressed P-256 public key.
    pub fn __constructor(env: Env, owner: BytesN<65>) {
        env.storage().instance().set(&Key::Owner, &owner);
        env.storage()
            .instance()
            .extend_ttl(KEEP_LEDGERS / 2, KEEP_LEDGERS);
    }

    pub fn owner(env: Env) -> BytesN<65> {
        env.storage()
            .instance()
            .get(&Key::Owner)
            .expect("set by the constructor")
    }
}

#[contractimpl]
impl CustomAccountInterface for Passkey {
    type Signature = Assertion;
    type Error = Error;

    #[allow(non_snake_case)]
    fn __check_auth(
        env: Env,
        signature_payload: Hash<32>,
        assertion: Assertion,
        _contexts: Vec<Context>,
    ) -> Result<(), Error> {
        let mut expected = Bytes::from_array(&env, CLIENT_DATA_START);
        expected.extend_from_array(&base64url(&signature_payload.to_array()));
        let start = assertion.client_data_json.slice(..expected.len());
        if start != expected {
            return Err(Error::WrongChallenge);
        }
        let flags = assertion.authenticator_data.get(FLAGS_AT).unwrap_or(0);
        if flags & USER_VERIFIED == 0 {
            return Err(Error::NotVerified);
        }

        let mut signed = assertion.authenticator_data;
        signed.append(&env.crypto().sha256(&assertion.client_data_json).into());
        env.crypto().secp256r1_verify(
            &Self::owner(env.clone()),
            &env.crypto().sha256(&signed),
            &assertion.signature,
        );
        env.storage()
            .instance()
            .extend_ttl(KEEP_LEDGERS / 2, KEEP_LEDGERS);
        Ok(())
    }
}

/// Unpadded base64url, the way browsers write the challenge.
fn base64url(bytes: &[u8; 32]) -> [u8; CHALLENGE_CHARS] {
    const LETTERS: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let mut out = [0; CHALLENGE_CHARS];
    for (group, text) in bytes.chunks(3).zip(out.chunks_mut(4)) {
        let byte = |i: usize| group.get(i).copied().unwrap_or(0) as usize;
        let bits = byte(0) << 16 | byte(1) << 8 | byte(2);
        for (i, letter) in text.iter_mut().enumerate() {
            *letter = LETTERS[bits >> (18 - 6 * i) & 63];
        }
    }
    out
}
