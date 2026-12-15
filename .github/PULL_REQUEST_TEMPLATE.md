## Summary

## Security impact

- Sensitive paths touched? [ ] no [ ] yes
- Risk class (Routine / Boundary-adjacent / Credential-affecting / Invariant-weakening):
- KS invariants affected:
- Change record (`changes/security/...`):
- Security reviewer:
- Release approver:
- Rollback and residual risk:

## Gates

- [ ] `make check`
- [ ] `make scaffold-e2e`
- [ ] `python3 tools/vendor_install.py --check`
- [ ] `python3 tools/gate_sync.py --check`
- [ ] `python3 tools/check_doc_claims.py`
- [ ] `make public-host-test`; `make public-host-artifacts-check` and
      `make public-host-smoke` for public-hosting/launcher/template/hosting changes
- [ ] Stage/evidence: `trace`, `check --record`, `review record` or `stage check` where
      the change claims them
- [ ] No live testnet deploy, or an approved campaign is linked, or the action is a
      rate-limited public-faucet request (`wallet fund --address`) with no deploy
- [ ] No secret, keystore or funded address in the diff
- [ ] `make security-change-check` for sensitive paths and a linked `changes/security/` record
- [ ] No sibling repository modified

## Notes

`owed` obligations and `not_run` results are first-class; do not describe them as a pass.
