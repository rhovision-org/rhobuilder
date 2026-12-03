//! Requirement traceability: acceptance criteria, component arms, tests and model claims.
//!
//! The report checks references, not meaning. A mapping is authored, never inferred; an
//! unmapped requirement is `incomplete`, and a dangling or ambiguous reference is
//! `broken`.

use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

use serde_json::{json, Value};
use thiserror::Error;

use crate::design::{self, Design};

pub const TRACE_SCHEMA: &str = "rhobuilder.trace/v1";

#[derive(Debug, Error)]
pub enum TraceError {
    #[error("cannot read {path}: {source}")]
    Io {
        path: String,
        source: std::io::Error,
    },
    #[error("invalid design: {0}")]
    Design(String),
    #[error("invalid {path}: {error}")]
    Json { path: String, error: String },
}

fn component_arms(design: &Design) -> BTreeMap<String, Vec<String>> {
    design
        .components
        .iter()
        .map(|component| (component.id.clone(), component.arms.clone()))
        .collect()
}

fn arm_index(components: &BTreeMap<String, Vec<String>>) -> BTreeMap<String, Vec<String>> {
    let mut index: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for (component, arms) in components {
        for arm in arms {
            index
                .entry(arm.clone())
                .or_default()
                .push(component.clone());
        }
    }
    index
}

/// Resolve an acceptance arm reference to a fully qualified arm, or `None`.
fn resolve_arm(
    reference: &str,
    components: &BTreeMap<String, Vec<String>>,
    index: &BTreeMap<String, Vec<String>>,
) -> Option<String> {
    match reference.split_once('.') {
        Some((component, arm)) => components
            .get(component)
            .is_some_and(|arms| arms.iter().any(|item| item == arm))
            .then(|| format!("{component}.{arm}")),
        None => match index.get(reference) {
            Some(owners) if owners.len() == 1 => Some(format!("{}.{reference}", owners[0])),
            _ => None,
        },
    }
}

/// Fully qualified arm id -> requirement ids that cover it.
pub fn arm_acceptance(design: &Design) -> BTreeMap<String, Vec<String>> {
    let components = component_arms(design);
    let index = arm_index(&components);
    let mut mapped: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
    for acceptance in &design.acceptance {
        for reference in &acceptance.arms {
            if let Some(arm) = resolve_arm(reference, &components, &index) {
                mapped.entry(arm).or_default().insert(acceptance.id.clone());
            }
        }
        for component in &design.components {
            for spec in &component.arm_specs {
                if spec.acceptance.contains(&acceptance.id) {
                    mapped
                        .entry(format!("{}.{}", component.id, spec.id))
                        .or_default()
                        .insert(acceptance.id.clone());
                }
            }
        }
    }
    mapped
        .into_iter()
        .map(|(arm, ids)| (arm, ids.into_iter().collect()))
        .collect()
}

/// Component id -> requirement ids that name it, directly or through an arm.
pub fn component_acceptance(design: &Design) -> BTreeMap<String, Vec<String>> {
    let components = component_arms(design);
    let index = arm_index(&components);
    let mut mapped: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
    for acceptance in &design.acceptance {
        for component in &acceptance.components {
            if components.contains_key(component) {
                mapped
                    .entry(component.clone())
                    .or_default()
                    .insert(acceptance.id.clone());
            }
        }
        for reference in &acceptance.arms {
            if let Some(arm) = resolve_arm(reference, &components, &index) {
                if let Some((component, _)) = arm.split_once('.') {
                    mapped
                        .entry(component.to_string())
                        .or_default()
                        .insert(acceptance.id.clone());
                }
            }
        }
    }
    mapped
        .into_iter()
        .map(|(component, ids)| (component, ids.into_iter().collect()))
        .collect()
}

fn read_json(path: &Path) -> Result<Option<Value>, TraceError> {
    if !path.is_file() {
        return Ok(None);
    }
    let text = std::fs::read_to_string(path).map_err(|source| TraceError::Io {
        path: path.display().to_string(),
        source,
    })?;
    let value = serde_json::from_str(&text).map_err(|error| TraceError::Json {
        path: path.display().to_string(),
        error: error.to_string(),
    })?;
    Ok(Some(value))
}

/// Produce a `rhobuilder.trace/v1` report. `strict` only changes the CLI exit code; the
/// report itself always names the gap.
pub fn report(project: &Path, strict: bool) -> Result<Value, TraceError> {
    let design = design::load(&project.join("design.json"))
        .map_err(|error| TraceError::Design(error.to_string()))?;
    let flows = read_json(&project.join("spec/flows/core.yaml"))?;
    let register = read_json(&project.join("audit/registers/arms.yaml"))?;
    let components = component_arms(&design);
    let index = arm_index(&components);

    let mut requirement_ids = BTreeSet::new();
    let mut duplicate_ids = Vec::new();
    let mut dangling = Vec::new();
    let mut requirements = Vec::new();
    for acceptance in &design.acceptance {
        if !acceptance.id.trim().is_empty() && !requirement_ids.insert(acceptance.id.clone()) {
            duplicate_ids.push(acceptance.id.clone());
        }
        let mut resolved_components = BTreeSet::new();
        let mut resolved_arms = BTreeSet::new();
        for component in &acceptance.components {
            if components.contains_key(component) {
                resolved_components.insert(component.clone());
            } else {
                dangling.push(json!({
                    "requirement": acceptance.id,
                    "ref": component,
                    "kind": "component",
                    "detail": "component is not declared",
                }));
            }
        }
        for reference in &acceptance.arms {
            if let Some(arm) = resolve_arm(reference, &components, &index) {
                resolved_arms.insert(arm);
            } else {
                dangling.push(json!({
                    "requirement": acceptance.id,
                    "ref": reference,
                    "kind": "arm",
                    "detail": "arm is unknown or ambiguous; qualify it as component.arm",
                }));
            }
        }
        let waiver = acceptance.waiver.as_ref().map(|waiver| {
            json!({
                "reason": waiver.reason,
                "approvedBy": waiver.approved_by,
                "approvedAt": waiver.approved_at,
                "scope": waiver.scope,
                "valid": !waiver.reason.trim().is_empty()
                    && !waiver.approved_by.trim().is_empty()
                    && !waiver.approved_at.trim().is_empty(),
            })
        });
        let covered = waiver
            .as_ref()
            .and_then(|value| value.get("valid"))
            .and_then(Value::as_bool)
            .unwrap_or(false)
            || !resolved_components.is_empty()
            || !resolved_arms.is_empty();
        requirements.push(json!({
            "id": acceptance.id,
            "components": resolved_components,
            "arms": resolved_arms,
            "tests": acceptance.tests,
            "covered": covered,
            "waiver": waiver,
        }));
    }

    let mut arms = Vec::new();
    for component in &design.components {
        for arm in &component.arms {
            let qualified = format!("{}.{arm}", component.id);
            let mapped = design
                .acceptance
                .iter()
                .filter(|acceptance| {
                    acceptance.arms.iter().any(|reference| {
                        resolve_arm(reference, &components, &index).as_deref()
                            == Some(qualified.as_str())
                    }) || component
                        .arm_specs
                        .iter()
                        .any(|spec| spec.id == *arm && spec.acceptance.contains(&acceptance.id))
                })
                .collect::<Vec<_>>();
            let acceptance_ids = mapped
                .iter()
                .map(|acceptance| acceptance.id.clone())
                .collect::<Vec<_>>();
            let mut tests = mapped
                .iter()
                .flat_map(|acceptance| acceptance.tests.clone())
                .collect::<Vec<_>>();
            if let Some(spec) = component.arm_specs.iter().find(|spec| spec.id == *arm) {
                if let Some(test) = &spec.refusal_test {
                    tests.push(test.clone());
                }
                if let Some(test) = &spec.idempotency_test {
                    tests.push(test.clone());
                }
            }
            tests.sort();
            tests.dedup();
            let lean_status = flows
                .as_ref()
                .and_then(|flows| flows.get("components"))
                .and_then(Value::as_array)
                .and_then(|items| {
                    items.iter().find(|item| {
                        item.get("id").and_then(Value::as_str) == Some(component.id.as_str())
                    })
                })
                .and_then(|item| item.get("lean_status"))
                .and_then(Value::as_str)
                .map(str::to_string)
                .unwrap_or_else(|| {
                    component
                        .lean_status
                        .clone()
                        .unwrap_or_else(|| "owed".to_string())
                });
            arms.push(json!({
                "id": qualified,
                "component": component.id,
                "acceptance": acceptance_ids,
                "tests": tests,
                "leanStatus": lean_status,
                "lean": component.lean,
                "covered": !acceptance_ids.is_empty(),
            }));
        }
    }

    let unmapped_requirements = requirements
        .iter()
        .filter(|item| item.get("covered").and_then(Value::as_bool) != Some(true))
        .filter_map(|item| item.get("id").and_then(Value::as_str))
        .map(str::to_string)
        .collect::<Vec<_>>();
    let unmapped_arms = arms
        .iter()
        .filter(|item| item.get("covered").and_then(Value::as_bool) != Some(true))
        .filter_map(|item| item.get("id").and_then(Value::as_str))
        .map(str::to_string)
        .collect::<Vec<_>>();
    let invalid_waivers = requirements
        .iter()
        .filter_map(|item| item.get("waiver"))
        .filter(|waiver| !waiver.is_null())
        .filter(|waiver| waiver.get("valid").and_then(Value::as_bool) != Some(true))
        .count();
    let broken = !dangling.is_empty() || !duplicate_ids.is_empty() || invalid_waivers > 0;
    let incomplete =
        !unmapped_requirements.is_empty() || !unmapped_arms.is_empty() || flows.is_none();
    let status = if broken {
        "broken"
    } else if incomplete {
        "incomplete"
    } else {
        "complete"
    };
    let counts = json!({
        "requirements": requirements.len(),
        "arms": arms.len(),
        "coveredRequirements": requirements.len() - unmapped_requirements.len(),
        "coveredArms": arms.len() - unmapped_arms.len(),
    });
    let mut document = json!({
        "schema": TRACE_SCHEMA,
        "ok": status == "complete",
        "status": status,
        "strict": strict,
        "requirements": requirements,
        "arms": arms,
        "unmappedRequirements": unmapped_requirements,
        "unmappedArms": unmapped_arms,
        "danglingRefs": dangling,
        "duplicateIds": duplicate_ids,
        "flows": {"present": flows.is_some()},
        "register": {"present": register.is_some()},
        "counts": counts,
    });
    document["digest"] = Value::String(crate::provenance::sha256(
        &serde_json::to_vec(&json!({
            "requirements": document.get("requirements"),
            "arms": document.get("arms"),
            "status": status,
            "danglingRefs": document.get("danglingRefs"),
            "duplicateIds": document.get("duplicateIds"),
        }))
        .unwrap_or_default(),
    ));
    Ok(document)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn design(value: Value) -> Design {
        serde_json::from_value(value).expect("design")
    }

    #[test]
    fn a_complete_mapping_is_complete() {
        let value = design(json!({
            "schema": "rhobuilder.design/v1",
            "app": {"name": "Demo", "slug": "demo", "summary": "demo", "networks": ["devnet"]},
            "uniqueValue": "unique",
            "components": [{"id": "panel", "tag": "new", "kind": "custom",
                "whyUnique": "unique", "noRegisteredAlternative": ["rsure.claim"],
                "arms": ["vote"], "armSpecs": [{"id": "vote", "acceptance": ["a1"]}]}],
            "acceptance": [{"id": "a1", "given": "g", "when": "w", "then": "t",
                "arms": ["panel.vote"], "tests": ["suite:vote"]}]
        }));
        let project = tempfile::tempdir().expect("project");
        std::fs::write(
            project.path().join("design.json"),
            serde_json::to_string(&value).expect("json"),
        )
        .expect("design");
        let flows = project.path().join("spec/flows");
        std::fs::create_dir_all(&flows).expect("flows");
        std::fs::write(
            flows.join("core.yaml"),
            json!({"components": [{"id": "panel", "lean_status": "owed"}]}).to_string(),
        )
        .expect("flows");
        let complete = report(project.path(), true).expect("report");
        assert_eq!(complete["status"], "complete", "{complete:?}");
        assert_eq!(complete["counts"]["coveredArms"], 1);
    }

    #[test]
    fn an_unmapped_arm_is_incomplete_and_a_dangling_ref_is_broken() {
        let value = design(json!({
            "schema": "rhobuilder.design/v1",
            "app": {"name": "Demo", "slug": "demo", "summary": "demo", "networks": ["devnet"]},
            "uniqueValue": "unique",
            "components": [{"id": "panel", "tag": "new", "kind": "custom",
                "whyUnique": "unique", "noRegisteredAlternative": ["rsure.claim"],
                "arms": ["vote"]}],
            "acceptance": [{"id": "a1", "given": "g", "when": "w", "then": "t"}]
        }));
        let project = tempfile::tempdir().expect("project");
        std::fs::write(
            project.path().join("design.json"),
            serde_json::to_string(&value).expect("json"),
        )
        .expect("design");
        let flows = project.path().join("spec/flows");
        std::fs::create_dir_all(&flows).expect("flows");
        std::fs::write(flows.join("core.yaml"), "{}").expect("flows");
        let incomplete = report(project.path(), false).expect("report");
        assert_eq!(incomplete["status"], "incomplete");
        assert_eq!(incomplete["unmappedArms"][0], "panel.vote");

        let mut value = design(json!({
            "schema": "rhobuilder.design/v1",
            "app": {"name": "Demo", "slug": "demo", "summary": "demo", "networks": ["devnet"]},
            "uniqueValue": "unique",
            "components": [{"id": "panel", "tag": "new", "kind": "custom",
                "whyUnique": "unique", "noRegisteredAlternative": ["rsure.claim"],
                "arms": ["vote"]}],
            "acceptance": [{"id": "a1", "given": "g", "when": "w", "then": "t",
                "arms": ["panel.missing"]}]
        }));
        value.components[0].arms.clear();
        std::fs::write(
            project.path().join("design.json"),
            serde_json::to_string(&value).expect("json"),
        )
        .expect("design");
        let broken = report(project.path(), false).expect("report");
        assert_eq!(broken["status"], "broken", "{broken:?}");
    }
}
