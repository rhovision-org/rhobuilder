//! Faucet transport tests against a local mock node. No live network or key is touched.

#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

use std::io::{Read, Write};
use std::net::TcpListener;

use rhobuilder_chain::funding::{faucet_drip, FundingError};

fn mock_node(status: u16, body: &'static str) -> String {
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
            let response = format!(
                "HTTP/1.1 {status} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                body.len()
            );
            let _ = stream.write_all(response.as_bytes());
        }
    });
    format!("http://{address}")
}

#[tokio::test]
// @access:C-FAUCET-OK
async fn faucet_drip_parses_an_accepted_drip() {
    let node = mock_node(200, r#"{"deployId":"d-1","amount":30000000}"#);
    let value = faucet_drip(&node, "/api/faucet", "1111test")
        .await
        .expect("accepted drip");
    assert_eq!(value["deployId"], "d-1");
    assert_eq!(value["amount"], 30_000_000);
}

#[allow(non_snake_case)]
#[tokio::test]
// @access:C-FAUCET-429
async fn faucet_drip_maps_429_to_RateLimited() {
    let node = mock_node(429, r#"{"error":"slow down"}"#);
    let error = faucet_drip(&node, "/api/faucet", "1111test")
        .await
        .expect_err("rate limited");
    assert!(matches!(error, FundingError::RateLimited));
}

#[allow(non_snake_case)]
#[tokio::test]
// @access:C-FAUCET-500
async fn faucet_drip_maps_a_refusal_to_FaucetRefused() {
    let node = mock_node(500, r#"{"error":"faucet empty"}"#);
    let error = faucet_drip(&node, "/api/faucet", "1111test")
        .await
        .expect_err("refused");
    match error {
        FundingError::FaucetRefused { address, detail } => {
            assert_eq!(address, "1111test");
            assert!(detail.contains("500"), "{detail}");
        }
        other => panic!("expected FaucetRefused, got {other:?}"),
    }
}

#[allow(non_snake_case)]
#[tokio::test]
// @access:C-FAUCET-JSON
async fn faucet_drip_refuses_non_JSON() {
    let node = mock_node(200, "not json");
    let error = faucet_drip(&node, "/api/faucet", "1111test")
        .await
        .expect_err("non-JSON");
    match error {
        FundingError::FaucetRefused { detail, .. } => {
            assert!(detail.contains("non-JSON"), "{detail}");
        }
        other => panic!("expected FaucetRefused, got {other:?}"),
    }
}
