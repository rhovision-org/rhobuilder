//! End-to-end checks for the provenance spine and recorded gate evidence.

#![allow(clippy::panic, clippy::unwrap_used, clippy::expect_used)]

use std::path::{Path, PathBuf};
use std::process::{Command, Output};

fn repo_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("..").join("..")
}

fn app_path(temp: &tempfile::TempDir) -> String {
    temp.path().join("app").to_string_lossy().into_owned()
}

fn run(arguments: &[&str]) -> Output {
    Command::new(env!("CARGO_BIN_EXE_rhobuilder"))
        .args(arguments)
        .output()
        .unwrap_or_else(|error| panic!("rhobuilder {arguments:?}: {error}"))
}

fn run_with_stdin(arguments: &[&str], input: &str) -> Output {
    use std::io::Write;
    use std::process::Stdio;

    let mut child = Command::new(env!("CARGO_BIN_EXE_rhobuilder"))
        .args(arguments)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap_or_else(|error| panic!("rhobuilder {arguments:?}: {error}"));
    child
        .stdin
        .as_mut()
        .unwrap_or_else(|| panic!("stdin"))
        .write_all(input.as_bytes())
        .unwrap_or_else(|error| panic!("stdin {arguments:?}: {error}"));
    child
        .wait_with_output()
        .unwrap_or_else(|error| panic!("rhobuilder {arguments:?}: {error}"))
}

fn scaffold(temp: &tempfile::TempDir) {
    scaffold_design(temp, "payments-ledger");
}

fn scaffold_design(temp: &tempfile::TempDir, design_name: &str) {
    let repo = repo_root();
    let app = app_path(temp);
    let design = repo.join(format!("fixtures/designs/{design_name}.json"));
    let registry = repo.join("registry");
    let templates = repo.join("templates/dapp");
    let output = run(&[
        "new",
        &app,
        "--design",
        &design.to_string_lossy(),
        "--template",
        "headless",
        "--apply",
        "--force",
        "--json",
        "--registry",
        &registry.to_string_lossy(),
        "--templates",
        &templates.to_string_lossy(),
    ]);
    assert!(
        output.status.success(),
        "scaffold failed: {}",
        String::from_utf8_lossy(&output.stderr)
    );
}

fn verify(app: &str, extra: &[&str]) -> Output {
    let mut arguments = vec!["provenance", "verify", "--project", app, "--json"];
    arguments.extend_from_slice(extra);
    run(&arguments)
}

#[test]
fn provenance_distinguishes_origin_drift_from_implementation_edits() {
    let temp = tempfile::tempdir().unwrap_or_else(|_| panic!("tempdir"));
    scaffold(&temp);
    let app = app_path(&temp);

    let clean = verify(&app, &[]);
    assert!(
        clean.status.success(),
        "clean verify failed: {}",
        String::from_utf8_lossy(&clean.stdout)
    );

    let design = temp.path().join("app/design.json");
    let original = std::fs::read_to_string(&design).unwrap_or_else(|_| panic!("design"));
    std::fs::write(&design, format!("{original} ")).unwrap_or_else(|_| panic!("tamper"));
    let protected = verify(&app, &[]);
    assert_eq!(protected.status.code(), Some(1));
    assert!(String::from_utf8_lossy(&protected.stdout).contains("design.json"));
    std::fs::write(&design, original).unwrap_or_else(|_| panic!("restore"));

    let contract = temp.path().join("app/contracts/src/00_root.rho");
    let original = std::fs::read_to_string(&contract).unwrap_or_else(|_| panic!("contract"));
    std::fs::write(&contract, format!("{original}\n// implementation edit\n"))
        .unwrap_or_else(|_| panic!("edit"));
    let generated = verify(&app, &[]);
    assert!(generated.status.success());
    assert!(String::from_utf8_lossy(&generated.stdout).contains("modified"));
    let strict = verify(&app, &["--strict-baseline"]);
    assert_eq!(strict.status.code(), Some(1));
    std::fs::write(&contract, original).unwrap_or_else(|_| panic!("restore"));
}

#[test]
fn recorded_evidence_is_current_and_goes_stale_with_the_design() {
    let temp = tempfile::tempdir().unwrap_or_else(|_| panic!("tempdir"));
    scaffold(&temp);
    let app = app_path(&temp);
    std::fs::write(
        temp.path().join("app/Makefile"),
        "check:\n\t@echo evidence-ok\n",
    )
    .unwrap_or_else(|_| panic!("makefile"));

    let check = run(&[
        "check",
        "--project",
        &app,
        "--profile",
        "static",
        "--record",
        "--json",
    ]);
    assert!(
        check.status.success(),
        "check failed: {}",
        String::from_utf8_lossy(&check.stdout)
    );
    let evidence_path = temp.path().join("app/evidence/checks/static.json");
    assert!(evidence_path.is_file());
    let evidence: serde_json::Value =
        serde_json::from_slice(&std::fs::read(&evidence_path).unwrap_or_else(|_| panic!("read")))
            .unwrap_or_else(|_| panic!("json"));
    assert_eq!(evidence["status"], "pass");
    assert_eq!(evidence["provenance"]["status"], "verified");

    let status = run(&["project", "status", "--project", &app, "--json"]);
    let status_json: serde_json::Value =
        serde_json::from_slice(&status.stdout).unwrap_or_else(|_| panic!("status json"));
    assert_eq!(status_json["evidence"]["latest"]["current"], true);
    assert_eq!(status_json["evidence"]["latest"]["status"], "pass");

    let design = temp.path().join("app/design.json");
    let original = std::fs::read_to_string(&design).unwrap_or_else(|_| panic!("design"));
    std::fs::write(&design, format!("{original} ")).unwrap_or_else(|_| panic!("edit"));
    let status = run(&["project", "status", "--project", &app, "--json"]);
    let status_json: serde_json::Value =
        serde_json::from_slice(&status.stdout).unwrap_or_else(|_| panic!("status json"));
    assert_eq!(status_json["evidence"]["latest"]["status"], "stale");
    assert_eq!(status_json["provenance"]["status"], "mismatch");
    std::fs::write(&design, original).unwrap_or_else(|_| panic!("restore"));
}

#[test]
fn trace_is_complete_for_booking_and_incomplete_after_unmapping() {
    let temp = tempfile::tempdir().unwrap_or_else(|_| panic!("tempdir"));
    scaffold_design(&temp, "booking");
    let app = app_path(&temp);
    let complete = run(&["trace", "--project", &app, "--strict", "--json"]);
    assert!(
        complete.status.success(),
        "trace failed: {}",
        String::from_utf8_lossy(&complete.stdout)
    );
    let report: serde_json::Value =
        serde_json::from_slice(&complete.stdout).unwrap_or_else(|_| panic!("trace json"));
    assert_eq!(report["status"], "complete");
    assert_eq!(report["counts"]["coveredArms"], 2);

    let design_path = temp.path().join("app/design.json");
    let mut design: serde_json::Value =
        serde_json::from_slice(&std::fs::read(&design_path).unwrap_or_else(|_| panic!("design")))
            .unwrap_or_else(|_| panic!("design json"));
    if let Some(acceptance) = design["acceptance"].as_array_mut() {
        for item in acceptance {
            item["arms"] = serde_json::json!([]);
            item["components"] = serde_json::json!([]);
        }
    }
    std::fs::write(
        &design_path,
        serde_json::to_vec_pretty(&design).unwrap_or_else(|_| panic!("json")),
    )
    .unwrap_or_else(|_| panic!("write"));
    let default = run(&["trace", "--project", &app, "--json"]);
    assert!(default.status.success());
    let report: serde_json::Value =
        serde_json::from_slice(&default.stdout).unwrap_or_else(|_| panic!("trace json"));
    assert_eq!(report["status"], "incomplete");
    let strict = run(&["trace", "--project", &app, "--strict", "--json"]);
    assert_eq!(strict.status.code(), Some(1));
}

#[test]
fn a_review_binds_to_evidence_and_goes_stale() {
    let temp = tempfile::tempdir().unwrap_or_else(|_| panic!("tempdir"));
    scaffold(&temp);
    let app = app_path(&temp);
    std::fs::write(
        temp.path().join("app/Makefile"),
        "check:\n\t@echo evidence-ok\n",
    )
    .unwrap_or_else(|_| panic!("makefile"));
    let check = run(&[
        "check",
        "--project",
        &app,
        "--profile",
        "static",
        "--record",
        "--json",
    ]);
    assert!(
        check.status.success(),
        "check failed: {}",
        String::from_utf8_lossy(&check.stdout)
    );
    std::fs::create_dir_all(temp.path().join("app/deployments")).unwrap_or_else(|_| panic!("dir"));
    std::fs::write(
        temp.path().join("app/deployments/suite-results.json"),
        r#"{"schema":"rhobuilder.suite-results/v1","results":[{"suite":"root","status":"pass"}]}"#,
    )
    .unwrap_or_else(|_| panic!("suites"));

    let registry = repo_root().join("registry");
    let record = run(&[
        "review",
        "record",
        "--project",
        &app,
        "--scope",
        "mvp",
        "--author",
        "author",
        "--reviewer",
        "reviewer",
        "--registry",
        &registry.to_string_lossy(),
        "--json",
    ]);
    assert!(
        record.status.success(),
        "review record failed: {}",
        String::from_utf8_lossy(&record.stdout)
    );
    let record_json: serde_json::Value =
        serde_json::from_slice(&record.stdout).unwrap_or_else(|_| panic!("review json"));
    assert_eq!(record_json["verdict"], "pass", "{record_json}");
    assert!(temp.path().join("app/evidence/review.json").is_file());

    let verify = run(&["review", "verify", "--project", &app, "--json"]);
    assert!(verify.status.success());

    let design = temp.path().join("app/design.json");
    let original = std::fs::read_to_string(&design).unwrap_or_else(|_| panic!("design"));
    std::fs::write(&design, format!("{original} ")).unwrap_or_else(|_| panic!("edit"));
    let stale = run(&["review", "verify", "--project", &app, "--json"]);
    assert_eq!(stale.status.code(), Some(1));
    let stale_json: serde_json::Value =
        serde_json::from_slice(&stale.stdout).unwrap_or_else(|_| panic!("stale json"));
    assert_eq!(stale_json["stale"], true);
    std::fs::write(&design, original).unwrap_or_else(|_| panic!("restore"));
}

#[test]
fn a_stage_requires_current_evidence_and_a_current_review() {
    let temp = tempfile::tempdir().unwrap_or_else(|_| panic!("tempdir"));
    scaffold(&temp);
    let app = app_path(&temp);
    std::fs::write(
        temp.path().join("app/Makefile"),
        "check:\n\t@echo evidence-ok\n",
    )
    .unwrap_or_else(|_| panic!("makefile"));
    let check = run(&[
        "check",
        "--project",
        &app,
        "--profile",
        "static",
        "--record",
        "--json",
    ]);
    assert!(check.status.success());
    std::fs::create_dir_all(temp.path().join("app/deployments")).unwrap_or_else(|_| panic!("dir"));
    std::fs::write(
        temp.path().join("app/deployments/suite-results.json"),
        r#"{"schema":"rhobuilder.suite-results/v1","results":[{"suite":"root","status":"pass"}]}"#,
    )
    .unwrap_or_else(|_| panic!("suites"));
    let registry = repo_root().join("registry");
    let review = run(&[
        "review",
        "record",
        "--project",
        &app,
        "--scope",
        "mvp",
        "--author",
        "author",
        "--reviewer",
        "reviewer",
        "--registry",
        &registry.to_string_lossy(),
        "--json",
    ]);
    assert!(review.status.success());
    let stage = run(&[
        "stage",
        "check",
        "--project",
        &app,
        "--stage",
        "mvp",
        "--record",
        "--registry",
        &registry.to_string_lossy(),
        "--json",
    ]);
    assert!(
        stage.status.success(),
        "stage failed: {}",
        String::from_utf8_lossy(&stage.stdout)
    );
    let stage_json: serde_json::Value =
        serde_json::from_slice(&stage.stdout).unwrap_or_else(|_| panic!("stage json"));
    assert_eq!(stage_json["status"], "pass");

    std::fs::remove_file(temp.path().join("app/evidence/review.json"))
        .unwrap_or_else(|_| panic!("remove review"));
    let missing = run(&[
        "stage",
        "check",
        "--project",
        &app,
        "--stage",
        "mvp",
        "--registry",
        &registry.to_string_lossy(),
        "--json",
    ]);
    assert_eq!(missing.status.code(), Some(1));
    let missing_json: serde_json::Value =
        serde_json::from_slice(&missing.stdout).unwrap_or_else(|_| panic!("stage json"));
    assert_eq!(missing_json["status"], "incomplete");
}

#[test]
fn a_project_without_provenance_is_not_a_pass() {
    let temp = tempfile::tempdir().unwrap_or_else(|_| panic!("tempdir"));
    scaffold(&temp);
    let app = app_path(&temp);
    std::fs::remove_file(temp.path().join("app/provenance.json"))
        .unwrap_or_else(|_| panic!("remove"));
    let output = verify(&app, &[]);
    assert_eq!(output.status.code(), Some(2));
    assert!(String::from_utf8_lossy(&output.stdout).contains("ProvenanceMissing"));
}

const KNOWN_ETH_ADDRESS: &str = "041e1eec23d118f0c4ffc814d4f415ac3ef3dcff";
const KNOWN_REV_ADDRESS: &str = "11112VYAt8rUGNRRZX3eJdgagaAhtWTK8Js7F7X5iqddMVqyDTtYau";

#[test]
fn wallet_address_derives_the_rev_address_without_a_key() {
    let input = format!("0x{KNOWN_ETH_ADDRESS}");
    let output = run(&["--json", "wallet", "address", "--eth", &input]);
    assert!(
        output.status.success(),
        "wallet address failed: {}",
        String::from_utf8_lossy(&output.stdout)
    );
    let value: serde_json::Value =
        serde_json::from_slice(&output.stdout).unwrap_or_else(|_| panic!("wallet address json"));
    assert_eq!(value["address"], KNOWN_REV_ADDRESS);
    assert_eq!(value["ethAddress"], KNOWN_ETH_ADDRESS);

    let bad = run(&["--json", "wallet", "address", "--eth", "0x1234"]);
    assert_eq!(bad.status.code(), Some(2));
    let bad_value: serde_json::Value =
        serde_json::from_slice(&bad.stdout).unwrap_or_else(|_| panic!("wallet address error json"));
    assert_eq!(bad_value["error"]["type"], "InvalidAddress");
}

#[test]
fn wallet_export_keystore_round_trips_without_plaintext() {
    let temp = tempfile::tempdir().unwrap_or_else(|_| panic!("tempdir"));
    let wallet = temp.path().join("wallet.json");
    let wallet_arg = wallet.to_string_lossy().into_owned();
    let created = run_with_stdin(
        &[
            "--json",
            "wallet",
            "create",
            "--out",
            &wallet_arg,
            "--password-stdin",
        ],
        "correct horse\n",
    );
    assert!(
        created.status.success(),
        "wallet create failed: {}",
        String::from_utf8_lossy(&created.stdout)
    );
    let created_value: serde_json::Value =
        serde_json::from_slice(&created.stdout).unwrap_or_else(|_| panic!("create json"));

    let exported = run_with_stdin(
        &[
            "--json",
            "wallet",
            "export-keystore",
            "--out",
            &wallet_arg,
            "--password-stdin",
        ],
        "correct horse\n",
    );
    assert!(
        exported.status.success(),
        "wallet export-keystore failed: {}",
        String::from_utf8_lossy(&exported.stdout)
    );
    let exported_text = String::from_utf8_lossy(&exported.stdout);
    assert!(!exported_text.contains("correct horse"));
    assert!(!exported_text.contains("\"secret\""));
    let exported_value: serde_json::Value =
        serde_json::from_slice(&exported.stdout).unwrap_or_else(|_| panic!("export json"));
    let document = exported_value["document"]
        .as_str()
        .unwrap_or_else(|| panic!("export document"));
    let keystore: serde_json::Value =
        serde_json::from_str(document).unwrap_or_else(|_| panic!("v3 json"));
    assert_eq!(keystore["version"], 3);
    assert_eq!(keystore["crypto"]["cipher"], "aes-128-ctr");
    assert_eq!(keystore["crypto"]["kdf"], "scrypt");

    let second = temp.path().join("second.json");
    let second_arg = second.to_string_lossy().into_owned();
    let body = serde_json::json!({
        "password": "correct horse",
        "keystore": keystore,
    })
    .to_string();
    let imported = run_with_stdin(
        &[
            "--json",
            "wallet",
            "import",
            "--out",
            &second_arg,
            "--stdin",
        ],
        &body,
    );
    assert!(
        imported.status.success(),
        "wallet import failed: {}",
        String::from_utf8_lossy(&imported.stdout)
    );
    let imported_value: serde_json::Value =
        serde_json::from_slice(&imported.stdout).unwrap_or_else(|_| panic!("import json"));
    assert_eq!(imported_value["address"], created_value["address"]);
}

#[test]
fn wallet_balance_address_mode_needs_an_address_or_a_password() {
    let registry = repo_root().join("registry");
    let registry_arg = registry.to_string_lossy().into_owned();
    let usage = run(&[
        "--json",
        "wallet",
        "balance",
        "--network",
        "testnet",
        "--registry",
        &registry_arg,
    ]);
    assert_eq!(usage.status.code(), Some(2));
    let usage_value: serde_json::Value =
        serde_json::from_slice(&usage.stdout).unwrap_or_else(|_| panic!("usage json"));
    assert_eq!(usage_value["error"]["type"], "Usage");

    let invalid = run(&[
        "--json",
        "wallet",
        "balance",
        "--network",
        "testnet",
        "--address",
        "not-a-rev-address",
        "--registry",
        &registry_arg,
    ]);
    assert_eq!(invalid.status.code(), Some(2));
    let invalid_value: serde_json::Value =
        serde_json::from_slice(&invalid.stdout).unwrap_or_else(|_| panic!("invalid json"));
    assert_eq!(invalid_value["error"]["type"], "InvalidAddress");
}

#[test]
fn wallet_fund_address_mode_refuses_devnet_without_touching_a_wallet() {
    let temp = tempfile::tempdir().unwrap_or_else(|_| panic!("tempdir"));
    let wallet = temp.path().join("wallet.json");
    let wallet_arg = wallet.to_string_lossy().into_owned();
    let registry = repo_root().join("registry");
    let registry_arg = registry.to_string_lossy().into_owned();
    let output = run(&[
        "--json",
        "wallet",
        "fund",
        "--network",
        "devnet",
        "--address",
        KNOWN_REV_ADDRESS,
        "--out",
        &wallet_arg,
        "--plan",
        "--registry",
        &registry_arg,
    ]);
    assert_eq!(output.status.code(), Some(2));
    let value: serde_json::Value =
        serde_json::from_slice(&output.stdout).unwrap_or_else(|_| panic!("fund json"));
    assert_eq!(value["error"]["type"], "DevnetAddressOnly");
    assert!(!wallet.exists());
}

#[test]
fn wallet_address_accepts_uppercase_0x_and_echoes_normalized_hex() {
    let input = format!("0X{KNOWN_ETH_ADDRESS}");
    let output = run(&["--json", "wallet", "address", "--eth", &input]);
    assert!(
        output.status.success(),
        "uppercase 0X failed: {}",
        String::from_utf8_lossy(&output.stdout)
    );
    let value: serde_json::Value =
        serde_json::from_slice(&output.stdout).unwrap_or_else(|_| panic!("address json"));
    assert_eq!(value["address"], KNOWN_REV_ADDRESS);
    assert_eq!(value["ethAddress"], KNOWN_ETH_ADDRESS);
}

#[test]
fn wallet_export_keystore_requires_password_stdin() {
    let temp = tempfile::tempdir().unwrap_or_else(|_| panic!("tempdir"));
    let wallet = temp.path().join("wallet.json");
    let wallet_arg = wallet.to_string_lossy().into_owned();
    let output = run(&["--json", "wallet", "export-keystore", "--out", &wallet_arg]);
    assert_eq!(output.status.code(), Some(2));
    let value: serde_json::Value =
        serde_json::from_slice(&output.stdout).unwrap_or_else(|_| panic!("export error json"));
    assert_eq!(value["error"]["type"], "Usage");
    assert_eq!(value["error"]["field"], "password-stdin");
}

#[test]
fn wallet_export_keystore_writes_an_owner_only_v3_file() {
    let temp = tempfile::tempdir().unwrap_or_else(|_| panic!("tempdir"));
    let wallet = temp.path().join("wallet.json");
    let wallet_arg = wallet.to_string_lossy().into_owned();
    let created = run_with_stdin(
        &[
            "--json",
            "wallet",
            "create",
            "--out",
            &wallet_arg,
            "--password-stdin",
        ],
        "correct horse\n",
    );
    assert!(
        created.status.success(),
        "wallet create failed: {}",
        String::from_utf8_lossy(&created.stdout)
    );
    let target = temp.path().join("deployer.keystore.json");
    let target_arg = target.to_string_lossy().into_owned();
    let exported = run_with_stdin(
        &[
            "--json",
            "wallet",
            "export-keystore",
            "--out",
            &wallet_arg,
            "--keystore-out",
            &target_arg,
            "--password-stdin",
        ],
        "correct horse\n",
    );
    assert!(
        exported.status.success(),
        "wallet export-keystore failed: {}",
        String::from_utf8_lossy(&exported.stdout)
    );
    let text = std::fs::read_to_string(&target).unwrap_or_else(|_| panic!("keystore file"));
    let keystore: serde_json::Value =
        serde_json::from_str(&text).unwrap_or_else(|_| panic!("keystore json"));
    assert_eq!(keystore["version"], 3);
    assert_eq!(keystore["crypto"]["cipher"], "aes-128-ctr");
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(
            std::fs::metadata(&target).unwrap().permissions().mode() & 0o777,
            0o600
        );
    }
}
