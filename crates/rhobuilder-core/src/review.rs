//! Hash-bound review records.
//!
//! A review record aggregates the checks a reviewer is expected to read and binds them to
//! the subject hashes they describe. Editing any subject makes the record `stale`; a stale
//! record is not a pass. Author/reviewer metadata is recorded but self-attested: it is
//! never treated as proof of independent review.

use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

use serde_json::{json, Value};
use thiserror::Error;

use crate::provenance;

pub const REVIEW_SCHEMA: &str = "rhobuilder.review/v1";
pub const REVIEW_CHECK_SCHEMA: &str = "rhobuilder.review-check/v1";

#[derive(Debug, Error)]
pub enum ReviewError {
    #[error("cannot read {path}: {source}")]
    Io {
        path: String,
        source: std::io::Error,
    },
    #[error("invalid {path}: {error}")]
    Json { path: String, error: String },
    #[error("no review record at {0}")]
    Missing(String),
}

fn read_json(path: &Path) -> Result<Option<Value>, ReviewError> {
    if !path.is_file() {
        return Ok(None);
    }
    let text = std::fs::read_to_string(path).map_err(|source| ReviewError::Io {
        path: path.display().to_string(),
        source,
    })?;
    let value = serde_json::from_str(&text).map_err(|error| ReviewError::Json {
        path: path.display().to_string(),
        error: error.to_string(),
    })?;
    Ok(Some(value))
}

fn hash_optional(path: &Path) -> Result<Option<String>, ReviewError> {
    if !path.is_file() {
        return Ok(None);
    }
    let bytes = std::fs::read(path).map_err(|source| ReviewError::Io {
        path: path.display().to_string(),
        source,
    })?;
    Ok(Some(provenance::sha256(&bytes)))
}

fn hash_evidence_dir(project: &Path) -> Result<Option<String>, ReviewError> {
    let directory = project.join("evidence").join("checks");
    if !directory.is_dir() {
        return Ok(None);
    }
    let mut files = BTreeMap::new();
    let entries = std::fs::read_dir(&directory).map_err(|source| ReviewError::Io {
        path: directory.display().to_string(),
        source,
    })?;
    for entry in entries.filter_map(Result::ok) {
        let path = entry.path();
        if path.extension().and_then(|ext| ext.to_str()) != Some("json") {
            continue;
        }
        let name = path
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("?")
            .to_string();
        let bytes = std::fs::read(&path).map_err(|source| ReviewError::Io {
            path: path.display().to_string(),
            source,
        })?;
        files.insert(name, bytes);
    }
    if files.is_empty() {
        return Ok(None);
    }
    Ok(Some(crate::formal::tree_hash(&files)))
}

/// The current hashes a review record binds to.
pub fn subject(project: &Path) -> Result<Value, ReviewError> {
    let base = provenance::subject_hashes(project).map_err(|error| ReviewError::Json {
        path: project.display().to_string(),
        error: error.to_string(),
    })?;
    let provenance_record = read_json(&project.join("provenance.json"))?;
    Ok(json!({
        "designSha256": base.get("designSha256"),
        "reuseReportSha256": base.get("reuseReportSha256"),
        "manifestSha256": base.get("manifestSha256"),
        "flowsSha256": hash_optional(&project.join("spec/flows/core.yaml"))?,
        "armsSha256": hash_optional(&project.join("audit/registers/arms.yaml"))?,
        "checkEvidenceSha256": hash_evidence_dir(project)?,
        "provenanceDigest": provenance_record
            .as_ref()
            .and_then(|value| value.get("digest"))
            .and_then(Value::as_str),
        "filesDigest": provenance_record
            .as_ref()
            .and_then(|value| value.get("filesDigest"))
            .and_then(Value::as_str),
    }))
}

fn required(scope: &str) -> &'static [&'static str] {
    match scope {
        "concept" => &["design", "reuse", "acceptance"],
        "release" => &[
            "design",
            "reuse",
            "acceptance",
            "provenance",
            "trace",
            "trace.tests",
            "gates.full",
            "formal.strict",
            "tests",
        ],
        _ => &[
            "design",
            "reuse",
            "acceptance",
            "provenance",
            "trace",
            "gates.static",
            "formal",
            "tests",
        ],
    }
}

fn is_failure(status: &str) -> bool {
    matches!(
        status,
        "fail" | "refuse" | "refused" | "broken" | "mismatch"
    )
}

fn is_pass(status: &str, scope: &str) -> bool {
    match status {
        "pass" | "verified" | "complete" | "proved-model" | "proved-conformance" | "current"
        | "ok" => true,
        "owed" => scope != "release",
        _ => false,
    }
}

/// Build a review record. The caller supplies the observed checks; this function binds
/// them to the subject and derives the verdict. It does not write anything.
pub fn record(
    project: &Path,
    scope: &str,
    checks: Vec<Value>,
    author: &str,
    reviewer: &str,
    model: Option<&str>,
) -> Result<Value, ReviewError> {
    let mut warnings = Vec::new();
    if author.trim().is_empty() || author == "unknown" {
        warnings.push(
            "author is unknown; the record does not identify who produced the subject".to_string(),
        );
    }
    if reviewer.trim().is_empty() || reviewer == "unknown" {
        warnings
            .push("reviewer is unknown; a record is not proof of independent review".to_string());
    }
    if !author.trim().is_empty() && author == reviewer {
        warnings.push("author and reviewer are the same actor".to_string());
    }
    let by_id = checks
        .iter()
        .filter_map(|check| {
            Some((
                check.get("id").and_then(Value::as_str)?.to_string(),
                check.clone(),
            ))
        })
        .collect::<BTreeMap<_, _>>();
    let required = required(scope);
    let mut missing = Vec::new();
    let mut incomplete = Vec::new();
    let mut failed = Vec::new();
    for id in required {
        match by_id.get(*id) {
            None => missing.push((*id).to_string()),
            Some(check) => {
                let status = check
                    .get("status")
                    .and_then(Value::as_str)
                    .unwrap_or("not_checked");
                if is_failure(status) {
                    failed.push((*id).to_string());
                } else if !is_pass(status, scope) {
                    incomplete.push((*id).to_string());
                }
            }
        }
    }
    let verdict = if !failed.is_empty() {
        "refuse"
    } else if !missing.is_empty() || !incomplete.is_empty() {
        "incomplete"
    } else {
        "pass"
    };
    let findings = checks
        .iter()
        .filter_map(|check| {
            let status = check.get("status").and_then(Value::as_str)?;
            if !is_failure(status) && status != "stale" {
                return None;
            }
            Some(json!({
                "id": check.get("id").and_then(Value::as_str).unwrap_or("?"),
                "severity": if is_failure(status) { "high" } else { "medium" },
                "status": status,
                "detail": check.get("detail").and_then(Value::as_str).unwrap_or(""),
            }))
        })
        .collect::<Vec<_>>();
    let subject = subject(project)?;
    let scope_ids = required
        .iter()
        .map(|id| (*id).to_string())
        .collect::<BTreeSet<_>>();
    let mut document = json!({
        "schema": REVIEW_SCHEMA,
        "scope": scope,
        "ok": verdict == "pass",
        "verdict": verdict,
        "subject": subject,
        "author": {"id": author, "attested": "self"},
        "reviewer": {"id": reviewer, "attested": "self"},
        "model": model,
        "checks": checks,
        "required": scope_ids,
        "missing": missing,
        "incomplete": incomplete,
        "failed": failed,
        "findings": findings,
        "warnings": warnings,
    });
    document["digest"] = Value::String(provenance::sha256(
        &serde_json::to_vec(&json!({
            "scope": document.get("scope"),
            "subject": document.get("subject"),
            "checks": document.get("checks"),
            "author": document.get("author"),
            "reviewer": document.get("reviewer"),
            "verdict": document.get("verdict"),
        }))
        .unwrap_or_default(),
    ));
    Ok(document)
}

/// Recompute the subject and report staleness. It does not re-run the checks.
pub fn verify(project: &Path, strict: bool) -> Result<Value, ReviewError> {
    let path = project.join("evidence").join("review.json");
    let record =
        read_json(&path)?.ok_or_else(|| ReviewError::Missing(path.display().to_string()))?;
    let recorded = record.get("subject").cloned().unwrap_or(Value::Null);
    let current = subject(project)?;
    let mut changed = Vec::new();
    if let (Some(recorded), Some(current)) = (recorded.as_object(), current.as_object()) {
        for (key, value) in current {
            if recorded.get(key) != Some(value) {
                changed.push(key.clone());
            }
        }
    }
    let stale = !changed.is_empty();
    let verdict = record
        .get("verdict")
        .and_then(Value::as_str)
        .unwrap_or("incomplete");
    let actors_distinct = record
        .get("author")
        .and_then(|value| value.get("id"))
        .and_then(Value::as_str)
        .zip(
            record
                .get("reviewer")
                .and_then(|value| value.get("id"))
                .and_then(Value::as_str),
        )
        .is_some_and(|(author, reviewer)| {
            !author.trim().is_empty()
                && !reviewer.trim().is_empty()
                && author != "unknown"
                && reviewer != "unknown"
                && author != reviewer
        });
    let strict_failed = strict && (!actors_distinct || verdict != "pass");
    let ok = !stale && verdict == "pass" && !strict_failed;
    Ok(json!({
        "schema": REVIEW_CHECK_SCHEMA,
        "ok": ok,
        "stale": stale,
        "changed": changed,
        "verdict": verdict,
        "strict": strict,
        "strictFailed": strict_failed,
        "actorsDistinct": actors_distinct,
        "record": record,
    }))
}

/// Read the stored record and report its staleness.
pub fn show(project: &Path) -> Result<Value, ReviewError> {
    verify(project, false)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn project() -> tempfile::TempDir {
        let project = tempfile::tempdir().expect("project");
        std::fs::write(
            project.path().join("design.json"),
            json!({"schema": "rhobuilder.design/v1", "app": {"slug": "demo"}}).to_string(),
        )
        .expect("design");
        project
    }

    #[test]
    fn a_stale_record_is_not_a_pass() {
        let project = project();
        let checks = vec![
            json!({"id": "design", "status": "pass", "detail": "ok"}),
            json!({"id": "reuse", "status": "pass", "detail": "ok"}),
            json!({"id": "acceptance", "status": "pass", "detail": "ok"}),
        ];
        let record = record(
            project.path(),
            "concept",
            checks,
            "author",
            "reviewer",
            None,
        )
        .expect("record");
        assert_eq!(record["verdict"], "pass");
        std::fs::create_dir_all(project.path().join("evidence")).expect("evidence");
        std::fs::write(
            project.path().join("evidence/review.json"),
            serde_json::to_vec_pretty(&record).expect("json"),
        )
        .expect("write");
        let current = verify(project.path(), false).expect("verify");
        assert_eq!(current["ok"], true, "{current:?}");
        std::fs::write(
            project.path().join("design.json"),
            json!({"schema": "rhobuilder.design/v1", "app": {"slug": "changed"}}).to_string(),
        )
        .expect("edit");
        let stale = verify(project.path(), false).expect("verify");
        assert_eq!(stale["stale"], true);
        assert_eq!(stale["ok"], false);
        assert!(stale["changed"]
            .as_array()
            .is_some_and(|items| items.iter().any(|item| item == "designSha256")));
    }

    #[test]
    fn a_failing_check_refuses_and_missing_evidence_is_incomplete() {
        let project = project();
        let checks = vec![
            json!({"id": "design", "status": "fail", "detail": "bad"}),
            json!({"id": "reuse", "status": "pass", "detail": "ok"}),
            json!({"id": "acceptance", "status": "pass", "detail": "ok"}),
        ];
        let refused = record(
            project.path(),
            "concept",
            checks,
            "author",
            "reviewer",
            None,
        )
        .expect("record");
        assert_eq!(refused["verdict"], "refuse");
        let checks = vec![json!({"id": "design", "status": "pass", "detail": "ok"})];
        let incomplete = record(
            project.path(),
            "concept",
            checks,
            "author",
            "reviewer",
            None,
        )
        .expect("record");
        assert_eq!(incomplete["verdict"], "incomplete");
    }

    #[test]
    fn strict_requires_distinct_actors() {
        let project = project();
        let checks = vec![
            json!({"id": "design", "status": "pass", "detail": "ok"}),
            json!({"id": "reuse", "status": "pass", "detail": "ok"}),
            json!({"id": "acceptance", "status": "pass", "detail": "ok"}),
        ];
        let record =
            record(project.path(), "concept", checks, "same", "same", None).expect("record");
        std::fs::create_dir_all(project.path().join("evidence")).expect("evidence");
        std::fs::write(
            project.path().join("evidence/review.json"),
            serde_json::to_vec_pretty(&record).expect("json"),
        )
        .expect("write");
        let strict = verify(project.path(), true).expect("verify");
        assert_eq!(strict["ok"], false);
        assert_eq!(strict["strictFailed"], true);
    }
}
