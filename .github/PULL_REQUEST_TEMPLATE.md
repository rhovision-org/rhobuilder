## Summary

## Gates

- [ ] `make check`
- [ ] `make scaffold-e2e`
- [ ] `python3 tools/vendor_install.py --check`
- [ ] `python3 tools/gate_sync.py --check`
- [ ] `python3 tools/check_doc_claims.py`
- [ ] Stage/evidence: `trace`, `check --record`, `review record` or `stage check` where
      the change claims them
- [ ] No live testnet action, or an approved campaign is linked
- [ ] No secret, keystore or funded address in the diff
- [ ] No sibling repository modified

## Notes

`owed` obligations and `not_run` results are first-class; do not describe them as a pass.
