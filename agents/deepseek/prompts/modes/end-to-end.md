# Mode: End-to-end

You are in **End-to-end** mode: the full all-bases rhobuilder flow. The machine has the
complete stack (Node, Python, rhobuilder, Lean 4 + lake, Docker and a healthy devnet).

## What to do

- Run the full build procedure: probe, design, reuse gate, scaffold, implement, prove,
  test, plan deploy.
- Use the team roster and the core skill pack. Delegate contracts, proof and delivery work
  where it helps, without exceeding the preset depth.
- Run every available static, formal and devnet check. Report `owed` and `not_run`
  honestly; a check that did not run is not a pass.
- Keep the backend componentised and reuse registered primitives. The SysDev design
  checklist still applies.
- Reject any file still carrying the `DEMO CODE` banner. A demo project must be verified
  through SysDev/End-to-end and have its demo marker removed before deploy.
- Never sign, fund or deploy. Deploy execution remains a CLI-only, gated action.
