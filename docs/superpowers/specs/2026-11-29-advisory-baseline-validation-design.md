# Advisory baseline validation and abort classification

## Intent

Keep advisory Git failure reporting accurate and bounded when an operation is manually aborted or receives malformed snapshot data.

## Goals and non-goals

- Distinguish an elapsed snapshot deadline from an aborted signal; preserve `GIT_TIMEOUT` only for timeout-caused failures.
- Validate unavailable Git reasons at the command boundary and fall back to `GIT_UNAVAILABLE` for unknown values.
- Add regression tests for manual abort during file hashing and malformed baseline/confirmation reasons.
- Do not change normal timeout, valid reason, or snapshot behavior; do not expand beyond these two findings.

## Approaches

- Conflate all aborts with timeout: simplest, but retains the incorrect classification.
- Pass arbitrary reason values through: preserves source detail, but can expose malformed data in command output.
- **Selected:** separate deadline expiry from abort-reason classification and validate reason values against the existing allowlist. This follows the approved approach and existing `narrowBaseline()` behavior.

## Constraints and implementation calls

Use the existing `timeoutReason()` and `isGitUnavailableReason()` helpers. An elapsed internal deadline is `GIT_TIMEOUT`; an aborted signal with no timeout reason remains unclassified. Invalid or absent unavailable reasons display as `GIT_UNAVAILABLE`. Add focused tests, run the relevant suite and project checks, then commit and push the changes.
