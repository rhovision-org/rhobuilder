//! Command-level access matrix: local devnet, gated testnet and refused mainnet.
//! A local mock node supplies the protocol; no live network, key or faucet is touched.

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::indexing_slicing
)]

use std::io::{Read, Write};
use std::net::TcpListener;
use std::path::Path;
use std::process::{Command, Output};

const REV_TEST_ADDRESS: &str = "11112VYAt8rUGNRRZX3eJdgagaAhtWTK8Js7F7X5iqddMVqyDTtYau";
const GENESIS: &str = "aa00000000000000000000000000000000000000000000000000000000000000";

fn run(registry: &Path, arguments: &[&str]) -> Output {
    Command::new(env!("CARGO_BIN_EXE_rhobuilder"))
        .arg("--json")
        .arg("--registry")
        .arg(registry)
        .args(arguments)
        .output()
        .unwrap_or_else(|error| panic!("rhobuilder {arguments:?}: {error}"))
}

fn json(output: &Output) -> serde_json::Value {
    serde_json::from_slice(&output.stdout).unwrap_or_else(|error| {
        panic!(
            "stdout is not JSON ({error}): {} / {}",
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        )
    })
}

fn mock_node() -> String {
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
    let address = listener.local_addr().expect("addr");
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(mut stream) = stream else { continue };
            let mut data = Vec::new();
            let mut buffer = [0u8; 2048];
            let mut end = None;
            while end.is_none() {
                match stream.read(&mut buffer) {
                    Ok(0) => break,
                    Ok(read) => {
                        data.extend_from_slice(&buffer[..read]);
                        end = data
                            .windows(4)
                            .position(|window| window == b"\r\n\r\n")
                            .map(|index| index + 4);
                    }
                    Err(_) => break,
                }
            }
            let Some(end) = end else { continue };
            let head = String::from_utf8_lossy(&data[..end]).to_string();
            let path = head
                .lines()
                .next()
                .unwrap_or("")
                .split_whitespace()
                .nth(1)
                .unwrap_or("/")
                .to_string();
            let length = head
                .lines()
                .find_map(|line| {
                    let (name, value) = line.split_once(':')?;
                    name.eq_ignore_ascii_case("content-length")
                        .then(|| value.trim().parse::<usize>().ok())
                        .flatten()
                })
                .unwrap_or(0);
            while data.len().saturating_sub(end) < length {
                match stream.read(&mut buffer) {
                    Ok(0) | Err(_) => break,
                    Ok(read) => data.extend_from_slice(&buffer[..read]),
                }
            }
            let (status, body) = if path.contains("/api/v1/status") {
                (
                    200,
                    format!(
                        r#"{{"networkId":"testnet-mock","shardId":"/testnet","genesis":"{GENESIS}","degraded":"normal","acceptsDeploys":true,"latestBlockNumber":10,"version":{{"node":"mock (build)"}}}}"#
                    ),
                )
            } else if path.contains("/api/blocks/0/0") {
                (
                    200,
                    format!(r#"[{{"blockNumber":0,"blockHash":"{GENESIS}"}}]"#),
                )
            } else if path.contains("/api/faucet") {
                (200, r#"{"deployId":"d-1","amount":30000000}"#.to_string())
            } else {
                (404, "{}".to_string())
            };
            let response = format!(
                "HTTP/1.1 {status} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                body.len()
            );
            let _ = stream.write_all(response.as_bytes());
        }
    });
    format!("http://{address}")
}

fn registry_with(endpoint: &str, mainnet_endpoint: Option<&str>) -> tempfile::TempDir {
    let directory = tempfile::tempdir().expect("registry");
    let networks = directory.path().join("networks");
    std::fs::create_dir_all(&networks).expect("networks");
    std::fs::write(
        networks.join("testnet.json"),
        format!(
            r#"{{
  "schema": "rhobuilder.network/v1",
  "network": "testnet",
  "chain": "rholo",
  "networkId": "testnet-mock",
  "shardId": "/testnet",
  "genesisBlockHash": "{GENESIS}",
  "endpoint": "{endpoint}",
  "status": "live",
  "deploy": "gated",
  "faucet": {{ "path": "/api/faucet", "amount": 30000000 }},
  "phlo": {{ "price": 1, "limit": 8000000 }},
  "observed": {{}},
  "roots": {{}}
}}"#
        ),
    )
    .expect("testnet profile");
    std::fs::write(
        networks.join("mainnet.json"),
        format!(
            r#"{{
  "schema": "rhobuilder.network/v1",
  "network": "mainnet",
  "chain": "rholo",
  "networkId": null,
  "shardId": "/root",
  "genesisBlockHash": null,
  "endpoint": {},
  "status": "unavailable",
  "deploy": "refused",
  "faucet": null,
  "refuseReason": "no live rhovision rholo mainnet exists",
  "roots": {{}}
}}"#,
            mainnet_endpoint.map_or("null".to_string(), |value| format!("\"{value}\""))
        ),
    )
    .expect("mainnet profile");
    directory
}

fn listener() -> (TcpListener, String) {
    let listener = TcpListener::bind("127.0.0.1:0").expect("listener");
    listener
        .set_nonblocking(true)
        .expect("nonblocking listener");
    let address = listener.local_addr().expect("listener addr");
    (listener, format!("http://{address}"))
}

fn connection_count(listener: &TcpListener) -> usize {
    let mut count = 0;
    while listener.accept().is_ok() {
        count += 1;
    }
    count
}

#[allow(non_snake_case)]
#[test]
// @access:C-ERROR-COPY
fn InvalidAddress_and_DevnetAddressOnly_have_specific_hints() {
    let node = mock_node();
    let registry = registry_with(&node, None);
    let invalid = run(registry.path(), &["wallet", "address", "--eth", "0x1234"]);
    let value = json(&invalid);
    assert_eq!(value["error"]["type"], "InvalidAddress");
    assert_eq!(value["error"]["status"], "invalid_address");
    assert!(value["error"]["hint"]
        .as_str()
        .is_some_and(|hint| !hint.is_empty()));

    let devnet = run(
        registry.path(),
        &[
            "wallet",
            "fund",
            "--network",
            "devnet",
            "--address",
            REV_TEST_ADDRESS,
            "--plan",
        ],
    );
    let value = json(&devnet);
    assert_eq!(value["error"]["type"], "DevnetAddressOnly");
    assert_eq!(value["error"]["status"], "devnet_address_only");
    assert!(value["error"]["hint"]
        .as_str()
        .is_some_and(|hint| !hint.is_empty()));
}

#[test]
// @access:C-DEVNET-ADDR
fn devnet_address_only_funding_is_refused() {
    let node = mock_node();
    let registry = registry_with(&node, None);
    let output = run(
        registry.path(),
        &[
            "wallet",
            "fund",
            "--network",
            "devnet",
            "--address",
            REV_TEST_ADDRESS,
            "--plan",
            "--out",
            &registry.path().join("wallet.json").to_string_lossy(),
        ],
    );
    assert_eq!(output.status.code(), Some(2));
    assert_eq!(json(&output)["error"]["type"], "DevnetAddressOnly");
    assert!(
        !registry.path().join("wallet.json").exists(),
        "address-only devnet funding must not touch a wallet"
    );
}

#[test]
// @access:C-MAIN-PREHTTP
fn mainnet_deploy_plan_refuses_with_zero_connections() {
    let (mainnet_listener, mainnet_endpoint) = listener();
    let registry = registry_with(&mock_node(), Some(&mainnet_endpoint));
    let project = tempfile::tempdir().expect("project");
    let output = run(
        registry.path(),
        &[
            "deploy",
            "plan",
            "--project",
            &project.path().to_string_lossy(),
            "--network",
            "mainnet",
        ],
    );
    assert_eq!(output.status.code(), Some(2));
    assert_eq!(json(&output)["error"]["type"], "MainnetRefused");
    assert_eq!(
        connection_count(&mainnet_listener),
        0,
        "mainnet must be refused before any node connection"
    );
}

#[test]
// @access:N-MAIN-1
fn mainnet_is_refused_before_any_node_connection() {
    let (mainnet_listener, mainnet_endpoint) = listener();
    let registry = registry_with(&mock_node(), Some(&mainnet_endpoint));
    let output = run(registry.path(), &["chain", "probe", "--network", "mainnet"]);
    assert!(!output.status.success());
    assert_eq!(
        connection_count(&mainnet_listener),
        0,
        "a mainnet probe must not connect to the endpoint"
    );
}

#[test]
// @access:N-FAUCET-1
fn the_faucet_works_without_a_campaign_while_a_deploy_is_gated() {
    let node = mock_node();
    let registry = registry_with(&node, None);
    assert!(
        !registry.path().join("campaigns/testnet.json").exists(),
        "the fixture must not carry a campaign"
    );
    let plan = run(
        registry.path(),
        &[
            "wallet",
            "fund",
            "--network",
            "testnet",
            "--address",
            REV_TEST_ADDRESS,
            "--plan",
        ],
    );
    assert_eq!(plan.status.code(), Some(0));
    let confirmation = json(&plan)["confirmation"]
        .as_str()
        .expect("confirmation token")
        .to_string();
    let execute = run(
        registry.path(),
        &[
            "wallet",
            "fund",
            "--network",
            "testnet",
            "--address",
            REV_TEST_ADDRESS,
            "--execute",
            "--allow-live",
            "--confirm",
            &confirmation,
        ],
    );
    assert_eq!(
        execute.status.code(),
        Some(0),
        "{}",
        String::from_utf8_lossy(&execute.stdout)
    );
    assert_eq!(json(&execute)["deployId"], "d-1");

    let project = tempfile::tempdir().expect("project");
    let deploy = run(
        registry.path(),
        &[
            "deploy",
            "plan",
            "--project",
            &project.path().to_string_lossy(),
            "--network",
            "testnet",
        ],
    );
    assert_eq!(deploy.status.code(), Some(5));
    assert_eq!(json(&deploy)["error"]["type"], "StageGate");
}

#[test]
// @access:N-TEST-2
fn testnet_deploy_needs_a_stage_record_and_live_approval() {
    let node = mock_node();
    let registry = registry_with(&node, None);
    let project = tempfile::tempdir().expect("project");
    let plan = run(
        registry.path(),
        &[
            "deploy",
            "plan",
            "--project",
            &project.path().to_string_lossy(),
            "--network",
            "testnet",
        ],
    );
    assert_eq!(plan.status.code(), Some(5));
    assert_eq!(json(&plan)["error"]["type"], "StageGate");

    let execute = run(
        registry.path(),
        &[
            "wallet",
            "fund",
            "--network",
            "testnet",
            "--address",
            REV_TEST_ADDRESS,
            "--execute",
        ],
    );
    assert_eq!(execute.status.code(), Some(5));
    assert_eq!(json(&execute)["error"]["type"], "LiveExecutionGated");
}

#[test]
// @access:C-MATRIX
fn network_capability_matrix_matches_devnet_local_only_testnet_gated_mainnet_refused() {
    let node = mock_node();
    let registry = registry_with(&node, None);

    let devnet = run(
        registry.path(),
        &[
            "wallet",
            "fund",
            "--network",
            "devnet",
            "--address",
            REV_TEST_ADDRESS,
            "--plan",
        ],
    );
    assert_eq!(json(&devnet)["error"]["type"], "DevnetAddressOnly");

    let testnet = run(
        registry.path(),
        &[
            "wallet",
            "fund",
            "--network",
            "testnet",
            "--address",
            REV_TEST_ADDRESS,
            "--plan",
        ],
    );
    assert_eq!(testnet.status.code(), Some(0), "{testnet:?}");
    let plan = json(&testnet);
    assert_eq!(plan["schema"], "rhobuilder.faucet-plan/v1", "{plan}");
    assert!(plan["confirmation"]
        .as_str()
        .is_some_and(|value| !value.is_empty()));

    let gated = run(
        registry.path(),
        &[
            "wallet",
            "fund",
            "--network",
            "testnet",
            "--address",
            REV_TEST_ADDRESS,
            "--execute",
        ],
    );
    assert_eq!(gated.status.code(), Some(5));
    assert_eq!(json(&gated)["error"]["type"], "LiveExecutionGated");

    let project = tempfile::tempdir().expect("project");
    let mainnet = run(
        registry.path(),
        &[
            "deploy",
            "plan",
            "--project",
            &project.path().to_string_lossy(),
            "--network",
            "mainnet",
        ],
    );
    assert_eq!(json(&mainnet)["error"]["type"], "MainnetRefused");
}
