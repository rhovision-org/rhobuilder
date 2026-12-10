//! Deterministic dApp skeleton rendering.
//!
//! The template tree is `templates/dapp/{common,full,headless}`. `common` is always
//! applied; `full` overlays the web client; `headless` is a marker. Generated graph,
//! flow, audit and manifest files come from the design, not from free-form template text.
//! A plan writes nothing; only `apply` writes, and it refuses a non-empty target unless
//! forced.

use std::collections::BTreeMap;
use std::path::{Component, Path, PathBuf};

use serde::Serialize;
use serde_json::{json, Value};
use thiserror::Error;

use crate::design::Design;

pub const DEMO_NOTICE: &str = "DEMO CODE — vibe prototype; not formally verified; do not deploy.";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Template {
    Full,
    Headless,
}

impl Template {
    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "full" => Some(Self::Full),
            "headless" => Some(Self::Headless),
            _ => None,
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Self::Full => "full",
            Self::Headless => "headless",
        }
    }

    fn overlay(self) -> &'static str {
        match self {
            Self::Full => "full",
            Self::Headless => "headless",
        }
    }
}

#[derive(Debug, Clone)]
pub struct ScaffoldFile {
    pub path: String,
    pub bytes: Vec<u8>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScaffoldPlan {
    pub schema: String,
    pub target: String,
    pub template: String,
    pub app_slug: String,
    pub files: Vec<String>,
    pub demo: bool,
    pub demo_notice: String,
    pub design: Value,
    pub reuse: Value,
    pub manifest: Value,
}

#[derive(Debug, Error)]
pub enum ScaffoldError {
    #[error("cannot read template {path}: {source}")]
    Io {
        path: String,
        source: std::io::Error,
    },
    #[error("template directory is missing: {0}")]
    MissingTemplate(String),
    #[error("template left an unresolved placeholder: {0}")]
    Unresolved(String),
    #[error("target is not empty: {0}; pass --force to merge")]
    TargetNotEmpty(String),
    #[error("target escapes the workspace: {0}")]
    OutsideWorkspace(String),
    #[error("provenance: {0}")]
    Provenance(String),
}

fn read_dir_sorted(path: &Path) -> Result<Vec<PathBuf>, ScaffoldError> {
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

fn collect(
    root: &Path,
    base: &Path,
    files: &mut BTreeMap<String, Vec<u8>>,
) -> Result<(), ScaffoldError> {
    for entry in read_dir_sorted(root)? {
        if entry.is_dir() {
            collect(&entry, base, files)?;
            continue;
        }
        let relative = entry
            .strip_prefix(base)
            .map_err(|_| ScaffoldError::MissingTemplate(entry.display().to_string()))?;
        let key = relative.to_string_lossy().replace('\\', "/");
        let bytes = std::fs::read(&entry).map_err(|source| ScaffoldError::Io {
            path: entry.display().to_string(),
            source,
        })?;
        files.insert(key, bytes);
    }
    Ok(())
}

fn pascal(value: &str) -> String {
    let mut out = String::new();
    for part in value.split(|ch: char| !ch.is_ascii_alphanumeric()) {
        let mut chars = part.chars();
        if let Some(first) = chars.next() {
            out.push(first.to_ascii_uppercase());
            out.extend(chars);
        }
    }
    if out.is_empty() {
        "App".to_string()
    } else {
        out
    }
}

fn snake(value: &str) -> String {
    let mut out = String::new();
    for ch in value.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
        } else {
            out.push('_');
        }
    }
    let trimmed = out.trim_matches('_').to_string();
    if trimmed.is_empty() {
        "resource".to_string()
    } else {
        trimmed
    }
}

fn replacements(design: &Design) -> BTreeMap<&'static str, String> {
    let slug = design.app.slug.clone();
    let resource = design
        .resources
        .first()
        .map(|resource| resource.id.clone())
        .unwrap_or_else(|| "resource".to_string());
    BTreeMap::from([
        ("__app__", slug.clone()),
        ("__App__", pascal(&slug)),
        ("__APP__", slug.to_uppercase().replace('-', "_")),
        ("__app_ident__", slug.replace('-', "_")),
        ("__app_name__", design.app.name.clone()),
        ("__summary__", design.app.summary.clone()),
        ("__unique_value__", design.unique_value.clone()),
        ("__resource__", snake(&resource)),
        ("__Resource__", pascal(&resource)),
    ])
}

const PLACEHOLDERS: &[&str] = &[
    "__app__",
    "__App__",
    "__APP__",
    "__app_ident__",
    "__app_name__",
    "__summary__",
    "__unique_value__",
    "__resource__",
    "__Resource__",
];

const INSTALL_PLACEHOLDERS: &[&str] = &[
    "__DISPUTE_URI__",
    "__PAYMENTS_URI__",
    "__BOOKING_ADAPTER_URI__",
    "__COVER_ADAPTER_URI__",
    "__RCASH_ROOT_URI__",
    "__RSHARE_ROOT_URI__",
    "__RSURE_ROOT_URI__",
];

const ALLOWED_DUNDERS: &[&str] = &[
    "__all__",
    "__annotations__",
    "__class__",
    "__dict__",
    "__doc__",
    "__file__",
    "__future__",
    "__init__",
    "__main__",
    "__module__",
    "__name__",
    "__package__",
    "__pycache__",
    "__qualname__",
    "__slots__",
    "__version__",
];

fn unresolved(text: &str) -> Vec<String> {
    let mut found = Vec::new();
    let mut rest = text;
    while let Some(start) = rest.find("__") {
        let after = &rest[start + 2..];
        let Some(end) = after.find("__") else {
            break;
        };
        let between = &after[..end];
        let is_word = !between.is_empty()
            && between
                .chars()
                .all(|ch| ch.is_ascii_alphanumeric() || ch == '_');
        if is_word {
            let token = format!("__{between}__");
            if !ALLOWED_DUNDERS.contains(&token.as_str())
                && !PLACEHOLDERS.contains(&token.as_str())
                && !INSTALL_PLACEHOLDERS.contains(&token.as_str())
                && !token.ends_with("_URI__")
                && !found.contains(&token)
            {
                found.push(token);
            }
            rest = &after[end + 2..];
        } else {
            rest = after;
        }
    }
    found
}

fn render_text(text: &str, map: &BTreeMap<&'static str, String>) -> Result<String, ScaffoldError> {
    let mut out = text.to_string();
    for (key, value) in map {
        out = out.replace(key, value);
    }
    if let Some(token) = unresolved(&out).into_iter().next() {
        return Err(ScaffoldError::Unresolved(token));
    }
    Ok(out)
}

fn yaml_json(value: &Value) -> Result<Vec<u8>, ScaffoldError> {
    // JSON is valid YAML 1.2 and keeps the generated files machine-readable.
    serde_json::to_vec_pretty(value).map_err(|error| ScaffoldError::Unresolved(error.to_string()))
}

pub fn demo_enabled(design: &Design) -> bool {
    design.demo == Some(true) || design.work_mode.as_deref() == Some("vibe")
}

fn demo_comment(path: &str) -> Option<(&'static str, &'static str)> {
    let extension = Path::new(path)
        .extension()
        .and_then(|value| value.to_str())?
        .to_ascii_lowercase();
    match extension.as_str() {
        "rho" | "rs" | "ts" | "tsx" | "js" | "jsx" | "mjs" => Some(("// ", "")),
        "lean" => Some(("-- ", "")),
        "py" | "sh" | "yml" | "yaml" | "toml" => Some(("# ", "")),
        "md" | "html" => Some(("<!-- ", " -->")),
        "css" => Some(("/* ", " */")),
        _ => None,
    }
}

fn frontmatter_end(text: &str) -> Option<usize> {
    let mut lines = text.split_inclusive('\n');
    let first = lines.next()?;
    if first.trim_end() != "---" {
        return None;
    }
    let mut offset = first.len();
    for line in lines {
        offset += line.len();
        if line.trim_end() == "---" {
            return Some(offset);
        }
    }
    None
}

fn demo_insert_at(path: &str, text: &str) -> usize {
    if let Some(offset) = frontmatter_end(text) {
        return offset;
    }
    if text.starts_with("#!") {
        return text.find('\n').map_or(text.len(), |index| index + 1);
    }
    if Path::new(path)
        .extension()
        .and_then(|value| value.to_str())
        .is_some_and(|value| value.eq_ignore_ascii_case("html"))
    {
        let lower = text.to_ascii_lowercase();
        if lower.starts_with("<!doctype") {
            if let Some(index) = text.find('>') {
                let mut offset = index + 1;
                if text[offset..].starts_with('\n') {
                    offset += 1;
                }
                return offset;
            }
        }
    }
    0
}

fn demo_banner(path: &str) -> Option<String> {
    let (open, close) = demo_comment(path)?;
    Some(format!("{open}{DEMO_NOTICE}{close}"))
}

fn apply_demo_markers(files: &mut BTreeMap<String, Vec<u8>>) {
    for (path, bytes) in files.iter_mut() {
        if path == "LICENSE" || path == "Cargo.lock" || path.ends_with(".json") {
            continue;
        }
        let Some(banner) = demo_banner(path) else {
            continue;
        };
        let Ok(text) = std::str::from_utf8(bytes) else {
            continue;
        };
        let head = text.lines().take(8).collect::<Vec<_>>().join("\n");
        if text.is_empty() || head.contains("DEMO CODE") {
            continue;
        }
        let offset = demo_insert_at(path, text);
        let next = if offset == 0 {
            format!("{banner}\n{text}")
        } else {
            let (before, after) = text.split_at(offset);
            format!("{before}{banner}\n{after}")
        };
        *bytes = next.into_bytes();
    }
}

fn generated_files(
    design: &Design,
    template: Template,
    reuse: &Value,
) -> Result<BTreeMap<String, Vec<u8>>, ScaffoldError> {
    let mut files = BTreeMap::new();
    let design_json = serde_json::to_string_pretty(design)
        .map_err(|error| ScaffoldError::Unresolved(error.to_string()))?;
    files.insert("design.json".into(), design_json.into_bytes());
    let reuse_json = serde_json::to_string_pretty(reuse)
        .map_err(|error| ScaffoldError::Unresolved(error.to_string()))?;
    files.insert("reuse-report.json".into(), reuse_json.into_bytes());

    let vertices = json!({
        "schema": "rhobuilder.graph.vertices/v1",
        "vertices": design.graph.vertices,
    });
    let edges = json!({
        "schema": "rhobuilder.graph.edges/v1",
        "edges": design.graph.edges,
    });
    files.insert("spec/graph/vertices.yaml".into(), yaml_json(&vertices)?);
    files.insert("spec/graph/edges.yaml".into(), yaml_json(&edges)?);

    let arm_acceptance = crate::trace::arm_acceptance(design);
    let component_acceptance = crate::trace::component_acceptance(design);
    let tests_by_acceptance: BTreeMap<&str, Vec<String>> = design
        .acceptance
        .iter()
        .map(|acceptance| (acceptance.id.as_str(), acceptance.tests.clone()))
        .collect();
    let components: Vec<Value> = design
        .components
        .iter()
        .map(|component| {
            json!({
                "id": component.id,
                "tag": component.tag,
                "primitive": component.primitive,
                "adapter": component.adapter,
                "kind": component.kind,
                "arms": component.arms,
                "arm_specs": component.arm_specs,
                "acceptance": component_acceptance.get(&component.id).cloned().unwrap_or_default(),
                "lean_status": component.lean_status.as_deref().unwrap_or("owed"),
                "lean": component.lean.as_deref().unwrap_or(""),
                "lean_predicates": component.lean_predicates,
                "lean_module": component.lean_module,
            })
        })
        .collect();
    let flows = json!({
        "schema": "rhobuilder.flows/v1",
        "subsystem": "cornerstone",
        "components": components,
        "note": "lean_status is owed until the per-app model lands; proved-model is the ceiling",
    });
    files.insert("spec/flows/core.yaml".into(), yaml_json(&flows)?);

    let mut arm_rows = Vec::new();
    let mut covered_arms = 0usize;
    for component in &design.components {
        for arm in &component.arms {
            let qualified = format!("{}.{}", component.id, arm);
            let acceptance = arm_acceptance.get(&qualified).cloned().unwrap_or_default();
            let mut tests = acceptance
                .iter()
                .flat_map(|id| {
                    tests_by_acceptance
                        .get(id.as_str())
                        .cloned()
                        .unwrap_or_default()
                })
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
            if !acceptance.is_empty() {
                covered_arms += 1;
            }
            arm_rows.push(json!({
                "component": component.id,
                "arm": arm,
                "acceptance": acceptance,
                "tests": tests,
                "leanStatus": component.lean_status.as_deref().unwrap_or("owed"),
                "lean": component.lean.as_deref().unwrap_or(""),
                "status": "scaffold",
            }));
        }
    }
    let covered_requirements = design
        .acceptance
        .iter()
        .filter(|acceptance| {
            !acceptance.components.is_empty()
                || !acceptance.arms.is_empty()
                || acceptance.waiver.is_some()
        })
        .count();
    let arms = json!({
        "schema": "rhobuilder.audit.arms/v1",
        "arms": arm_rows,
        "coverage": {
            "requirements": design.acceptance.len(),
            "coveredRequirements": covered_requirements,
            "arms": design.components.iter().map(|component| component.arms.len()).sum::<usize>(),
            "coveredArms": covered_arms,
        },
    });
    files.insert("audit/registers/arms.yaml".into(), yaml_json(&arms)?);
    files.insert(
        "audit/registers/findings.yaml".into(),
        yaml_json(&json!({"schema": "rhobuilder.audit.findings/v1", "findings": []}))?,
    );

    let demo = demo_enabled(design);
    let manifest = json!({
        "schema": "rhobuilder.app/v1",
        "generator": "rhobuilder",
        "generatorVersion": env!("CARGO_PKG_VERSION"),
        "template": template.name(),
        "app": {"name": design.app.name, "slug": design.app.slug},
        "designSchema": design.schema,
        "demo": demo,
        "workMode": design.work_mode.as_deref(),
        "demoNotice": if demo { DEMO_NOTICE } else { "" },
    });
    files.insert(
        ".rhobuilder.json".into(),
        serde_json::to_vec_pretty(&manifest)
            .map_err(|error| ScaffoldError::Unresolved(error.to_string()))?,
    );
    Ok(files)
}

fn render(
    template_root: &Path,
    design: &Design,
    template: Template,
    reuse: &Value,
    target: &Path,
    primitives: &BTreeMap<String, crate::contracts::PrimitiveInfo>,
) -> Result<(ScaffoldPlan, BTreeMap<String, Vec<u8>>), ScaffoldError> {
    if !template_root.is_dir() {
        return Err(ScaffoldError::MissingTemplate(
            template_root.display().to_string(),
        ));
    }
    let mut raw: BTreeMap<String, Vec<u8>> = BTreeMap::new();
    let common = template_root.join("common");
    if !common.is_dir() {
        return Err(ScaffoldError::MissingTemplate(common.display().to_string()));
    }
    collect(&common, &common, &mut raw)?;
    let overlay = template_root.join(template.overlay());
    if overlay.is_dir() {
        collect(&overlay, &overlay, &mut raw)?;
    }
    // A worked example may replace the placeholder contracts for its own slug. It is
    // still rendered through the same placeholder policy; install-time URIs are left
    // for the deploy executor.
    let example = template_root.join("examples").join(&design.app.slug);
    if example.is_dir() {
        collect(&example, &example, &mut raw)?;
    } else if !primitives.is_empty() {
        // Replace the common placeholder contracts with real generic patterns. The
        // worked-example branch above wins for its own slug.
        raw.retain(|path, _| !path.starts_with("contracts/src/"));
        let generated = crate::contracts::generate(design, primitives)?;
        for (path, bytes) in generated.files {
            raw.insert(path, bytes);
        }
    }

    let map = replacements(design);
    let mut files: BTreeMap<String, Vec<u8>> = BTreeMap::new();
    for (path, bytes) in raw {
        let rendered_path = render_text(&path, &map)?;
        let rendered = match String::from_utf8(bytes.clone()) {
            Ok(text) => render_text(&text, &map)?.into_bytes(),
            Err(_) => bytes,
        };
        files.insert(rendered_path, rendered);
    }
    for (path, bytes) in generated_files(design, template, reuse)? {
        files.insert(path, bytes);
    }

    // The licence is copied once from the rhobuilder checkout, not duplicated in the
    // template tree.
    if let Some(repo_root) = template_root.parent().and_then(Path::parent) {
        let license = repo_root.join("LICENSE");
        if license.is_file() {
            let bytes = std::fs::read(&license).map_err(|source| ScaffoldError::Io {
                path: license.display().to_string(),
                source,
            })?;
            files.insert("LICENSE".into(), bytes);
        }
        crate::formal::vendor_into(repo_root, &mut files)?;
    }
    let demo = demo_enabled(design);
    if demo {
        apply_demo_markers(&mut files);
    }

    // Provenance covers the exact bytes written, including demo markers and vendored
    // files. It excludes itself so the record is stable across re-renders.
    let provenance =
        crate::provenance::build(&files, template_root, design, template, reuse, primitives)?;
    files.insert(
        "provenance.json".into(),
        serde_json::to_vec_pretty(&provenance)
            .map_err(|error| ScaffoldError::Provenance(error.to_string()))?,
    );

    let file_list = files.keys().cloned().collect::<Vec<_>>();
    let plan = ScaffoldPlan {
        schema: "rhobuilder.scaffold-plan/v1".to_string(),
        target: target.display().to_string(),
        template: template.name().to_string(),
        app_slug: design.app.slug.clone(),
        files: file_list.clone(),
        demo,
        demo_notice: if demo {
            DEMO_NOTICE.to_string()
        } else {
            String::new()
        },
        design: serde_json::to_value(design)
            .map_err(|error| ScaffoldError::Unresolved(error.to_string()))?,
        reuse: reuse.clone(),
        manifest: json!({
            "schema": "rhobuilder.scaffold/v1",
            "target": target.display().to_string(),
            "template": template.name(),
            "app": design.app.slug,
            "files": file_list,
            "demo": demo,
            "workMode": design.work_mode.as_deref(),
            "demoNotice": if demo { DEMO_NOTICE } else { "" },
        }),
    };
    Ok((plan, files))
}

pub fn plan(
    template_root: &Path,
    design: &Design,
    template: Template,
    reuse: &Value,
    target: &Path,
) -> Result<ScaffoldPlan, ScaffoldError> {
    plan_with_primitives(
        template_root,
        design,
        template,
        reuse,
        target,
        &BTreeMap::new(),
    )
}

pub fn plan_with_primitives(
    template_root: &Path,
    design: &Design,
    template: Template,
    reuse: &Value,
    target: &Path,
    primitives: &BTreeMap<String, crate::contracts::PrimitiveInfo>,
) -> Result<ScaffoldPlan, ScaffoldError> {
    render(template_root, design, template, reuse, target, primitives).map(|(plan, _)| plan)
}

/// Write the rendered plan. `force` merges into a non-empty target; it never deletes.
pub fn apply(
    template_root: &Path,
    design: &Design,
    template: Template,
    reuse: &Value,
    target: &Path,
    force: bool,
) -> Result<usize, ScaffoldError> {
    apply_with_primitives(
        template_root,
        design,
        template,
        reuse,
        target,
        force,
        &BTreeMap::new(),
    )
}

#[allow(clippy::too_many_arguments)]
pub fn apply_with_primitives(
    template_root: &Path,
    design: &Design,
    template: Template,
    reuse: &Value,
    target: &Path,
    force: bool,
    primitives: &BTreeMap<String, crate::contracts::PrimitiveInfo>,
) -> Result<usize, ScaffoldError> {
    let (_, files) = render(template_root, design, template, reuse, target, primitives)?;
    if target.exists() {
        let empty = std::fs::read_dir(target)
            .map(|mut entries| entries.next().is_none())
            .unwrap_or(false);
        if !empty && !force {
            return Err(ScaffoldError::TargetNotEmpty(target.display().to_string()));
        }
    }
    let mut written = 0;
    for (relative, bytes) in &files {
        let path = target.join(relative);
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
        #[cfg(unix)]
        if path.extension().and_then(|ext| ext.to_str()) == Some("sh") {
            use std::os::unix::fs::PermissionsExt;
            let permissions = std::fs::Permissions::from_mode(0o755);
            std::fs::set_permissions(&path, permissions).map_err(|source| ScaffoldError::Io {
                path: path.display().to_string(),
                source,
            })?;
        }
        written += 1;
    }
    Ok(written)
}

/// Lexically normalize a target and reject `..`; the caller decides whether the result is
/// inside its workspace.
pub fn normalize_target(target: &Path) -> Result<PathBuf, ScaffoldError> {
    let mut out = PathBuf::new();
    for component in target.components() {
        match component {
            Component::ParentDir => {
                return Err(ScaffoldError::OutsideWorkspace(
                    target.display().to_string(),
                ))
            }
            other => out.push(other.as_os_str()),
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn design() -> Design {
        serde_json::from_value(json!({
            "schema": "rhobuilder.design/v1",
            "app": {"name": "Demo App", "slug": "demo-app", "summary": "A demo", "networks": ["devnet"]},
            "uniqueValue": "unique",
            "resources": [{"id": "booking", "owner": "app", "stateCell": "bookingState", "lifecycle": []}],
            "components": [{"id": "payments", "tag": "reuse", "primitive": "rcash.account-factory"}],
            "graph": {"vertices": [], "edges": []},
            "acceptance": [{"id": "a1", "given": "g", "when": "w", "then": "t"}]
        }))
        .expect("design")
    }

    fn template() -> tempfile::TempDir {
        let root = tempfile::tempdir().expect("template");
        let common = root.path().join("common");
        std::fs::create_dir_all(common.join("contracts")).expect("dirs");
        std::fs::write(
            common.join("README.md"),
            "# __app_name__\n\nApp: __app__ / __App__ / __resource__\n",
        )
        .expect("readme");
        std::fs::write(
            common.join("contracts/00_root.rho"),
            "// __app__\nnew ret in { ret!(true) }\n",
        )
        .expect("rho");
        std::fs::write(root.path().join("LICENSE"), "AGPL-3.0-only\n").expect("license");
        let full = root.path().join("full");
        std::fs::create_dir_all(full.join("web/src/lib")).expect("web lib");
        std::fs::create_dir_all(full.join("web/src/components")).expect("web components");
        std::fs::write(full.join("web/index.html"), "<h1>__app_name__</h1>\n").expect("web file");
        std::fs::write(
            full.join("web/src/lib/rev.ts"),
            "// __app_name__\nexport const revDerivation = true\n",
        )
        .expect("rev");
        std::fs::write(
            full.join("web/src/components/WalletAccess.tsx"),
            "// __app_name__\nexport const WalletAccess = () => null\n",
        )
        .expect("wallet access");
        root
    }

    #[test]
    fn a_plan_renders_paths_and_content() {
        let root = template();
        let plan = plan(
            root.path(),
            &design(),
            Template::Full,
            &json!({"verdict": "pass"}),
            Path::new("/tmp/demo"),
        )
        .expect("plan");
        assert!(plan.files.iter().any(|path| path == "README.md"));
        assert!(plan.files.iter().any(|path| path == "design.json"));
        assert!(plan
            .files
            .iter()
            .any(|path| path == "spec/graph/vertices.yaml"));
        assert!(plan.files.iter().any(|path| path == "web/index.html"));
        assert!(plan.files.iter().any(|path| path == "web/src/lib/rev.ts"));
        assert!(plan
            .files
            .iter()
            .any(|path| path == "web/src/components/WalletAccess.tsx"));
        assert!(!plan.files.iter().any(|path| path.contains("__")));
    }

    #[test]
    fn a_headless_plan_omits_web() {
        let root = template();
        let plan = plan(
            root.path(),
            &design(),
            Template::Headless,
            &json!({"verdict": "pass"}),
            Path::new("/tmp/demo"),
        )
        .expect("plan");
        assert!(!plan.files.iter().any(|path| path.starts_with("web/")));
    }

    #[test]
    fn apply_writes_the_tree_and_refuses_a_non_empty_target() {
        let root = template();
        let target = tempfile::tempdir().expect("target");
        let written = apply(
            root.path(),
            &design(),
            Template::Full,
            &json!({"verdict": "pass"}),
            target.path(),
            false,
        )
        .expect("apply");
        assert!(written > 0);
        assert!(target.path().join("README.md").is_file());
        assert!(target.path().join(".rhobuilder.json").is_file());
        assert!(target.path().join("web/index.html").is_file());
        let error = apply(
            root.path(),
            &design(),
            Template::Full,
            &json!({"verdict": "pass"}),
            target.path(),
            false,
        )
        .expect_err("non-empty");
        assert!(matches!(error, ScaffoldError::TargetNotEmpty(_)));
    }

    #[test]
    fn an_unresolved_placeholder_is_refused() {
        let root = template();
        std::fs::write(root.path().join("common/extra.md"), "__unknown__\n").expect("extra");
        let error = plan(
            root.path(),
            &design(),
            Template::Headless,
            &json!({"verdict": "pass"}),
            Path::new("/tmp/demo"),
        )
        .expect_err("placeholder");
        assert!(matches!(error, ScaffoldError::Unresolved(_)));
    }

    #[test]
    fn parent_components_are_rejected() {
        assert!(normalize_target(Path::new("../escape")).is_err());
        assert!(normalize_target(Path::new("/tmp/app")).is_ok());
    }

    #[test]
    fn demo_markers_cover_each_comment_syntax_and_are_idempotent() {
        let mut files = BTreeMap::new();
        files.insert(
            "contracts/root.rho".into(),
            b"new ret in { ret!(true) }\n".to_vec(),
        );
        files.insert("src/lib.rs".into(), b"pub fn x() {}\n".to_vec());
        files.insert(
            "spec/Model.lean".into(),
            b"theorem t : True := by trivial\n".to_vec(),
        );
        files.insert("tools/check.py".into(), b"print('x')\n".to_vec());
        files.insert(
            "web/App.tsx".into(),
            b"export const App = () => null\n".to_vec(),
        );
        files.insert("README.md".into(), b"# demo\n".to_vec());
        files.insert("style.css".into(), b"body{}\n".to_vec());
        files.insert(".rhobuilder.json".into(), b"{}\n".to_vec());
        apply_demo_markers(&mut files);
        fn text(files: &BTreeMap<String, Vec<u8>>, name: &str) -> String {
            String::from_utf8(files[name].clone()).expect("utf8")
        }
        assert!(text(&files, "contracts/root.rho").starts_with("// DEMO CODE"));
        assert!(text(&files, "src/lib.rs").starts_with("// DEMO CODE"));
        assert!(text(&files, "spec/Model.lean").starts_with("-- DEMO CODE"));
        assert!(text(&files, "tools/check.py").starts_with("# DEMO CODE"));
        assert!(text(&files, "web/App.tsx").starts_with("// DEMO CODE"));
        assert!(text(&files, "README.md").starts_with("<!-- DEMO CODE"));
        assert!(text(&files, "style.css").starts_with("/* DEMO CODE"));
        assert_eq!(text(&files, ".rhobuilder.json"), "{}\n");
        let once = text(&files, "contracts/root.rho");
        apply_demo_markers(&mut files);
        assert_eq!(text(&files, "contracts/root.rho"), once);
    }

    #[test]
    fn demo_markers_keep_a_shebang_first() {
        let mut files = BTreeMap::new();
        files.insert("tools/run.sh".into(), b"#!/bin/sh\necho ok\n".to_vec());
        apply_demo_markers(&mut files);
        let text = String::from_utf8(files["tools/run.sh"].clone()).expect("utf8");
        assert!(text.starts_with("#!/bin/sh\n# DEMO CODE"));
    }

    #[test]
    fn a_vibe_design_marks_the_manifest_and_plan() {
        let root = template();
        let mut design = design();
        design.work_mode = Some("vibe".into());
        design.demo = Some(true);
        let plan = plan(
            root.path(),
            &design,
            Template::Headless,
            &json!({"verdict": "pass"}),
            Path::new("/tmp/demo"),
        )
        .expect("plan");
        assert!(plan.demo);
        assert_eq!(plan.demo_notice, DEMO_NOTICE);
        assert_eq!(plan.manifest["demo"].as_bool(), Some(true));
        assert_eq!(plan.manifest["workMode"].as_str(), Some("vibe"));
        assert_eq!(plan.manifest["demoNotice"].as_str(), Some(DEMO_NOTICE));
    }

    #[test]
    fn a_non_demo_plan_has_no_banner() {
        let root = template();
        let target = tempfile::tempdir().expect("target");
        apply(
            root.path(),
            &design(),
            Template::Full,
            &json!({"verdict": "pass"}),
            target.path(),
            false,
        )
        .expect("apply");
        let root_contract =
            std::fs::read_to_string(target.path().join("contracts/00_root.rho")).expect("read");
        assert!(!root_contract.contains("DEMO CODE"));
        let manifest =
            std::fs::read_to_string(target.path().join(".rhobuilder.json")).expect("manifest");
        assert!(manifest.contains("\"demo\": false"));
    }
}
