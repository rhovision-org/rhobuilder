//! Fault-injection tests for the pinned SDK's cached-deploy safety rules, exercised
//! through rhobuilder's own dependency graph rather than only inside the dependency.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use rcash_sdk::rcash_chain::node::pool::{DiscoveryMode, PoolOptions};
use rcash_sdk::rcash_chain::node::transport::{HttpRequest, HttpResponse, Transport};
use rcash_sdk::rcash_chain::{ChainError, KeyPair};
use rcash_sdk::Client;

type Log = Arc<Mutex<Vec<(String, String)>>>;
type Handler = Box<dyn Fn(&HttpRequest) -> Result<HttpResponse, ChainError> + Send + Sync>;

struct Scripted {
    log: Log,
    handler: Handler,
}

#[async_trait(?Send)]
impl Transport for Scripted {
    async fn send(&self, request: HttpRequest) -> Result<HttpResponse, ChainError> {
        self.log
            .lock()
            .expect("log")
            .push((format!("{:?}", request.method), request.url.clone()));
        (self.handler)(&request)
    }
}

fn response(status: u16, body: &str) -> HttpResponse {
    HttpResponse {
        status,
        body: body.to_string(),
        retry_after: None,
    }
}

fn status_body() -> String {
    serde_json::json!({
        "address": "aa",
        "networkId": "testnet",
        "shardId": "/root",
        "latestBlockNumber": 100,
        "minPhloPrice": 1,
        "proposer": true,
        "acceptsDeploys": true,
    })
    .to_string()
}

fn shards_body(genesis: &str) -> String {
    serde_json::json!({
        "primaryShard": "/root",
        "shardCount": 1,
        "shards": [{
            "shardId": "/root",
            "primary": true,
            "genesisHash": genesis,
            "latestBlockNumber": 100
        }]
    })
    .to_string()
}

fn client(
    handler: impl Fn(&HttpRequest) -> Result<HttpResponse, ChainError> + Send + Sync + 'static,
) -> (Client, Log) {
    let log: Log = Arc::new(Mutex::new(Vec::new()));
    let transport = Arc::new(Scripted {
        log: log.clone(),
        handler: Box::new(handler),
    });
    let options = PoolOptions {
        discovery: DiscoveryMode::Disabled,
        shard_id: "/root".into(),
        network_id: Some("testnet".into()),
        ..PoolOptions::default()
    };
    let node = rcash_sdk::rcash_chain::node::NodeClient::with_options(
        "http://seed:40403",
        transport,
        options,
    )
    .expect("node");
    let key = KeyPair::from_secret_hex(&"01".repeat(32)).expect("key");
    (
        Client::with_node(node, Some(key))
            .with_shard("/root")
            .with_phlo(1_000_000, 1),
        log,
    )
}

fn posts(log: &Log) -> Vec<String> {
    log.lock()
        .expect("log")
        .iter()
        .filter(|(method, _)| method == "Post")
        .map(|(_, url)| url.clone())
        .collect()
}

fn serving(genesis: &str) -> impl Fn(&HttpRequest) -> Result<HttpResponse, ChainError> {
    let genesis = genesis.to_string();
    move |request: &HttpRequest| {
        if request.url.ends_with("/api/v1/status") {
            Ok(response(200, &status_body()))
        } else if request.url.ends_with("/api/v1/shards") {
            Ok(response(200, &shards_body(&genesis)))
        } else {
            Ok(response(404, "{}"))
        }
    }
}

#[tokio::test]
async fn a_cached_entry_for_another_genesis_is_refused_without_posting() {
    let (client, log) = client(serving(&"cd".repeat(32)));
    let directory = tempfile::tempdir().expect("cache");
    std::fs::write(
        directory.path().join("op.json"),
        format!(
            r#"{{"term":"Nil","deploy_id":"deadbeef","body":"{{}}","node":"http://seed:40403","scheme":"domainV1","genesis_hash":"{}"}}"#,
            "ab".repeat(32)
        ),
    )
    .expect("cache entry");

    let error = client
        .deploy_term_cached("Nil", "op", directory.path())
        .await
        .expect_err("cross-domain cache entry");
    assert!(
        matches!(error, ChainError::GenesisMismatch { .. }),
        "{error:?}"
    );
    assert!(posts(&log).is_empty(), "no signed deploy may be posted");
}

#[tokio::test]
async fn an_unknown_deploy_status_is_not_retried_by_posting_again() {
    let base = serving(&"ab".repeat(32));
    let (client, log) = client(move |request: &HttpRequest| {
        if request.url.contains("/deploy-status/") {
            Ok(response(503, "status unavailable"))
        } else {
            base(request)
        }
    });
    let directory = tempfile::tempdir().expect("cache");
    std::fs::write(
        directory.path().join("op.json"),
        format!(
            r#"{{"term":"Nil","deploy_id":"deadbeef","body":"{{}}","node":"http://seed:40403","scheme":"domainV1","genesis_hash":"{}"}}"#,
            "ab".repeat(32)
        ),
    )
    .expect("cache entry");

    let error = client
        .deploy_term_cached("Nil", "op", directory.path())
        .await
        .expect_err("unknown outcome");
    assert!(matches!(error, ChainError::Transport(_)), "{error:?}");
    assert!(
        posts(&log).is_empty(),
        "an unknown outcome must not submit a second deploy"
    );
}
