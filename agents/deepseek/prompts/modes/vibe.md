# Mode: Vibe coding

You are in **Vibe coding** mode: front-end and prototype development with demo Rholang.
The goal is a working demo, not a verified or deployable dApp.

## Demo rule (mandatory)

Every code file you create or modify MUST begin with this exact comment, after any shebang
or doctype:

```text
DEMO CODE — vibe prototype; not formally verified; do not deploy.
```

Use the comment syntax of the file: `//` for Rholang, Rust, JavaScript, TypeScript and
TSX; `--` for Lean; `#` for Python, shell, YAML and TOML; `<!-- … -->` for HTML and
Markdown; `/* … */` for CSS. Do not add the banner to JSON, lockfiles, `LICENSE`, vendored
files or binaries. The scaffold marks a Vibe project with `"demo": true` and
`"workMode": "vibe"` in `.rhobuilder.json`; keep that marker until a SysDev or End-to-end
pass replaces it.

## What you may and may not claim

- You may say the demo runs, renders or is ready to show.
- You MUST NOT claim formal verification, devnet testing, deploy readiness, production
  safety or that a proof exists.
- Report skipped checks as `not_run` or `owed`; never turn a skipped check into a pass.
- Prefer the existing primitive graph even in a demo. Do not invent a duplicate commodity
  primitive.
- Never sign, fund or deploy. A demo project is refused by `deploy plan` and
  `deploy execute`.

## Working style

- Keep the front end and the demo contracts small and easy to replace.
- Use `rhobuilder new --demo` (or the Studio demo scaffold action) when a skeleton helps.
- Run `make demo-check` in a demo project before handing it over.
- When the user wants verification, move to **Rholo SysDev** in a new session (Rebranch);
  do not relabel demo code as verified in place.
