//! Compiled-in project stages.
//!
//! The stage definitions are Rust constants; the shipped `stages.toml` is a readable
//! copy. Editing the file cannot weaken a gate. `stage check` evaluates the fixed
//! requirement vocabulary through the same modules the other commands use.

use std::path::Path;

use serde_json::{json, Value};
use thiserror::Error;

pub const STAGE_SCHEMA: &str = "rhobuilder.stage-evidence/v1";

#[derive(Debug, Clone, Copy)]
pub struct StageDefinition {
    pub name: &'static str,
    pub order: u32,
    pub label: &'static str,
    pub requirements: &'static [&'static str],
    pub waivers: &'static str,
}

pub const STAGES: &[StageDefinition] = &[
    StageDefinition {
        name: "concept",
        order: 10,
        label: "Concept",
        requirements: &[
            "design.valid",
            "reuse.pass",
            "acceptance.present",
            "review.concept.current",
        ],
        waivers: "allowed",
    },
    StageDefinition {
        name: "demo",
        order: 20,
        label: "Demo",
        requirements: &[
            "design.valid",
            "reuse.pass",
            "acceptance.present",
            "provenance.verified",
            "demo.labeled",
            "trace.not_broken",
        ],
        waivers: "allowed",
    },
    StageDefinition {
        name: "mvp",
        order: 30,
        label: "MVP",
        requirements: &[
            "design.valid",
            "reuse.pass",
            "acceptance.present",
            "provenance.verified",
            "trace.complete",
            "gates.static.recorded",
            "formal.obligations.current",
            "tests.recorded",
            "review.mvp.current",
        ],
        waivers: "allowed",
    },
    StageDefinition {
        name: "release",
        order: 40,
        label: "Release",
        requirements: &[
            "design.valid",
            "reuse.pass",
            "acceptance.present",
            "provenance.strict",
            "trace.complete",
            "trace.tests.complete",
            "gates.full.recorded",
            "formal.obligations.strict",
            "tests.recorded",
            "review.release.current",
        ],
        waivers: "forbidden",
    },
];

#[derive(Debug, Error)]
pub enum StageError {
    #[error("unknown stage {0}; expected concept, demo, mvp or release")]
    Unknown(String),
    #[error("cannot read {path}: {source}")]
    Io {
        path: String,
        source: std::io::Error,
    },
    #[error("invalid {path}: {error}")]
    Json { path: String, error: String },
}

pub fn definitions() -> &'static [StageDefinition] {
    STAGES
}

pub fn find(name: &str) -> Option<&'static StageDefinition> {
    STAGES.iter().find(|stage| stage.name == name)
}

pub fn evidence(project: &Path) -> Result<Option<Value>, StageError> {
    let path = project.join("evidence").join("stage.json");
    if !path.is_file() {
        return Ok(None);
    }
    let text = std::fs::read_to_string(&path).map_err(|source| StageError::Io {
        path: path.display().to_string(),
        source,
    })?;
    let value = serde_json::from_str(&text).map_err(|error| StageError::Json {
        path: path.display().to_string(),
        error: error.to_string(),
    })?;
    Ok(Some(value))
}

fn is_pass(status: &str) -> bool {
    matches!(status, "pass" | "current" | "verified" | "complete" | "ok")
}

fn is_failure(status: &str) -> bool {
    matches!(
        status,
        "fail" | "refuse" | "refused" | "broken" | "mismatch"
    )
}

/// Evaluate a stage from observed checks. The caller supplies each check with an `id`
/// from the fixed requirement vocabulary.
pub fn evaluate(stage: &StageDefinition, checks: Vec<Value>, subject: Value) -> Value {
    let observed = checks
        .iter()
        .filter_map(|check| {
            Some((
                check.get("id").and_then(Value::as_str)?.to_string(),
                check.clone(),
            ))
        })
        .collect::<std::collections::BTreeMap<_, _>>();
    let mut missing = Vec::new();
    let mut failed = Vec::new();
    let mut incomplete = Vec::new();
    let mut requirements = Vec::new();
    for id in stage.requirements {
        match observed.get(*id) {
            None => {
                missing.push((*id).to_string());
                requirements.push(json!({"id": id, "status": "missing"}));
            }
            Some(check) => {
                let status = check
                    .get("status")
                    .and_then(Value::as_str)
                    .unwrap_or("not_checked");
                if is_failure(status) {
                    failed.push((*id).to_string());
                } else if !is_pass(status) {
                    incomplete.push((*id).to_string());
                }
                let mut requirement = check.clone();
                requirement["status"] = Value::String(status.to_string());
                requirements.push(requirement);
            }
        }
    }
    let status = if !failed.is_empty() {
        "fail"
    } else if !missing.is_empty() || !incomplete.is_empty() {
        "incomplete"
    } else {
        "pass"
    };
    let mut document = json!({
        "schema": STAGE_SCHEMA,
        "stage": stage.name,
        "stageOrder": stage.order,
        "label": stage.label,
        "status": status,
        "ok": status == "pass",
        "requirements": requirements,
        "missing": missing,
        "incomplete": incomplete,
        "failed": failed,
        "waivers": stage.waivers,
        "config": "builtin",
        "subject": subject,
    });
    document["digest"] = Value::String(crate::provenance::sha256(
        &serde_json::to_vec(&json!({
            "stage": stage.name,
            "status": status,
            "requirements": document.get("requirements"),
            "subject": document.get("subject"),
        }))
        .unwrap_or_default(),
    ));
    document
}

pub fn check(project: &Path, name: &str) -> Result<Option<Value>, StageError> {
    let stage = find(name).ok_or_else(|| StageError::Unknown(name.to_string()))?;
    let existing = evidence(project)?;
    Ok(existing.filter(|value| value.get("stage").and_then(Value::as_str) == Some(stage.name)))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn checks(statuses: &[(&str, &str)]) -> Vec<Value> {
        statuses
            .iter()
            .map(|(id, status)| json!({"id": id, "status": status}))
            .collect()
    }

    #[test]
    fn a_complete_mvp_passes_and_missing_evidence_is_incomplete() {
        let stage = find("mvp").expect("mvp");
        let all = stage
            .requirements
            .iter()
            .map(|id| (*id, "pass"))
            .collect::<Vec<_>>();
        let report = evaluate(stage, checks(&all), json!({}));
        assert_eq!(report["status"], "pass", "{report:?}");

        let partial = checks(&[("design.valid", "pass")]);
        let report = evaluate(stage, partial, json!({}));
        assert_eq!(report["status"], "incomplete");
        assert!(report["missing"]
            .as_array()
            .is_some_and(|items| !items.is_empty()));
    }

    #[test]
    fn a_failure_refuses_even_when_other_checks_pass() {
        let stage = find("mvp").expect("mvp");
        let mut all = stage
            .requirements
            .iter()
            .map(|id| (*id, "pass"))
            .collect::<Vec<_>>();
        all[0].1 = "fail";
        let report = evaluate(stage, checks(&all), json!({}));
        assert_eq!(report["status"], "fail");
        assert_eq!(report["ok"], false);
    }

    #[test]
    fn an_unknown_stage_is_refused() {
        assert!(find("production").is_none());
    }
}
