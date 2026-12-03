//! Shared result vocabulary for evidence records.
//!
//! `ok` is a derived convenience. It is never true for a check that did not run or a
//! record that has gone stale; callers must read `status` when the distinction matters.

/// A check that ran and passed.
pub const PASS: &str = "pass";
/// A check that ran and failed.
pub const FAIL: &str = "fail";
/// A check that could not run. This is not a pass.
pub const NOT_RUN: &str = "not_run";
/// A check that was deliberately not attempted.
pub const NOT_CHECKED: &str = "not_checked";
/// A record whose subject has changed since it was written.
pub const STALE: &str = "stale";
/// A gate that refused the input.
pub const REFUSED: &str = "refused";
/// A record whose inputs match and whose checks passed.
pub const VERIFIED: &str = "verified";
/// A record that has the required inputs but has not been checked against them.
pub const INCOMPLETE: &str = "incomplete";
/// A local file or subject hash that no longer matches its record.
pub const MISMATCH: &str = "mismatch";
/// A tracked file or required record that is absent.
pub const MISSING: &str = "missing";
/// A generated baseline file that the implementation has modified. Expected during
/// implementation; reported, not treated as tampering.
pub const MODIFIED: &str = "modified";

/// Whether a status counts as a completed pass. `not_run`, `not_checked`, `stale`,
/// `incomplete` and `missing` deliberately do not.
pub fn is_pass(status: &str) -> bool {
    matches!(status, PASS | VERIFIED)
}

/// Whether a status is a failure rather than an absence of evidence.
pub fn is_failure(status: &str) -> bool {
    matches!(status, FAIL | REFUSED | MISMATCH)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn absence_is_not_a_pass() {
        assert!(is_pass(PASS));
        assert!(is_pass(VERIFIED));
        assert!(!is_pass(NOT_RUN));
        assert!(!is_pass(NOT_CHECKED));
        assert!(!is_pass(STALE));
        assert!(!is_pass(INCOMPLETE));
        assert!(!is_pass(MISSING));
        assert!(!is_pass(MODIFIED));
    }

    #[test]
    fn failures_are_distinct_from_absence() {
        assert!(is_failure(FAIL));
        assert!(is_failure(REFUSED));
        assert!(is_failure(MISMATCH));
        assert!(!is_failure(NOT_RUN));
        assert!(!is_failure(MODIFIED));
    }
}
