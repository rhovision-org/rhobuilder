//! Local deploy wallet.
//!
//! The wallet is a password-encrypted bundle of the ops keys a deploy needs (the
//! `DevnetKeys` shape), with the deployer's public REV address stored alongside for
//! display. The plaintext keys are never written to disk.
//!
//! Encryption is the Web3 Secret Storage v3 recipe: scrypt-derived key, AES-128-CTR and a
//! keccak MAC. The crypto is ported from the pinned r-cash sibling
//! (`crates/rcash-wasm/src/keystore.rs`, commit `49b441d`, AGPL-3.0-only); see
//! `THIRD_PARTY_NOTICES.md`. The UX follows `~/RWallet/r-wallet`: create, import, unlock,
//! address, balance and faucet, with the password never persisted. Importing accepts an
//! RWallet/MetaMask v3 single-key keystore or a raw 32-byte secret; that key becomes the
//! deployer and the remaining ops roles are generated at import time.

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::Path;

use aes::Aes128;
use blake2::Blake2b256;
use ctr::cipher::{KeyIvInit, StreamCipher};
use getrandom::fill;
use rcash_sdk::rcash_chain::address::{
    eth_address_from_public_key, rev_address_from_eth_address, rev_address_from_public_key,
};
use rcash_sdk::rcash_chain::keystore::{DevnetKey, DevnetKeys};
use rcash_sdk::rcash_chain::KeyPair;
use serde::{Deserialize, Serialize};
use sha3::{Digest, Keccak256};
use thiserror::Error;
use zeroize::Zeroize;

use crate::keystore::DEFAULT_ROLES;

type Aes128Ctr = ctr::Ctr128BE<Aes128>;

const SCHEMA: &str = "rhobuilder.wallet/v1";
const LOG_N: u8 = 17;
const MAX_LOG_N: u8 = 18;
const R: u32 = 8;
const P: u32 = 1;
const MIN_PASSWORD: usize = 8;

#[derive(Debug, Error)]
pub enum WalletError {
    #[error("wallet already exists: {0}; pass --force to replace it")]
    Exists(String),
    #[error("wallet does not exist: {0}")]
    Missing(String),
    #[error("wallet file: {0}")]
    Io(String),
    #[error("wallet file is not a supported keystore: {0}")]
    Format(String),
    #[error("wrong wallet password")]
    WrongPassword,
    #[error("password must be at least {MIN_PASSWORD} characters")]
    WeakPassword,
    #[error("wallet: {0}")]
    Chain(String),
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WalletStatus {
    pub schema: String,
    pub address: String,
    pub eth_address: String,
}

#[derive(Serialize, Deserialize)]
struct WalletFile {
    schema: String,
    version: u32,
    address: String,
    eth_address: String,
    crypto: Crypto,
}

#[derive(Serialize, Deserialize)]
struct V3Keystore {
    version: u32,
    crypto: Crypto,
}

#[derive(Serialize, Deserialize)]
struct Crypto {
    ciphertext: String,
    cipherparams: CipherParams,
    cipher: String,
    kdf: String,
    kdfparams: KdfParams,
    mac: String,
}

#[derive(Serialize, Deserialize)]
struct CipherParams {
    iv: String,
}

#[derive(Serialize, Deserialize)]
struct KdfParams {
    dklen: u32,
    n: u32,
    r: u32,
    p: u32,
    salt: String,
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn unhex(text: &str) -> Result<Vec<u8>, String> {
    if !text.len().is_multiple_of(2) || !text.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err("keystore field is not hex".into());
    }
    (0..text.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&text[i..i + 2], 16).map_err(|e| e.to_string()))
        .collect()
}

fn encrypt_payload_with(
    plaintext: &[u8],
    password: &str,
    log_n: u8,
    r: u32,
    p: u32,
) -> Result<Crypto, String> {
    let mut salt = [0u8; 32];
    let mut iv = [0u8; 16];
    fill(&mut salt).map_err(|e| e.to_string())?;
    fill(&mut iv).map_err(|e| e.to_string())?;

    let mut derived = [0u8; 32];
    let params = scrypt::Params::new(log_n, r, p).map_err(|e| e.to_string())?;
    scrypt::scrypt(password.as_bytes(), &salt, &params, &mut derived).map_err(|e| e.to_string())?;

    let mut ciphertext = plaintext.to_vec();
    let mut cipher = Aes128Ctr::new_from_slices(&derived[..16], &iv).map_err(|e| e.to_string())?;
    cipher.apply_keystream(&mut ciphertext);

    let mut mac_input = derived[16..32].to_vec();
    mac_input.extend_from_slice(&ciphertext);
    let mac = Keccak256::digest(&mac_input);
    derived.zeroize();
    mac_input.zeroize();

    Ok(Crypto {
        ciphertext: hex(&ciphertext),
        cipherparams: CipherParams { iv: hex(&iv) },
        cipher: "aes-128-ctr".into(),
        kdf: "scrypt".into(),
        kdfparams: KdfParams {
            dklen: 32,
            n: 1 << log_n,
            r,
            p,
            salt: hex(&salt),
        },
        mac: hex(&mac),
    })
}

fn encrypt_payload(plaintext: &[u8], password: &str) -> Result<Crypto, String> {
    encrypt_payload_with(plaintext, password, LOG_N, R, P)
}

fn decrypt_payload(crypto: &Crypto, password: &str) -> Result<Vec<u8>, String> {
    if crypto.cipher != "aes-128-ctr" || crypto.kdf != "scrypt" {
        return Err("unsupported keystore cipher/kdf".into());
    }
    let kdf = &crypto.kdfparams;
    if kdf.n == 0 || !kdf.n.is_power_of_two() || kdf.dklen != 32 {
        return Err("unsupported scrypt parameters".into());
    }
    let log_n = kdf.n.trailing_zeros() as u8;
    if log_n == 0 || log_n > MAX_LOG_N {
        return Err("unsupported scrypt cost".into());
    }
    if kdf.r == 0 || kdf.r > 32 || kdf.p == 0 || kdf.p > 16 {
        return Err("unsupported scrypt parameters".into());
    }
    let salt = unhex(&kdf.salt)?;
    let iv = unhex(&crypto.cipherparams.iv)?;
    let ciphertext = unhex(&crypto.ciphertext)?;
    if iv.len() != 16 {
        return Err("bad keystore iv".into());
    }

    let mut derived = [0u8; 32];
    let params = scrypt::Params::new(log_n, kdf.r, kdf.p).map_err(|e| e.to_string())?;
    scrypt::scrypt(password.as_bytes(), &salt, &params, &mut derived).map_err(|e| e.to_string())?;

    let mut mac_input = derived[16..32].to_vec();
    mac_input.extend_from_slice(&ciphertext);
    let mac = Keccak256::digest(&mac_input);
    if hex(&mac) != crypto.mac.to_ascii_lowercase() {
        derived.zeroize();
        mac_input.zeroize();
        return Err("wrong password or corrupt keystore".into());
    }

    let mut plaintext = ciphertext;
    let mut cipher = Aes128Ctr::new_from_slices(&derived[..16], &iv).map_err(|e| e.to_string())?;
    cipher.apply_keystream(&mut plaintext);
    derived.zeroize();
    mac_input.zeroize();
    Ok(plaintext)
}

pub fn validate_password(password: &str) -> Result<(), WalletError> {
    if password.chars().count() < MIN_PASSWORD {
        return Err(WalletError::WeakPassword);
    }
    Ok(())
}

fn write_private(path: &Path, text: &str) -> Result<(), WalletError> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| WalletError::Io(format!("{}: {e}", parent.display())))?;
    }
    let mut options = OpenOptions::new();
    options.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options
        .open(path)
        .map_err(|e| WalletError::Io(format!("{}: {e}", path.display())))?;
    file.write_all(text.as_bytes())
        .map_err(|e| WalletError::Io(format!("{}: {e}", path.display())))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

fn write_private_atomic(path: &Path, text: &str) -> Result<(), WalletError> {
    let parent = path.parent().unwrap_or_else(|| Path::new("."));
    let temporary = parent.join(format!(
        ".{}.{}.tmp",
        path.file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("wallet"),
        std::process::id()
    ));
    let result = (|| -> Result<(), WalletError> {
        write_private(&temporary, text)?;
        fs::rename(&temporary, path)
            .map_err(|e| WalletError::Io(format!("{}: {e}", path.display())))?;
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    result
}

fn public_status(keys: &DevnetKeys) -> Result<WalletStatus, WalletError> {
    let deployer = keys
        .keys
        .get("deployer")
        .ok_or_else(|| WalletError::Chain("wallet has no deployer key".into()))?;
    Ok(WalletStatus {
        schema: SCHEMA.to_string(),
        address: deployer.address.clone(),
        eth_address: eth_address_from_public_key(
            &unhex(&deployer.public).map_err(WalletError::Format)?,
        )
        .map_err(|e| WalletError::Chain(e.to_string()))?,
    })
}

fn fresh_keys() -> Result<DevnetKeys, WalletError> {
    let mut keys = DevnetKeys::default();
    for role in DEFAULT_ROLES {
        keys.insert_generated(*role)
            .map_err(|e| WalletError::Chain(e.to_string()))?;
    }
    Ok(keys)
}

fn keys_with_deployer(secret_hex: &str) -> Result<DevnetKeys, WalletError> {
    let key = KeyPair::from_secret_hex(secret_hex)
        .map_err(|_| WalletError::Format("private key is not a valid 32-byte secret".into()))?;
    let address = rev_address_from_public_key(key.public_bytes())
        .map_err(|e| WalletError::Chain(e.to_string()))?;
    let mut keys = DevnetKeys::default();
    keys.keys.insert(
        "deployer".to_string(),
        DevnetKey {
            name: "deployer".to_string(),
            secret: key.secret_hex(),
            public: key.public_hex(),
            address,
            funded: false,
        },
    );
    for role in DEFAULT_ROLES.iter().skip(1) {
        keys.insert_generated(*role)
            .map_err(|e| WalletError::Chain(e.to_string()))?;
    }
    Ok(keys)
}

fn write_wallet(
    path: &Path,
    keys: &DevnetKeys,
    password: &str,
) -> Result<WalletStatus, WalletError> {
    let status = public_status(keys)?;
    let payload = serde_json::to_vec(keys).map_err(|e| WalletError::Format(e.to_string()))?;
    let crypto = encrypt_payload(&payload, password).map_err(WalletError::Format)?;
    let file = WalletFile {
        schema: SCHEMA.to_string(),
        version: 1,
        address: status.address.clone(),
        eth_address: status.eth_address.clone(),
        crypto,
    };
    let text =
        serde_json::to_string_pretty(&file).map_err(|e| WalletError::Format(e.to_string()))?;
    write_private(path, &(text + "\n"))?;
    Ok(status)
}

pub fn create(path: &Path, password: &str, force: bool) -> Result<WalletStatus, WalletError> {
    validate_password(password)?;
    if path.exists() && !force {
        return Err(WalletError::Exists(path.display().to_string()));
    }
    write_wallet(path, &fresh_keys()?, password)
}

pub enum ImportSource {
    SecretHex(String),
    V3Keystore(String),
}

pub fn import(
    path: &Path,
    password: &str,
    source: ImportSource,
    force: bool,
) -> Result<WalletStatus, WalletError> {
    validate_password(password)?;
    if path.exists() && !force {
        return Err(WalletError::Exists(path.display().to_string()));
    }
    let secret = match source {
        ImportSource::SecretHex(secret) => secret,
        ImportSource::V3Keystore(document) => {
            let keystore: V3Keystore = serde_json::from_str(&document)
                .map_err(|e| WalletError::Format(format!("not a v3 keystore: {e}")))?;
            if keystore.version != 3 {
                return Err(WalletError::Format(format!(
                    "unsupported keystore version {}",
                    keystore.version
                )));
            }
            let payload = decrypt_payload(&keystore.crypto, password).map_err(crypto_error)?;
            if payload.len() != 32 {
                return Err(WalletError::Format(
                    "v3 keystore is not a 32-byte key".into(),
                ));
            }
            hex(&payload)
        }
    };
    write_wallet(path, &keys_with_deployer(&secret)?, password)
}

/// The REV address the node derives from an Ethereum account address.
///
/// This is the read-only r-wallet derivation: `00000000 || keccak256(eth) ||
/// blake2b256-checksum`, base58-encoded. It needs no key and signs nothing.
pub fn rev_address_from_eth(eth_address: &str) -> Result<String, WalletError> {
    rev_address_from_eth_address(eth_address).map_err(|error| WalletError::Chain(error.to_string()))
}

/// Validate a base58 REV address: a 36-byte payload (`00000000` followed by
/// `keccak256(eth)`) and a 4-byte BLAKE2b-256 checksum, 40 bytes total.
pub fn is_rev_address(address: &str) -> bool {
    let Ok(bytes) = bs58::decode(address).into_vec() else {
        return false;
    };
    if bytes.len() != 40 {
        return false;
    }
    let (payload, checksum) = bytes.split_at(36);
    // The node's address always starts with coin id 000000 and version 00.
    if payload[..4] != [0, 0, 0, 0] {
        return false;
    }
    &Blake2b256::digest(payload)[..4] == checksum
}

/// A standard single-key Web3 v3 keystore for the deployer, encrypted with the
/// wallet password. The document is ciphertext; the plaintext never leaves the
/// CLI process.
#[derive(Debug, Serialize, Deserialize)]
pub struct ExportedKeystore {
    pub address: String,
    pub eth_address: String,
    pub document: String,
}

#[derive(Serialize)]
struct ExportV3<'a> {
    version: u32,
    id: String,
    address: &'a str,
    crypto: &'a Crypto,
}

/// Export the deployer key as a standard V3 keystore (r-wallet/MetaMask shape).
///
/// The wallet's other ops keys stay inside the encrypted bundle; only the
/// deployer key is re-encrypted for this backup.
pub fn export_keystore(path: &Path, password: &str) -> Result<ExportedKeystore, WalletError> {
    let keys = unlock(path, password)?;
    let deployer = keys
        .key("deployer")
        .map_err(|error| WalletError::Chain(error.to_string()))?;
    let address = deployer
        .rev_address()
        .map_err(|error| WalletError::Chain(error.to_string()))?;
    let eth_address = eth_address_from_public_key(deployer.public_bytes())
        .map_err(|error| WalletError::Chain(error.to_string()))?;
    let crypto = encrypt_payload(deployer.secret_bytes(), password).map_err(WalletError::Format)?;
    let mut id = [0u8; 16];
    fill(&mut id).map_err(|error| WalletError::Io(error.to_string()))?;
    let document = serde_json::to_string(&ExportV3 {
        version: 3,
        id: hex(&id),
        address: &eth_address,
        crypto: &crypto,
    })
    .map_err(|error| WalletError::Format(error.to_string()))?;
    Ok(ExportedKeystore {
        address,
        eth_address,
        document,
    })
}

/// Write an exported V3 document to a mode-0600 file.
pub fn write_export(path: &Path, document: &str) -> Result<(), WalletError> {
    write_private(path, &(document.to_string() + "\n"))
}

pub fn unlock(path: &Path, password: &str) -> Result<DevnetKeys, WalletError> {
    let text =
        fs::read_to_string(path).map_err(|_| WalletError::Missing(path.display().to_string()))?;
    let file: WalletFile = serde_json::from_str(&text)
        .map_err(|e| WalletError::Format(format!("{}: {e}", path.display())))?;
    if file.schema != SCHEMA || file.version != 1 {
        return Err(WalletError::Format(format!(
            "{}: not a rhobuilder wallet",
            path.display()
        )));
    }
    let mut payload = decrypt_payload(&file.crypto, password).map_err(crypto_error)?;
    let keys = serde_json::from_slice(&payload)
        .map_err(|e| WalletError::Format(format!("wallet payload: {e}")))?;
    if file.crypto.kdfparams.n < (1 << LOG_N) {
        let crypto = encrypt_payload(&payload, password).map_err(WalletError::Format)?;
        let upgraded = WalletFile {
            schema: file.schema,
            version: file.version,
            address: file.address,
            eth_address: file.eth_address,
            crypto,
        };
        let text = serde_json::to_string_pretty(&upgraded)
            .map_err(|e| WalletError::Format(e.to_string()))?;
        write_private_atomic(path, &(text + "\n"))?;
    }
    payload.zeroize();
    Ok(keys)
}

pub fn status(path: &Path) -> Result<WalletStatus, WalletError> {
    let text =
        fs::read_to_string(path).map_err(|_| WalletError::Missing(path.display().to_string()))?;
    let value: serde_json::Value = serde_json::from_str(&text)
        .map_err(|e| WalletError::Format(format!("{}: {e}", path.display())))?;
    let schema = value.get("schema").and_then(|v| v.as_str()).unwrap_or("");
    let address = value.get("address").and_then(|v| v.as_str()).unwrap_or("");
    let eth = value
        .get("ethAddress")
        .or_else(|| value.get("eth_address"))
        .and_then(|v| v.as_str())
        .unwrap_or("");
    if schema != SCHEMA || address.is_empty() || eth.is_empty() {
        return Err(WalletError::Format(format!(
            "{}: not a rhobuilder wallet",
            path.display()
        )));
    }
    Ok(WalletStatus {
        schema: SCHEMA.to_string(),
        address: address.to_string(),
        eth_address: eth.to_string(),
    })
}

fn crypto_error(message: String) -> WalletError {
    if message.contains("wrong password") {
        WalletError::WrongPassword
    } else {
        WalletError::Format(message)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn temp_path() -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("wallet.json");
        (dir, path)
    }

    #[test]
    fn create_writes_owner_only_files_and_publishes_only_the_address() {
        let (_dir, path) = temp_path();
        let created = create(&path, "correct horse", false).expect("create");
        assert!(created.address.starts_with("1111"));
        assert_eq!(status(&path).unwrap(), created);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(
                fs::metadata(&path).unwrap().permissions().mode() & 0o777,
                0o600
            );
        }
        let text = fs::read_to_string(&path).unwrap();
        assert!(!text.contains("\"secret\""));
        let keys = unlock(&path, "correct horse").expect("unlock");
        assert_eq!(keys.keys.len(), DEFAULT_ROLES.len());
        assert_eq!(
            keys.key("deployer").unwrap().rev_address().unwrap(),
            created.address
        );
        assert!(matches!(
            unlock(&path, "wrong password"),
            Err(WalletError::WrongPassword)
        ));
    }

    #[test]
    fn import_accepts_a_secret_and_an_rwallet_v3_keystore() {
        let (_dir, path) = temp_path();
        let key = KeyPair::generate().unwrap();
        let secret = key.secret_hex();
        let status = import(
            &path,
            "correct horse",
            ImportSource::SecretHex(secret.clone()),
            false,
        )
        .unwrap();
        assert_eq!(super::status(&path).unwrap().address, status.address);

        let crypto = encrypt_payload(key.secret_bytes(), "correct horse").unwrap();
        let v3 = serde_json::to_string(&V3Keystore { version: 3, crypto }).unwrap();
        let (_dir2, second) = temp_path();
        let imported = import(
            &second,
            "correct horse",
            ImportSource::V3Keystore(v3),
            false,
        )
        .unwrap();
        assert_eq!(imported.address, status.address);
    }

    #[test]
    fn kdf_cost_is_pinned_and_weak_raw_import_passwords_are_refused() {
        let (_dir, path) = temp_path();
        create(&path, "correct horse", false).expect("create");
        let value: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(value["crypto"]["kdfparams"]["n"], 1 << LOG_N);
        assert_eq!(value["crypto"]["kdfparams"]["r"], R);
        assert_eq!(value["crypto"]["kdfparams"]["p"], P);

        let (_dir2, raw) = temp_path();
        let key = KeyPair::generate().unwrap();
        assert!(matches!(
            import(
                &raw,
                "short",
                ImportSource::SecretHex(key.secret_hex()),
                false
            ),
            Err(WalletError::WeakPassword)
        ));
        assert!(!raw.exists());

        let crypto = encrypt_payload_with(key.secret_bytes(), "short", LOG_N, R, P).unwrap();
        let v3 = serde_json::to_string(&V3Keystore { version: 3, crypto }).unwrap();
        let (_dir3, weak_keystore) = temp_path();
        assert!(matches!(
            import(&weak_keystore, "short", ImportSource::V3Keystore(v3), false),
            Err(WalletError::WeakPassword)
        ));
    }

    #[test]
    fn unlock_upgrades_a_legacy_low_cost_wallet_atomically() {
        let (_dir, path) = temp_path();
        let secret = KeyPair::generate().unwrap().secret_hex();
        let keys = keys_with_deployer(&secret).unwrap();
        let expected_status = public_status(&keys).unwrap();
        let payload = serde_json::to_vec(&keys).unwrap();
        let crypto = encrypt_payload_with(&payload, "correct horse", 14, R, P).unwrap();
        let legacy = WalletFile {
            schema: SCHEMA.to_string(),
            version: 1,
            address: expected_status.address.clone(),
            eth_address: expected_status.eth_address.clone(),
            crypto,
        };
        write_private(
            &path,
            &(serde_json::to_string_pretty(&legacy).unwrap() + "\n"),
        )
        .unwrap();

        unlock(&path, "correct horse").unwrap();
        let upgraded: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(upgraded["crypto"]["kdfparams"]["n"], 1 << LOG_N);
        assert_eq!(upgraded["address"], expected_status.address);
        assert_eq!(status(&path).unwrap(), expected_status);
    }

    #[test]
    fn refuses_to_overwrite_without_force() {
        let (_dir, path) = temp_path();
        create(&path, "correct horse", false).unwrap();
        assert!(matches!(
            create(&path, "correct horse", false),
            Err(WalletError::Exists(_))
        ));
        create(&path, "correct horse", true).unwrap();
    }

    #[test]
    fn rev_address_from_eth_matches_the_public_key_path() {
        let key = KeyPair::from_secret_hex(
            "a68a6e6cca30f81bd24a719f3145d20e8424bd7b396309b0708a16c7d8000b76",
        )
        .unwrap();
        let eth_address = eth_address_from_public_key(key.public_bytes()).unwrap();
        let expected = "11112VYAt8rUGNRRZX3eJdgagaAhtWTK8Js7F7X5iqddMVqyDTtYau";
        assert_eq!(rev_address_from_eth(&eth_address).unwrap(), expected);
        assert_eq!(
            rev_address_from_eth(&format!("0x{eth_address}")).unwrap(),
            expected
        );
        assert!(is_rev_address(expected));
        assert!(!is_rev_address(&format!("{expected}1")));
        assert!(!is_rev_address("not-a-rev-address"));
        assert!(rev_address_from_eth("0x1234").is_err());
        // A checksum-valid address with a non-REV prefix is not a REV address.
        let mut payload = bs58::decode(expected).into_vec().unwrap();
        payload[0] = 1;
        let non_rev = bs58::encode(payload).into_string();
        assert!(!is_rev_address(&non_rev));
    }

    #[test]
    fn export_keystore_round_trips_the_deployer_key() {
        let (_dir, path) = temp_path();
        let created = create(&path, "correct horse", false).unwrap();
        let exported = export_keystore(&path, "correct horse").unwrap();
        assert_eq!(exported.address, created.address);
        assert!(!exported.document.contains("correct horse"));
        assert!(!exported.document.contains("\"secret\""));
        let value: serde_json::Value = serde_json::from_str(&exported.document).unwrap();
        assert_eq!(value["version"], 3);
        assert_eq!(value["address"], exported.eth_address);
        assert_eq!(value["crypto"]["cipher"], "aes-128-ctr");
        assert_eq!(value["crypto"]["kdf"], "scrypt");

        let (_dir2, second) = temp_path();
        let imported = import(
            &second,
            "correct horse",
            ImportSource::V3Keystore(exported.document),
            false,
        )
        .unwrap();
        assert_eq!(imported.address, created.address);
        assert!(matches!(
            export_keystore(&path, "wrong password"),
            Err(WalletError::WrongPassword)
        ));
    }
}
