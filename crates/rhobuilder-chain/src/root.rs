//! Signed Root verification.
//!
//! The node's exploratory deploy cannot see the native registry, so verification is a
//! small signed read. One deploy resolves every requested key and returns a list in the
//! same order. A `429`/`503` before submission is `not_run`, never `verified`.

use std::collections::BTreeMap;
use std::path::Path;

use rcash_sdk::rcash_chain::rho_expr::RhoValue;
use rcash_sdk::Client;
use serde::Serialize;
use serde_json::Value;

use crate::executor::{minify, ExecutorError, MAX_TERM_BYTES};

/// Durable evidence for one signed Root read. A root is `verified` only when both the
/// deploy succeeded and its containing block finalized.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RootVerification {
    pub root: String,
    pub found: BTreeMap<String, String>,
    pub missing: Vec<String>,
    pub deploy_id: String,
    pub block_hash: Option<String>,
    pub block_number: Option<i64>,
    pub finalized: bool,
    pub verified: bool,
    pub signing_scheme: String,
    pub genesis_block_hash: Option<String>,
    pub attempts: usize,
}

/// Verify every key against one Root and require finalized success.
pub async fn verify_keys(
    client: &Client,
    root_uri: &str,
    keys: &[String],
    resolve_arity: usize,
    cache_dir: &Path,
) -> Result<BTreeMap<String, String>, ExecutorError> {
    Ok(
        verify_keys_report(client, root_uri, keys, resolve_arity, cache_dir)
            .await?
            .found,
    )
}

/// Verify every key against one Root, returning the finality evidence. Transient node
/// errors are retried a bounded number of times; exhaustion is `not_run`, never a pass.
pub async fn verify_keys_report(
    client: &Client,
    root_uri: &str,
    keys: &[String],
    resolve_arity: usize,
    cache_dir: &Path,
) -> Result<RootVerification, ExecutorError> {
    let scheme = client.signing_policy().scheme_name().to_string();
    let genesis = client
        .signing_policy()
        .genesis_hash()
        .map(|hash| hash.to_hex());
    if keys.is_empty() {
        return Ok(RootVerification {
            root: root_uri.to_string(),
            found: BTreeMap::new(),
            missing: Vec::new(),
            deploy_id: String::new(),
            block_hash: None,
            block_number: None,
            finalized: false,
            verified: true,
            signing_scheme: scheme,
            genesis_block_hash: genesis,
            attempts: 0,
        });
    }
    let term = resolve_term(root_uri, keys, resolve_arity);
    let term = minify(&term);
    if term.len() > MAX_TERM_BYTES {
        return Err(ExecutorError::TermTooLarge {
            term: "root-verify".to_string(),
            size: term.len(),
            limit: MAX_TERM_BYTES,
        });
    }
    let height = client.height().await.unwrap_or(0);
    let digest = short_hash(&format!(
        "{scheme}:{}:{root_uri}:{:?}:{height}",
        genesis.as_deref().unwrap_or("legacy"),
        keys
    ));
    let op = format!("verify:{digest}");
    let mut attempts = 0;
    let outcome = loop {
        attempts += 1;
        match client.deploy_term_cached(&term, &op, cache_dir).await {
            Ok(outcome) => break outcome,
            Err(error) if is_transient(&error) && attempts < 3 => {
                tokio::time::sleep(std::time::Duration::from_secs(attempts as u64)).await;
            }
            Err(error) if is_transient(&error) => {
                return Err(ExecutorError::NotRun {
                    step: "root-verify".to_string(),
                    reason: error.to_string(),
                });
            }
            Err(error) => return Err(error.into()),
        }
    };
    if !outcome.is_success() {
        return Err(ExecutorError::DeployFailed {
            step: "root-verify".to_string(),
            status: outcome.status.status_text(),
        });
    }
    if !outcome.finalized {
        return Err(ExecutorError::NotFinalized {
            step: "root-verify".to_string(),
        });
    }
    let values = decode_strings(outcome.status.deploy_result());
    if values.len() < keys.len() {
        return Err(ExecutorError::Verification {
            app: root_uri.to_string(),
            detail: format!(
                "resolver returned {} value(s) for {} key(s)",
                values.len(),
                keys.len()
            ),
        });
    }
    let mut found = BTreeMap::new();
    for (key, value) in keys.iter().zip(values.iter()) {
        if value != "missing" {
            found.insert(key.clone(), value.clone());
        }
    }
    let missing: Vec<String> = keys
        .iter()
        .filter(|key| !found.contains_key(*key))
        .cloned()
        .collect();
    let block = outcome.status.block();
    Ok(RootVerification {
        root: root_uri.to_string(),
        verified: missing.is_empty(),
        found,
        missing,
        deploy_id: outcome.deploy_id,
        block_hash: block.map(|block| block.block_hash.clone()),
        block_number: block.map(|block| block.block_number),
        finalized: true,
        signing_scheme: scheme,
        genesis_block_hash: genesis,
        attempts,
    })
}

fn is_transient(error: &rcash_sdk::rcash_chain::ChainError) -> bool {
    matches!(
        error,
        rcash_sdk::rcash_chain::ChainError::RateLimited { .. }
            | rcash_sdk::rcash_chain::ChainError::Unavailable { .. }
    )
}

fn resolve_term(root_uri: &str, keys: &[String], resolve_arity: usize) -> String {
    let channels: Vec<String> = (0..keys.len()).map(|i| format!("c{i}")).collect();
    let outputs: Vec<String> = (0..keys.len()).map(|i| format!("o{i}")).collect();
    let sends: Vec<String> = keys
        .iter()
        .enumerate()
        .map(|(i, key)| {
            if resolve_arity >= 3 {
                format!("Root!(\"resolve\", \"{key}\", 1, *c{i})")
            } else {
                format!("Root!(\"resolve\", \"{key}\", *c{i})")
            }
        })
        .collect();
    // Both known roots return `(true, uri, version)`; only the call arity differs
    // (r-cash is 3-argument, r-gen is the 2-argument exception).
    let arms: Vec<String> = (0..keys.len())
        .map(|i| {
            format!(
                "for (@a{i} <- c{i}) {{ match a{i} {{ (true, u, _) => o{i}!(u) _ => o{i}!(\"missing\") }} }}"
            )
        })
        .collect();
    let joins: Vec<String> = (0..keys.len()).map(|i| format!("@u{i} <- o{i}")).collect();
    let values: Vec<String> = (0..keys.len()).map(|i| format!("u{i}")).collect();
    format!(
        "new rl(`rho:registry:lookup`), rCh, Root, {}, {}, deployId(`rho:rchain:deployId`) in {{ \
         rl!(`{root_uri}`, *rCh) | for (Root <- rCh) {{ {} | {} | for ({}) {{ deployId!([{}]) }} }} }}",
        channels.join(", "),
        outputs.join(", "),
        sends.join(" | "),
        arms.join(" | "),
        joins.join("; "),
        values.join(", ")
    )
}

fn decode_strings(result: Option<&[Value]>) -> Vec<String> {
    let mut out = Vec::new();
    for value in result.unwrap_or(&[]) {
        if let Ok(decoded) = RhoValue::decode(value) {
            collect(&decoded, &mut out);
        } else {
            collect_json(value, &mut out);
        }
    }
    out
}

fn collect(value: &RhoValue, out: &mut Vec<String>) {
    match value {
        RhoValue::Str(text) | RhoValue::Uri(text) => out.push(text.clone()),
        RhoValue::Par(items)
        | RhoValue::Tuple(items)
        | RhoValue::List(items)
        | RhoValue::Set(items) => {
            for item in items {
                collect(item, out);
            }
        }
        RhoValue::Map(map) => {
            for item in map.values() {
                collect(item, out);
            }
        }
        _ => {}
    }
}

fn collect_json(value: &Value, out: &mut Vec<String>) {
    match value {
        Value::String(text) => out.push(text.clone()),
        Value::Array(items) => {
            for item in items {
                collect_json(item, out);
            }
        }
        Value::Object(map) => {
            for item in map.values() {
                collect_json(item, out);
            }
        }
        _ => {}
    }
}

fn short_hash(text: &str) -> String {
    // A small, dependency-free FNV-style tag is enough for an operation id; the cache
    // path is local and the term itself is checked by deploy_term_cached.
    let mut hash: u64 = 0xcbf29ce484222325;
    for byte in text.as_bytes() {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x100000001b3);
    }
    format!("{hash:016x}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn term_contains_each_key_and_join() {
        let keys = vec!["component:root".to_string(), "component:clock".to_string()];
        let term = resolve_term("rho:id:abc", &keys, 3);
        assert!(term.contains("component:root"));
        assert!(term.contains("component:clock"));
        assert!(term.contains("@u0 <- o0"));
        assert!(term.contains("@u1 <- o1"));
    }

    #[test]
    fn only_rate_limit_and_unavailable_are_transient() {
        use rcash_sdk::rcash_chain::ChainError;
        assert!(is_transient(&ChainError::RateLimited {
            retry_after: Some(1),
            body: "429".into()
        }));
        assert!(is_transient(&ChainError::Unavailable {
            retry_after: None,
            body: "503".into()
        }));
        assert!(!is_transient(&ChainError::AdmissionRefused {
            status: 403,
            body: "no".into()
        }));
        assert!(!is_transient(&ChainError::GenesisMismatch {
            base: "https://example.test".into(),
            shard: "/testnet".into(),
            expected: "aa".into(),
            actual: "bb".into()
        }));
    }

    #[test]
    fn arity_two_omits_min_version_but_keeps_reply_tuple() {
        let term = resolve_term("rho:id:abc", &["rcash:root".to_string()], 2);
        assert!(term.contains("Root!(\"resolve\", \"rcash:root\", *c0)"));
        assert!(term.contains("(true, u, _)"));
    }
}
