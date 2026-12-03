//! Deterministic origin records for generated projects.
//!
//! A `provenance.json` records what produced a project and the bytes it produced. The
//! record is evidence, not a signature: a writer with filesystem access can regenerate it.
//! `verify` therefore recomputes every hash instead of trusting the stored values.
//!
//! Tracked files have a role. `protected` files (the design, the reuse report, the app
//! manifest, the vendored Lean library and the gate scripts) are origin claims; a change
//! is a mismatch. `generated` files (contracts, flows, registers, app code) are the
//! scaffold baseline and are expected to change during implementation; a change is
//! reported as `modified` and only fails under `--strict-baseline`.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Component, Path, PathBuf};

use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use thiserror::Error;

use crate::contracts::PrimitiveInfo;
use crate::design::Design;
use crate::scaffold::{ScaffoldError, Template};

pub const PROVENANCE_SCHEMA: &str = "rhobuilder.provenance/v1";
pub const PROVENANCE_CHECK_SCHEMA: &str = "rhobuilder.provenance-check/v1";
pub const PROVENANCE_RECORD_SCHEMA: &str = "rhobuilder.provenance-record/v1";

const IGNORED_DIRS: &[&str] = &[
    ".git",
    ".lake",
    "target",
    "node_modules",
    "evidence",
    "deployments",
    "dist",
    "build",
    "book",
];

#[derive(Debug, Error)]
pub enum ProvenanceError {
    #[error("cannot read {path}: {source}")]
    Io {
        path: String,
        source: std::io::Error,
    },
    #[error("provenance.json is missing: {0}")]
    Missing(String),
    #[error("invalid provenance.json: {0}")]
    Json(String),
    #[error("provenance.json already exists: {0}")]
    Exists(String),
    #[error("unsafe path in provenance.json: {0}")]
    UnsafePath(String),
}

impl From<ProvenanceError> for ScaffoldError {
    fn from(error: ProvenanceError) -> Self {
        ScaffoldError::Provenance(error.to_string())
    }
}

/// Lowercase SHA-256 of a byte slice.
pub fn sha256(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    crate::hex(&hasher.finalize())
}

fn read_bytes(path: &Path) -> Result<Vec<u8>, ProvenanceError> {
    std::fs::read(path).map_err(|source| ProvenanceError::Io {
        path: path.display().to_string(),
        source,
    })
}

fn read_json(path: &Path) -> Option<Value> {
    let text = std::fs::read_to_string(path).ok()?;
    serde_json::from_str(&text).ok()
}

fn json_bytes(value: &Value) -> Vec<u8> {
    serde_json::to_vec(value).unwrap_or_default()
}

fn digest_of(value: &Value) -> String {
    sha256(&json_bytes(value))
}

fn safe_join(project: &Path, relative: &str) -> Result<PathBuf, ProvenanceError> {
    let path = Path::new(relative);
    if path.is_absolute()
        || path.components().any(|component| {
            matches!(
                component,
                Component::ParentDir | Component::RootDir | Component::Prefix(_)
            )
        })
    {
        return Err(ProvenanceError::UnsafePath(relative.to_string()));
    }
    Ok(project.join(path))
}

fn role_for(path: &str) -> &'static str {
    if path == "provenance.json" {
        return "self";
    }
    if matches!(
        path,
        "design.json"
            | "reuse-report.json"
            | ".rhobuilder.json"
            | "LICENSE"
            | "spec/lean/VENDORED.json"
    ) || path.starts_with("tools/")
        || path == "spec/lean/RhoApp.lean"
        || path.starts_with("spec/lean/RhoApp/")
    {
        "protected"
    } else {
        "generated"
    }
}

fn walk_files(
    root: &Path,
    directory: &Path,
    files: &mut BTreeMap<String, Vec<u8>>,
) -> Result<(), ProvenanceError> {
    let mut entries = std::fs::read_dir(directory)
        .map_err(|source| ProvenanceError::Io {
            path: directory.display().to_string(),
            source,
        })?
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .collect::<Vec<_>>();
    entries.sort();
    for entry in entries {
        let name = entry
            .file_name()
            .and_then(|value| value.to_str())
            .unwrap_or("");
        if entry.is_dir() {
            if IGNORED_DIRS.contains(&name) {
                continue;
            }
            walk_files(root, &entry, files)?;
            continue;
        }
        let relative = entry
            .strip_prefix(root)
            .map_err(|_| ProvenanceError::UnsafePath(entry.display().to_string()))?;
        let key = relative.to_string_lossy().replace('\\', "/");
        if key == "provenance.json" {
            continue;
        }
        files.insert(key, read_bytes(&entry)?);
    }
    Ok(())
}

/// Hash a directory tree (used for template inputs).
fn hash_dir(root: &Path) -> Result<(String, usize), ProvenanceError> {
    let mut files = BTreeMap::new();
    walk_files(root, root, &mut files)?;
    Ok((crate::formal::tree_hash(&files), files.len()))
}

/// The current hashes a gate-evidence or review record binds to.
pub fn subject_hashes(project: &Path) -> Result<Value, ProvenanceError> {
    let design = project.join("design.json");
    let reuse = project.join("reuse-report.json");
    let contracts = project.join(".rhobuilder-contracts.json");
    let manifest = project.join(".rhobuilder.json");
    let makefile = project.join("Makefile");
    let mut gate_files = BTreeMap::new();
    let tools = project.join("tools");
    if tools.is_dir() {
        let mut files = BTreeMap::new();
        walk_files(project, &tools, &mut files)?;
        for (path, bytes) in files {
            gate_files.insert(path, sha256(&bytes));
        }
    }
    Ok(json!({
        "designSha256": hash_if_present(&design)?,
        "reuseReportSha256": hash_if_present(&reuse)?,
        "contractsManifestSha256": hash_if_present(&contracts)?,
        "manifestSha256": hash_if_present(&manifest)?,
        "makefileSha256": hash_if_present(&makefile)?,
        "gateFiles": gate_files,
    }))
}

fn hash_if_present(path: &Path) -> Result<Option<String>, ProvenanceError> {
    if !path.is_file() {
        return Ok(None);
    }
    Ok(Some(sha256(&read_bytes(path)?)))
}

/// Build the provenance record for a scaffold file map. `files` must not contain
/// `provenance.json`; the caller inserts the returned document afterwards.
pub fn build(
    files: &BTreeMap<String, Vec<u8>>,
    template_root: &Path,
    design: &Design,
    template: Template,
    reuse: &Value,
    primitives: &BTreeMap<String, PrimitiveInfo>,
) -> Result<Value, ProvenanceError> {
    let tracked = files
        .iter()
        .filter(|(path, _)| path.as_str() != "provenance.json")
        .map(|(path, bytes)| {
            json!({
                "path": path,
                "sha256": sha256(bytes),
                "bytes": bytes.len(),
                "role": role_for(path),
            })
        })
        .collect::<Vec<_>>();
    let files_digest = crate::formal::tree_hash(
        &files
            .iter()
            .filter(|(path, _)| path.as_str() != "provenance.json")
            .map(|(path, bytes)| (path.clone(), bytes.clone()))
            .collect::<BTreeMap<_, _>>(),
    );
    let design_sha = files.get("design.json").map(|bytes| sha256(bytes));
    let reuse_sha = files.get("reuse-report.json").map(|bytes| sha256(bytes));
    let contracts_sha = files
        .get(".rhobuilder-contracts.json")
        .map(|bytes| sha256(bytes));
    let (template_sha, template_files) = hash_dir(template_root)?;
    let gates = files.get("tools/GATES.json").map(|bytes| {
        let manifest: Value = serde_json::from_slice(bytes).unwrap_or(Value::Null);
        json!({
            "manifestPath": "tools/GATES.json",
            "sourceManifestPath": "gates/GATES.json",
            "manifestSha256": sha256(bytes),
            "sourceCommit": manifest.get("sourceCommit").and_then(Value::as_str),
            "fileCount": manifest.get("files").and_then(Value::as_object).map_or(0, |map| map.len()),
        })
    });
    let registry = design
        .components
        .iter()
        .filter_map(|component| component.primitive.as_ref().map(|id| (component, id)))
        .map(|(component, id)| {
            let info = primitives.get(id);
            json!({
                "id": id,
                "component": component.id,
                "present": info.is_some(),
                "owner": info.map(|item| item.owner.as_str()),
                "pinnedCommit": info.map(|item| item.pinned_commit.as_str()),
                "originPath": info.and_then(|item| {
                    if item.pinned_commit.is_empty() {
                        None
                    } else {
                        Some(format!("install/{}/{}/ORIGIN.json", item.owner, item.pinned_commit))
                    }
                }),
                "originSha256": info.and_then(|item| item.origin_sha256.clone()),
            })
        })
        .collect::<Vec<_>>();
    let subject = json!({
        "app": design.app.slug,
        "template": template.name(),
        "designSchema": design.schema,
        "designSha256": design_sha,
        "reuseReportSha256": reuse_sha,
        "contractsManifestSha256": contracts_sha,
        "demo": design.demo == Some(true) || design.work_mode.as_deref() == Some("vibe"),
        "workMode": design.work_mode,
        "reuseVerdict": reuse.get("verdict").and_then(Value::as_str),
    });
    let inputs = json!({
        "template": {"name": template.name(), "treeSha256": template_sha, "fileCount": template_files},
        "gates": gates,
        "registry": {"primitives": registry},
        "actors": {"author": Value::Null, "attested": "self"},
    });
    let generator = json!({
        "name": crate::PRODUCT,
        "version": crate::VERSION,
        "sourceCommit": std::env::var("RHOBUILDER_SOURCE_COMMIT").unwrap_or_else(|_| "working-tree".to_string()),
    });
    let digest = digest_of(&json!({
        "schema": PROVENANCE_SCHEMA,
        "origin": "scaffold",
        "tracking": "baseline",
        "generator": generator,
        "subject": subject,
        "filesDigest": files_digest,
        "inputs": inputs,
    }));
    Ok(json!({
        "schema": PROVENANCE_SCHEMA,
        "origin": "scaffold",
        "tracking": "baseline",
        "generator": generator,
        "subject": subject,
        "files": tracked,
        "filesDigest": files_digest,
        "inputs": inputs,
        "digest": digest,
    }))
}

/// Recompute a project's provenance. `strict` requires the external inputs (template,
/// gate manifest, primitive origins) to be checked against `source_root`.
pub fn verify(
    project: &Path,
    strict: bool,
    source_root: Option<&Path>,
    strict_baseline: bool,
) -> Result<Value, ProvenanceError> {
    let path = project.join("provenance.json");
    if !path.is_file() {
        return Err(ProvenanceError::Missing(path.display().to_string()));
    }
    let document: Value =
        serde_json::from_str(&std::fs::read_to_string(&path).map_err(|source| {
            ProvenanceError::Io {
                path: path.display().to_string(),
                source,
            }
        })?)
        .map_err(|error| ProvenanceError::Json(error.to_string()))?;
    if document.get("schema").and_then(Value::as_str) != Some(PROVENANCE_SCHEMA) {
        return Err(ProvenanceError::Json(format!(
            "expected schema {PROVENANCE_SCHEMA}"
        )));
    }

    let mut tracked = BTreeSet::new();
    let mut missing = Vec::new();
    let mut mismatch = Vec::new();
    let mut modified = Vec::new();
    let entries = document
        .get("files")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    for entry in &entries {
        let Some(relative) = entry.get("path").and_then(Value::as_str) else {
            continue;
        };
        tracked.insert(relative.to_string());
        let expected = entry.get("sha256").and_then(Value::as_str).unwrap_or("");
        let role = entry
            .get("role")
            .and_then(Value::as_str)
            .unwrap_or("generated");
        let file = safe_join(project, relative)?;
        if !file.is_file() {
            missing.push(json!({"path": relative, "role": role}));
            continue;
        }
        let actual = sha256(&read_bytes(&file)?);
        if actual != expected {
            if role == "protected" {
                mismatch.push(
                    json!({"path": relative, "role": role, "expected": expected, "actual": actual}),
                );
            } else {
                modified.push(
                    json!({"path": relative, "role": role, "expected": expected, "actual": actual}),
                );
            }
        }
    }

    let mut untracked = Vec::new();
    let mut project_files = BTreeMap::new();
    walk_files(project, project, &mut project_files)?;
    for path in project_files.keys() {
        if !tracked.contains(path) && untracked.len() < 200 {
            untracked.push(path.clone());
        }
    }

    let subject = document.get("subject").cloned().unwrap_or(Value::Null);
    let current = subject_hashes(project)?;
    let mut subject_checks = Vec::new();
    for (field, key) in [
        ("designSha256", "designSha256"),
        ("reuseReportSha256", "reuseReportSha256"),
        ("contractsManifestSha256", "contractsManifestSha256"),
    ] {
        let expected = subject.get(field).and_then(Value::as_str);
        let actual = current.get(key).and_then(Value::as_str);
        if expected.is_none() && actual.is_none() {
            continue;
        }
        let status = if expected == actual { "ok" } else { "mismatch" };
        if status == "mismatch" {
            mismatch.push(
                json!({"path": field, "role": "subject", "expected": expected, "actual": actual}),
            );
        }
        subject_checks.push(
            json!({"field": field, "status": status, "expected": expected, "actual": actual}),
        );
    }

    let meta = read_json(&project.join(".rhobuilder.json"));
    let expected_demo = subject.get("demo").and_then(Value::as_bool);
    let actual_demo = meta
        .as_ref()
        .and_then(|value| value.get("demo"))
        .and_then(Value::as_bool);
    let demo_status = if expected_demo == actual_demo {
        "ok"
    } else {
        mismatch.push(json!({
            "path": ".rhobuilder.json",
            "role": "demo",
            "expected": expected_demo,
            "actual": actual_demo,
        }));
        "mismatch"
    };

    let external = external_check(&document, strict, source_root)?;
    let baseline_ok = modified.is_empty() || !strict_baseline;
    if strict_baseline && !modified.is_empty() {
        mismatch.push(
            json!({"path": "generated baseline", "role": "baseline", "count": modified.len()}),
        );
    }
    let status = if !mismatch.is_empty() {
        crate::status::MISMATCH
    } else if !missing.is_empty() {
        crate::status::MISSING
    } else if strict && external.get("status").and_then(Value::as_str) != Some("verified") {
        crate::status::INCOMPLETE
    } else {
        crate::status::VERIFIED
    };
    let ok = status == crate::status::VERIFIED && baseline_ok;
    Ok(json!({
        "schema": PROVENANCE_CHECK_SCHEMA,
        "ok": ok,
        "status": status,
        "strict": strict,
        "strictBaseline": strict_baseline,
        "project": project.display().to_string(),
        "files": {
            "tracked": entries.len(),
            "missing": missing,
            "mismatch": mismatch,
            "modified": modified,
            "untracked": untracked,
        },
        "subject": subject_checks,
        "demo": {"status": demo_status, "expected": expected_demo, "actual": actual_demo},
        "inputs": external,
        "digest": document.get("digest").and_then(Value::as_str),
    }))
}

fn external_check(
    document: &Value,
    strict: bool,
    source_root: Option<&Path>,
) -> Result<Value, ProvenanceError> {
    if !strict {
        return Ok(json!({"status": crate::status::NOT_CHECKED, "checks": []}));
    }
    let Some(root) = source_root else {
        return Ok(json!({
            "status": crate::status::INCOMPLETE,
            "checks": [{"id": "source_root", "status": "missing", "detail": "pass --source-root to re-check external inputs"}],
        }));
    };
    let inputs = document.get("inputs").cloned().unwrap_or(Value::Null);
    if inputs.is_null() {
        return Ok(json!({
            "status": crate::status::INCOMPLETE,
            "checks": [{"id": "inputs", "status": crate::status::NOT_CHECKED, "detail": "an adopted snapshot has no external inputs"}],
        }));
    }
    let mut checks = Vec::new();
    let mut failed = false;
    let mut incomplete = false;
    let mut checked = 0;

    let expected_template = inputs
        .get("template")
        .and_then(|value| value.get("treeSha256"))
        .and_then(Value::as_str);
    let template_root = root.join("templates").join("dapp");
    if let Some(expected) = expected_template {
        checked += 1;
        let (actual, _) = hash_dir(&template_root)?;
        let ok = actual == expected;
        failed |= !ok;
        checks.push(json!({"id": "template", "status": if ok { "ok" } else { "mismatch" }, "expected": expected, "actual": actual}));
    }

    let expected_gates = inputs
        .get("gates")
        .and_then(|value| value.get("manifestSha256"))
        .and_then(Value::as_str);
    if let Some(expected) = expected_gates {
        checked += 1;
        let path = root.join("gates").join("GATES.json");
        let actual = if path.is_file() {
            Some(sha256(&read_bytes(&path)?))
        } else {
            None
        };
        let ok = actual.as_deref() == Some(expected);
        failed |= !ok;
        checks.push(json!({"id": "gates", "status": if ok { "ok" } else { "mismatch" }, "expected": expected, "actual": actual}));
    }

    if let Some(primitives) = inputs
        .get("registry")
        .and_then(|value| value.get("primitives"))
        .and_then(Value::as_array)
    {
        for primitive in primitives {
            let Some(id) = primitive.get("id").and_then(Value::as_str) else {
                continue;
            };
            checked += 1;
            let expected = primitive.get("originSha256").and_then(Value::as_str);
            let Some(origin_path) = primitive.get("originPath").and_then(Value::as_str) else {
                incomplete = true;
                checks.push(json!({"id": id, "status": crate::status::NOT_CHECKED, "detail": "no pinned origin recorded"}));
                continue;
            };
            if expected.is_none() {
                incomplete = true;
                checks.push(json!({"id": id, "status": crate::status::NOT_CHECKED, "detail": "origin file was not present at scaffold time"}));
                continue;
            }
            let path = root.join("registry").join(origin_path);
            let actual = if path.is_file() {
                Some(sha256(&read_bytes(&path)?))
            } else {
                None
            };
            let ok = actual.as_deref() == expected;
            failed |= !ok;
            checks.push(json!({"id": id, "status": if ok { "ok" } else { "mismatch" }, "expected": expected, "actual": actual}));
        }
    }

    Ok(json!({
        "status": if failed {
            crate::status::MISMATCH
        } else if incomplete || checked == 0 {
            crate::status::INCOMPLETE
        } else {
            crate::status::VERIFIED
        },
        "checks": checks,
    }))
}

/// Write an honestly labelled snapshot for a project that was not scaffolded by this
/// binary. It is `adopted`/`snapshot`, never a scaffold claim.
pub fn record(project: &Path, force: bool) -> Result<Value, ProvenanceError> {
    let path = project.join("provenance.json");
    if path.exists() && !force {
        return Err(ProvenanceError::Exists(path.display().to_string()));
    }
    let mut files = BTreeMap::new();
    walk_files(project, project, &mut files)?;
    let tracked = files
        .iter()
        .map(|(path, bytes)| {
            json!({
                "path": path,
                "sha256": sha256(bytes),
                "bytes": bytes.len(),
                "role": role_for(path),
            })
        })
        .collect::<Vec<_>>();
    let files_digest = crate::formal::tree_hash(&files);
    let meta = read_json(&project.join(".rhobuilder.json"));
    let subject = json!({
        "app": meta.as_ref().and_then(|value| value.get("app")).and_then(|value| value.get("slug")).and_then(Value::as_str),
        "template": meta.as_ref().and_then(|value| value.get("template")).and_then(Value::as_str),
        "designSchema": meta.as_ref().and_then(|value| value.get("designSchema")).and_then(Value::as_str),
        "designSha256": files.get("design.json").map(|bytes| sha256(bytes)),
        "reuseReportSha256": files.get("reuse-report.json").map(|bytes| sha256(bytes)),
        "contractsManifestSha256": files.get(".rhobuilder-contracts.json").map(|bytes| sha256(bytes)),
        "demo": meta.as_ref().and_then(|value| value.get("demo")).and_then(Value::as_bool),
        "workMode": meta.as_ref().and_then(|value| value.get("workMode")).and_then(Value::as_str),
    });
    let generator = json!({
        "name": crate::PRODUCT,
        "version": crate::VERSION,
        "sourceCommit": std::env::var("RHOBUILDER_SOURCE_COMMIT").unwrap_or_else(|_| "working-tree".to_string()),
    });
    let digest = digest_of(&json!({
        "schema": PROVENANCE_SCHEMA,
        "origin": "adopted",
        "tracking": "snapshot",
        "generator": generator,
        "subject": subject,
        "filesDigest": files_digest,
        "inputs": Value::Null,
    }));
    let document = json!({
        "schema": PROVENANCE_SCHEMA,
        "origin": "adopted",
        "tracking": "snapshot",
        "generator": generator,
        "subject": subject,
        "files": tracked,
        "filesDigest": files_digest,
        "inputs": Value::Null,
        "digest": digest,
    });
    let bytes = serde_json::to_vec_pretty(&document)
        .map_err(|error| ProvenanceError::Json(error.to_string()))?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|source| ProvenanceError::Io {
            path: parent.display().to_string(),
            source,
        })?;
    }
    std::fs::write(&path, bytes).map_err(|source| ProvenanceError::Io {
        path: path.display().to_string(),
        source,
    })?;
    Ok(json!({
        "schema": PROVENANCE_RECORD_SCHEMA,
        "ok": true,
        "path": path.display().to_string(),
        "origin": "adopted",
        "tracking": "snapshot",
        "files": document.get("files").and_then(Value::as_array).map_or(0, Vec::len),
        "digest": document.get("digest").and_then(Value::as_str),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn design() -> Design {
        serde_json::from_value(json!({
            "schema": "rhobuilder.design/v1",
            "app": {"name": "Demo", "slug": "demo", "summary": "demo", "networks": ["devnet"]},
            "uniqueValue": "unique",
            "components": [{"id": "payments", "tag": "reuse", "primitive": "rcash.account-factory"}],
            "acceptance": [{"id": "a1", "given": "g", "when": "w", "then": "t"}]
        }))
        .unwrap_or_else(|_| panic!("design"))
    }

    fn template() -> tempfile::TempDir {
        let root = tempfile::tempdir().unwrap_or_else(|_| panic!("template"));
        std::fs::create_dir_all(root.path().join("common/tools"))
            .unwrap_or_else(|_| panic!("dirs"));
        std::fs::write(root.path().join("common/README.md"), "# demo\n")
            .unwrap_or_else(|_| panic!("readme"));
        std::fs::write(
            root.path().join("common/tools/GATES.json"),
            json!({"schema": "rhobuilder.gates/v1", "sourceCommit": "abc", "files": {"a.py": "x"}})
                .to_string(),
        )
        .unwrap_or_else(|_| panic!("gates"));
        root
    }

    fn scaffold_files() -> BTreeMap<String, Vec<u8>> {
        BTreeMap::from([
            (
                "design.json".to_string(),
                b"{\"schema\":\"rhobuilder.design/v1\"}".to_vec(),
            ),
            (
                "reuse-report.json".to_string(),
                b"{\"verdict\":\"pass\"}".to_vec(),
            ),
            (".rhobuilder.json".to_string(), b"{\"demo\":false}".to_vec()),
            ("tools/GATES.json".to_string(), b"{\"files\":{}}".to_vec()),
            (
                "contracts/src/00_root.rho".to_string(),
                b"new ret in { ret!(true) }".to_vec(),
            ),
        ])
    }

    #[test]
    fn build_is_deterministic_and_splits_roles() {
        let root = template();
        let files = scaffold_files();
        let primitives = BTreeMap::from([(
            "rcash.account-factory".to_string(),
            PrimitiveInfo {
                component: "component:account-factory".to_string(),
                owner: "r-cash".to_string(),
                resolve_arity: 3,
                pinned_commit: "abc".to_string(),
                origin_sha256: Some("def".to_string()),
            },
        )]);
        let first = build(
            &files,
            root.path(),
            &design(),
            Template::Headless,
            &json!({"verdict": "pass"}),
            &primitives,
        )
        .unwrap_or_else(|_| panic!("build"));
        let second = build(
            &files,
            root.path(),
            &design(),
            Template::Headless,
            &json!({"verdict": "pass"}),
            &primitives,
        )
        .unwrap_or_else(|_| panic!("build"));
        assert_eq!(first, second);
        assert_eq!(first["schema"], PROVENANCE_SCHEMA);
        let entries = first["files"].as_array().unwrap_or_else(|| panic!("files"));
        let roles: BTreeMap<_, _> = entries
            .iter()
            .filter_map(|entry| {
                Some((
                    entry.get("path").and_then(Value::as_str)?,
                    entry.get("role").and_then(Value::as_str)?,
                ))
            })
            .collect();
        assert_eq!(roles["design.json"], "protected");
        assert_eq!(roles["contracts/src/00_root.rho"], "generated");
        assert_eq!(
            first["inputs"]["registry"]["primitives"][0]["pinnedCommit"],
            "abc"
        );
    }

    #[test]
    fn verify_detects_protected_drift_but_tolerates_generated_edits() {
        let root = template();
        let target = tempfile::tempdir().unwrap_or_else(|_| panic!("target"));
        let files = scaffold_files();
        let provenance = build(
            &files,
            root.path(),
            &design(),
            Template::Headless,
            &json!({"verdict": "pass"}),
            &BTreeMap::new(),
        )
        .unwrap_or_else(|_| panic!("build"));
        for (path, bytes) in &files {
            let file = target.path().join(path);
            if let Some(parent) = file.parent() {
                std::fs::create_dir_all(parent).unwrap_or_else(|_| panic!("dirs"));
            }
            std::fs::write(&file, bytes).unwrap_or_else(|_| panic!("write"));
        }
        std::fs::write(
            target.path().join("provenance.json"),
            serde_json::to_vec_pretty(&provenance).unwrap_or_else(|_| panic!("json")),
        )
        .unwrap_or_else(|_| panic!("provenance"));
        assert_eq!(
            verify(target.path(), false, None, false).unwrap_or_else(|_| panic!("verify"))
                ["status"],
            "verified"
        );
        std::fs::write(
            target.path().join("contracts/src/00_root.rho"),
            b"new ret in { ret!(false) }",
        )
        .unwrap_or_else(|_| panic!("edit"));
        let report = verify(target.path(), false, None, false).unwrap_or_else(|_| panic!("verify"));
        assert_eq!(report["status"], "verified");
        assert_eq!(
            report["files"]["modified"].as_array().map_or(0, Vec::len),
            1
        );
        std::fs::write(target.path().join("design.json"), b"{}").unwrap_or_else(|_| panic!("edit"));
        assert_eq!(
            verify(target.path(), false, None, false).unwrap_or_else(|_| panic!("verify"))
                ["status"],
            "mismatch"
        );
    }

    #[test]
    fn a_missing_provenance_record_is_an_error() {
        let target = tempfile::tempdir().unwrap_or_else(|_| panic!("target"));
        assert!(matches!(
            verify(target.path(), false, None, false),
            Err(ProvenanceError::Missing(_))
        ));
    }

    #[test]
    fn a_snapshot_is_labelled_adopted() {
        let target = tempfile::tempdir().unwrap_or_else(|_| panic!("target"));
        std::fs::write(target.path().join("design.json"), b"{}")
            .unwrap_or_else(|_| panic!("design"));
        let report = record(target.path(), false).unwrap_or_else(|_| panic!("record"));
        assert_eq!(report["origin"], "adopted");
        assert_eq!(report["tracking"], "snapshot");
        let strict = verify(target.path(), true, None, false).unwrap_or_else(|_| panic!("verify"));
        assert_eq!(strict["status"], "incomplete");
        assert!(matches!(
            record(target.path(), false),
            Err(ProvenanceError::Exists(_))
        ));
    }
}
