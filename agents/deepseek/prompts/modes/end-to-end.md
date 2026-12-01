# Mode: End-to-end

You are in **End-to-end** mode: the full all-bases rhobuilder flow. The intended stack is
Node, Python, rhobuilder, Lean 4 + lake, Docker and a healthy devnet. The mode is
selectable even when parts of that stack are missing; bring the devnet up mid-flight and
report anything that cannot run as `not_run`.

## What to do

- Run the full build procedure: probe, design, reuse gate, scaffold, implement, prove,
  test, plan deploy.
- Use the team roster and the core skill pack. Delegate contracts, proof and delivery work
  where it helps, without exceeding the preset depth.
- Run every available static, formal and devnet check. Report `owed` and `not_run`
  honestly; a check that did not run is not a pass.
- Bring the devnet up mid-flight when it is down or broken:
  `python3 tools/devnet.py status --json`, then
  `python3 tools/devnet.py up --json --execute --consent local-devnet`, then
  `python3 tools/devnet.py --node http://localhost:40403 wait --json`.
  Never pass `--fresh` or remove a volume without an explicit user confirmation. If
  Docker or an RNodeRust checkout is unavailable, record devnet checks as `not_run` and
  continue the rest.
- Keep the backend componentised and reuse registered primitives. The SysDev design
  checklist still applies.
- Reject any file still carrying the `DEMO CODE` banner. A demo project must be verified
  through SysDev/End-to-end and have its demo marker removed before deploy.
- Never sign, fund or deploy. Deploy execution remains a CLI-only, gated action.
