//! Vendoring and checking the shared Lean `RhoApp` library.
//!
//! Generated apps vendor `spec/lean/RhoApp.lean` plus `spec/lean/RhoApp/**` and record a
//! deterministic tree hash in `spec/lean/VENDORED.json`. `check` recomputes the hash; it
//! never trusts the recorded value without reading the files.

use std::collections::BTreeMap;
use std::path::Path;

use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use crate::scaffold::ScaffoldError;

pub const VENDOR_SCHEMA: &str = "rhobuilder.lean-vendor/v1";

fn read_dir_sorted(path: &Path) -> Result<Vec<std::path::PathBuf>, ScaffoldError> {
    let mut entries = std::fs::read_dir(path)
        .map_err(|source| ScaffoldError::Io {
            path: path.display().to_string(),
            source,
        })?
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .collect::<Vec<_>>();
    entries.sort();
    Ok(entries)
}

fn collect_dir(
    base: &Path,
    prefix: &str,
    files: &mut BTreeMap<String, Vec<u8>>,
) -> Result<(), ScaffoldError> {
    walk_dir(base, base, prefix, files)
}

fn walk_dir(
    directory: &Path,
    base: &Path,
    prefix: &str,
    files: &mut BTreeMap<String, Vec<u8>>,
) -> Result<(), ScaffoldError> {
    for entry in read_dir_sorted(directory)? {
        if entry.is_dir() {
            walk_dir(&entry, base, prefix, files)?;
            continue;
        }
        let relative = entry
            .strip_prefix(base)
            .map_err(|_| ScaffoldError::MissingTemplate(entry.display().to_string()))?;
        let key = format!("{prefix}/{}", relative.to_string_lossy().replace('\\', "/"));
        let bytes = std::fs::read(&entry).map_err(|source| ScaffoldError::Io {
            path: entry.display().to_string(),
            source,
        })?;
        files.insert(key, bytes);
    }
    Ok(())
}

/// Collect the shared library in the same layout a generated app expects:
/// `spec/lean/RhoApp.lean` and `spec/lean/RhoApp/**`.
pub fn collect(source_root: &Path) -> Result<Option<BTreeMap<String, Vec<u8>>>, ScaffoldError> {
    let lean_root = source_root.join("formal").join("lean").join("RhoApp");
    if !lean_root.is_dir() {
        return Ok(None);
    }
    let mut files = BTreeMap::new();
    let root = lean_root.join("RhoApp.lean");
    if root.is_file() {
        let bytes = std::fs::read(&root).map_err(|source| ScaffoldError::Io {
            path: root.display().to_string(),
            source,
        })?;
        files.insert("spec/lean/RhoApp.lean".to_string(), bytes);
    }
    let modules = lean_root.join("RhoApp");
    if modules.is_dir() {
        collect_dir(&modules, "spec/lean/RhoApp", &mut files)?;
    }
    if files.is_empty() {
        Ok(None)
    } else {
        Ok(Some(files))
    }
}

pub fn tree_hash(files: &BTreeMap<String, Vec<u8>>) -> String {
    let mut hasher = Sha256::new();
    for (path, bytes) in files {
        hasher.update(path.as_bytes());
        hasher.update([0u8]);
        hasher.update(bytes);
        hasher.update([0u8]);
    }
    crate::hex(&hasher.finalize())
}

pub fn vendored_manifest(files: &BTreeMap<String, Vec<u8>>) -> Value {
    json!({
        "schema": VENDOR_SCHEMA,
        "version": env!("CARGO_PKG_VERSION"),
        "source": "rhobuilder",
        "sourceCommit": std::env::var("RHOBUILDER_SOURCE_COMMIT").unwrap_or_else(|_| "working-tree".to_string()),
        "treeSha256": tree_hash(files),
        "files": files.len(),
    })
}

/// Insert the vendored library and its manifest into a scaffold file map.
pub fn vendor_into(
    source_root: &Path,
    files: &mut BTreeMap<String, Vec<u8>>,
) -> Result<bool, ScaffoldError> {
    let Some(vendored) = collect(source_root)? else {
        return Ok(false);
    };
    let manifest = vendored_manifest(&vendored);
    let bytes = serde_json::to_vec_pretty(&manifest)
        .map_err(|error| ScaffoldError::Unresolved(error.to_string()))?;
    files.extend(vendored);
    files.insert("spec/lean/VENDORED.json".to_string(), bytes);
    Ok(true)
}

/// Recompute the hash from the files in the project.
pub fn check(project: &Path) -> Result<Value, ScaffoldError> {
    let manifest_path = project.join("spec").join("lean").join("VENDORED.json");
    let text = std::fs::read_to_string(&manifest_path).map_err(|source| ScaffoldError::Io {
        path: manifest_path.display().to_string(),
        source,
    })?;
    let manifest: Value = serde_json::from_str(&text)
        .map_err(|error| ScaffoldError::Unresolved(format!("invalid VENDORED.json: {error}")))?;
    let expected = manifest
        .get("treeSha256")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let mut files = BTreeMap::new();
    let root = project.join("spec").join("lean").join("RhoApp.lean");
    if root.is_file() {
        let bytes = std::fs::read(&root).map_err(|source| ScaffoldError::Io {
            path: root.display().to_string(),
            source,
        })?;
        files.insert("spec/lean/RhoApp.lean".to_string(), bytes);
    }
    let modules = project.join("spec").join("lean").join("RhoApp");
    if modules.is_dir() {
        collect_dir(&modules, "spec/lean/RhoApp", &mut files)?;
    }
    let actual = tree_hash(&files);
    Ok(json!({
        "schema": "rhobuilder.lean-vendor-check/v1",
        "ok": !expected.is_empty() && expected == actual,
        "expected": expected,
        "actual": actual,
        "files": files.len(),
    }))
}

/// Remove Lean line and nested block comments so a declaration in a comment cannot
/// satisfy an obligation.
fn strip_lean_comments(text: &str) -> String {
    let chars = text.chars().collect::<Vec<_>>();
    let mut out = String::with_capacity(text.len());
    let mut index = 0;
    let mut block = 0usize;
    let mut line = false;
    while index < chars.len() {
        let current = chars[index];
        let next = chars.get(index + 1).copied();
        if block > 0 {
            if current == '/' && next == Some('-') {
                block += 1;
                index += 2;
            } else if current == '-' && next == Some('/') {
                block -= 1;
                index += 2;
            } else {
                index += 1;
            }
        } else if line {
            if current == '\n' {
                line = false;
                out.push('\n');
            }
            index += 1;
        } else if current == '-' && next == Some('-') {
            line = true;
            index += 2;
        } else if current == '/' && next == Some('-') {
            block = 1;
            index += 2;
        } else {
            out.push(current);
            index += 1;
        }
    }
    out
}

/// Find a `theorem`/`lemma` declaration by name and return its normalised statement and
/// the first two body tokens. Comment-only matches never count.
fn lean_declaration(text: &str, name: &str) -> Option<(String, String)> {
    let mut offset = 0usize;
    for line in text.split_inclusive('\n') {
        let trimmed = line.trim_start();
        let (keyword, rest) = if let Some(rest) = trimmed.strip_prefix("theorem ") {
            ("theorem ", rest)
        } else if let Some(rest) = trimmed.strip_prefix("lemma ") {
            ("lemma ", rest)
        } else {
            offset += line.len();
            continue;
        };
        let candidate = rest
            .split(|ch: char| ch.is_whitespace() || matches!(ch, ':' | '('))
            .next()
            .unwrap_or("");
        if candidate != name {
            offset += line.len();
            continue;
        }
        let start = offset + (line.len() - trimmed.len()) + keyword.len() + name.len();
        let remainder = &text[start..];
        let body_marker = remainder.find(":=");
        let (statement_part, body_part) = match body_marker {
            Some(index) => (&remainder[..index], &remainder[index + 2..]),
            None => (remainder, ""),
        };
        let statement = statement_part
            .trim()
            .trim_start_matches(':')
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ");
        let body = body_part
            .split_whitespace()
            .take(2)
            .collect::<Vec<_>>()
            .join(" ");
        return Some((statement, body));
    }
    None
}

fn mentions_identifier(text: &str, identifier: &str) -> bool {
    text.split(|ch: char| !ch.is_ascii_alphanumeric() && ch != '_')
        .any(|word| word == identifier)
}

/// Refresh the vendored library from the rhobuilder checkout.
/// Check the per-app flow obligations and forbidden Lean escapes.
///
/// `owed` is a first-class status: the default gate accepts it and reports it; `strict`
/// fails on it. A non-`owed` component must name a theorem that exists in the app's Lean
/// tree. This is a model obligation check, never a Rholang refinement claim.
pub fn obligations(project: &Path, strict: bool) -> Result<Value, ScaffoldError> {
    let flows_path = project.join("spec").join("flows").join("core.yaml");
    let text = std::fs::read_to_string(&flows_path).map_err(|source| ScaffoldError::Io {
        path: flows_path.display().to_string(),
        source,
    })?;
    let flows: Value = serde_json::from_str(&text)
        .map_err(|error| ScaffoldError::Unresolved(format!("invalid flows JSON: {error}")))?;
    let mut obligations = Vec::new();
    let mut violations = Vec::new();
    let mut warnings = Vec::new();
    let mut named: Vec<(String, String, Vec<String>)> = Vec::new();
    if let Some(components) = flows.get("components").and_then(Value::as_array) {
        for component in components {
            let arms: Vec<String> = component
                .get("arms")
                .and_then(Value::as_array)
                .map(|items| {
                    items
                        .iter()
                        .filter_map(Value::as_str)
                        .map(str::to_string)
                        .collect()
                })
                .unwrap_or_default();
            if arms.is_empty() {
                continue;
            }
            let id = component
                .get("id")
                .and_then(Value::as_str)
                .unwrap_or("unknown");
            let status = component
                .get("lean_status")
                .and_then(Value::as_str)
                .unwrap_or("missing");
            let theorem = component.get("lean").and_then(Value::as_str).unwrap_or("");
            let predicates = component
                .get("lean_predicates")
                .and_then(Value::as_array)
                .map(|items| {
                    items
                        .iter()
                        .filter_map(Value::as_str)
                        .map(str::to_string)
                        .collect::<Vec<_>>()
                })
                .unwrap_or_default();
            if status == "missing" {
                violations.push(format!("{id}: mutating arms have no lean_status"));
            } else if status == "owed" {
                if strict {
                    violations.push(format!("{id}: strict mode rejects owed"));
                }
            } else if theorem.is_empty() {
                violations.push(format!("{id}: status {status} has no named theorem"));
            } else {
                named.push((id.to_string(), theorem.to_string(), predicates.clone()));
            }
            obligations.push(json!({
                "component": id,
                "arms": arms,
                "lean_status": status,
                "lean": theorem,
                "lean_predicates": predicates,
            }));
        }
    }

    let mut lean_files = 0;
    let mut lean_text = String::new();
    let lean_root = project.join("spec").join("lean");
    if lean_root.is_dir() {
        let mut stack = vec![lean_root];
        while let Some(directory) = stack.pop() {
            let entries = std::fs::read_dir(&directory).map_err(|source| ScaffoldError::Io {
                path: directory.display().to_string(),
                source,
            })?;
            for entry in entries.filter_map(Result::ok) {
                let path = entry.path();
                if path.is_dir() {
                    stack.push(path);
                    continue;
                }
                if path.extension().and_then(|ext| ext.to_str()) != Some("lean") {
                    continue;
                }
                lean_files += 1;
                let text = std::fs::read_to_string(&path).map_err(|source| ScaffoldError::Io {
                    path: path.display().to_string(),
                    source,
                })?;
                let stripped = strip_lean_comments(&text);
                for token in ["sorry", "admit", "axiom", "native_decide"] {
                    if stripped
                        .split(|ch: char| !ch.is_ascii_alphanumeric() && ch != '_')
                        .any(|word| word == token)
                    {
                        violations.push(format!(
                            "{}: forbidden Lean token {token}",
                            path.strip_prefix(project).unwrap_or(&path).display()
                        ));
                    }
                }
                lean_text.push_str(&stripped);
                lean_text.push('\n');
            }
        }
    }
    for (component, theorem, predicates) in named {
        let Some((statement, body)) = lean_declaration(&lean_text, &theorem) else {
            violations.push(format!(
                "{component}: named theorem {theorem} is not in spec/lean"
            ));
            continue;
        };
        if statement == "True" || body == "by trivial" {
            violations.push(format!(
                "{component}: theorem {theorem} is vacuous ({statement} / {body}); it cannot earn {component}'s status"
            ));
        }
        if predicates.is_empty() {
            let message = format!(
                "{component}: theorem {theorem} declares no lean_predicates; the checker cannot tie it to the model"
            );
            if strict {
                violations.push(message);
            } else {
                warnings.push(message);
            }
            continue;
        }
        if !predicates
            .iter()
            .any(|predicate| mentions_identifier(&statement, predicate))
        {
            let message = format!(
                "{component}: theorem {theorem} does not mention any declared predicate ({})",
                predicates.join(", ")
            );
            if strict {
                violations.push(message);
            } else {
                warnings.push(message);
            }
        }
    }

    Ok(json!({
        "schema": "rhobuilder.formal-obligations/v1",
        "ok": violations.is_empty(),
        "strict": strict,
        "obligations": obligations,
        "leanFiles": lean_files,
        "violations": violations,
        "warnings": warnings,
    }))
}

pub fn sync(project: &Path, source_root: &Path) -> Result<Value, ScaffoldError> {
    let Some(vendored) = collect(source_root)? else {
        return Err(ScaffoldError::MissingTemplate(
            source_root.join("formal/lean/RhoApp").display().to_string(),
        ));
    };
    let manifest = vendored_manifest(&vendored);
    let mut written = 0;
    for (relative, bytes) in &vendored {
        let path = project.join(relative);
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|source| ScaffoldError::Io {
                path: parent.display().to_string(),
                source,
            })?;
        }
        std::fs::write(&path, bytes).map_err(|source| ScaffoldError::Io {
            path: path.display().to_string(),
            source,
        })?;
        written += 1;
    }
    let manifest_path = project.join("spec").join("lean").join("VENDORED.json");
    if let Some(parent) = manifest_path.parent() {
        std::fs::create_dir_all(parent).map_err(|source| ScaffoldError::Io {
            path: parent.display().to_string(),
            source,
        })?;
    }
    let text = serde_json::to_string_pretty(&manifest)
        .map_err(|error| ScaffoldError::Unresolved(error.to_string()))?;
    std::fs::write(&manifest_path, text).map_err(|source| ScaffoldError::Io {
        path: manifest_path.display().to_string(),
        source,
    })?;
    Ok(json!({
        "schema": "rhobuilder.lean-vendor-sync/v1",
        "ok": true,
        "written": written,
        "treeSha256": manifest.get("treeSha256"),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_tree_hash_is_deterministic_and_order_independent() {
        let mut files = BTreeMap::new();
        files.insert("a".to_string(), b"one".to_vec());
        files.insert("b".to_string(), b"two".to_vec());
        let first = tree_hash(&files);
        let second = tree_hash(&files.clone());
        assert_eq!(first, second);
        files.insert("c".to_string(), b"three".to_vec());
        assert_ne!(first, tree_hash(&files));
    }

    #[test]
    fn a_comment_only_theorem_is_not_a_declaration() {
        let text = strip_lean_comments(
            "-- theorem fake : True := by trivial\n/- theorem hidden : True := by trivial -/\n",
        );
        assert!(lean_declaration(&text, "fake").is_none());
        assert!(lean_declaration(&text, "hidden").is_none());
    }

    #[test]
    fn a_vacuous_declaration_is_detected() {
        let (statement, body) =
            lean_declaration("theorem fake : True := by trivial\n", "fake").expect("declaration");
        assert_eq!(statement, "True");
        assert_eq!(body, "by trivial");
    }

    #[test]
    fn an_obligation_rejects_a_vacuous_theorem_but_accepts_a_linked_one() {
        let project = tempfile::tempdir().expect("project");
        let flows = project.path().join("spec/flows");
        std::fs::create_dir_all(&flows).expect("flows");
        let lean = project.path().join("spec/lean");
        std::fs::create_dir_all(&lean).expect("lean");
        std::fs::write(
            flows.join("core.yaml"),
            json!({"components": [{
                "id": "panel",
                "arms": ["recordVerdict"],
                "lean_status": "proved-model",
                "lean": "voteOnce",
                "lean_predicates": ["CanVote"]
            }]})
            .to_string(),
        )
        .expect("flows");
        std::fs::write(
            lean.join("Dispute.lean"),
            "def CanVote (x : Nat) : Prop := x = 1\ntheorem voteOnce (x : Nat) : CanVote x → True := by intro _; trivial\n",
        )
        .expect("lean");
        let report = obligations(project.path(), true).expect("obligations");
        assert_eq!(report["ok"], true, "{report:?}");

        std::fs::write(
            lean.join("Dispute.lean"),
            "theorem voteOnce : True := by trivial\n",
        )
        .expect("lean");
        let report = obligations(project.path(), true).expect("obligations");
        assert_eq!(report["ok"], false, "{report:?}");
        let violations = report["violations"].as_array().expect("violations");
        assert!(violations.iter().any(|violation| violation
            .as_str()
            .is_some_and(|text| text.contains("vacuous"))));
    }

    #[test]
    fn obligations_match_the_shared_golden_vectors() {
        let cases: Value = serde_json::from_str(include_str!(
            "../../../fixtures/formal/obligation-parity.json"
        ))
        .expect("parity fixture");
        for case in cases["cases"].as_array().expect("cases") {
            let name = case["name"].as_str().expect("name");
            let project = tempfile::tempdir().expect("project");
            let flows = project.path().join("spec/flows");
            let lean = project.path().join("spec/lean");
            std::fs::create_dir_all(&flows).expect("flows");
            std::fs::create_dir_all(&lean).expect("lean");
            std::fs::write(
                flows.join("core.yaml"),
                case["flows"].to_string(),
            )
            .expect("flows file");
            for (file, text) in case["lean"].as_object().expect("lean files") {
                std::fs::write(lean.join(file), text.as_str().expect("lean text"))
                    .expect("lean file");
            }
            let report = obligations(project.path(), case["strict"].as_bool().expect("strict"))
                .expect("obligations");
            assert_eq!(
                report["ok"].as_bool().expect("ok"),
                case["ok"].as_bool().expect("expected"),
                "{name}: {report:?}"
            );
        }
    }

    #[test]
    fn sync_then_check_round_trips() {
        let source = tempfile::tempdir().expect("source");
        std::fs::create_dir_all(source.path().join("formal/lean/RhoApp/RhoApp")).expect("dirs");
        std::fs::write(
            source.path().join("formal/lean/RhoApp/RhoApp.lean"),
            "import RhoApp.Basic\n",
        )
        .expect("root");
        std::fs::write(
            source.path().join("formal/lean/RhoApp/RhoApp/Basic.lean"),
            "namespace RhoApp\n",
        )
        .expect("basic");
        let project = tempfile::tempdir().expect("project");
        let report = sync(project.path(), source.path()).expect("sync");
        assert_eq!(report["ok"], true);
        let first = check(project.path()).expect("check");
        assert_eq!(first["ok"], true, "{first:?}");
        std::fs::write(
            project.path().join("spec/lean/RhoApp/Basic.lean"),
            "tampered",
        )
        .expect("tamper");
        let second = check(project.path()).expect("check");
        assert_eq!(second["ok"], false, "{second:?}");
    }
}
