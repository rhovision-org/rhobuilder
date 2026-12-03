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
