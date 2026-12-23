extern crate std;

use p256::ecdsa::signature::hazmat::PrehashSigner;
use p256::ecdsa::{Signature, SigningKey};
use sha2::{Digest, Sha256};
use soroban_sdk::testutils::BytesN as _;
use soroban_sdk::{Bytes, BytesN, Env, InvokeError, vec};
use std::format;
use std::vec::Vec;

use crate::{Assertion, Error, Passkey, base64url};

const VERIFIED: u8 = 0x05;

/// A stand-in for the phone's secure chip.
struct Device(SigningKey);

impl Device {
    fn new(seed: u8) -> Self {
        Self(SigningKey::from_bytes(&[seed; 32].into()).unwrap())
    }

    fn public_key(&self, env: &Env) -> BytesN<65> {
        let point = self.0.verifying_key().to_encoded_point(false);
        BytesN::from_array(env, point.as_bytes().try_into().unwrap())
    }

    fn sign(&self, env: &Env, payload: &BytesN<32>, flags: u8) -> Assertion {
        let challenge = base64url(&payload.to_array());
        let challenge = core::str::from_utf8(&challenge).unwrap();
        let client_data = format!(
            r#"{{"type":"webauthn.get","challenge":"{challenge}","origin":"https://trustfall.example","crossOrigin":false}}"#
        );
        let mut authenticator_data = [7u8; 37];
        authenticator_data[32] = flags;
        let mut signed = Vec::from(authenticator_data);
        signed.extend(Sha256::digest(client_data.as_bytes()));
        let signature: Signature = self.0.sign_prehash(&Sha256::digest(&signed)).unwrap();
        let signature = signature.normalize_s().unwrap_or(signature);
        Assertion {
            authenticator_data: Bytes::from_array(env, &authenticator_data),
            client_data_json: Bytes::from_slice(env, client_data.as_bytes()),
            signature: BytesN::from_array(env, &signature.to_bytes().into()),
        }
    }
}

fn check(
    env: &Env,
    owner: &Device,
    payload: &BytesN<32>,
    assertion: Assertion,
) -> Result<(), Result<Error, InvokeError>> {
    let account = env.register(Passkey, (owner.public_key(env),));
    env.try_invoke_contract_check_auth::<Error>(
        &account,
        payload,
        soroban_sdk::IntoVal::into_val(&assertion, env),
        &vec![env],
    )
}

#[test]
fn the_owner_can_approve() {
    let env = Env::default();
    let (owner, payload) = (Device::new(1), BytesN::random(&env));
    let assertion = owner.sign(&env, &payload, VERIFIED);
    assert_eq!(check(&env, &owner, &payload, assertion), Ok(()));
}

#[test]
fn another_passkey_cannot() {
    let env = Env::default();
    let payload = BytesN::random(&env);
    let forged = Device::new(2).sign(&env, &payload, VERIFIED);
    assert!(check(&env, &Device::new(1), &payload, forged).is_err());
}

#[test]
fn an_approval_only_counts_for_one_transaction() {
    let env = Env::default();
    let owner = Device::new(1);
    let earlier = owner.sign(&env, &BytesN::random(&env), VERIFIED);
    assert_eq!(
        check(&env, &owner, &BytesN::random(&env), earlier),
        Err(Ok(Error::WrongChallenge))
    );
}

#[test]
fn a_device_must_check_who_is_holding_it() {
    let env = Env::default();
    let (owner, payload) = (Device::new(1), BytesN::random(&env));
    let careless = owner.sign(&env, &payload, 0x01);
    assert_eq!(
        check(&env, &owner, &payload, careless),
        Err(Ok(Error::NotVerified))
    );
}
