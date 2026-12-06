# JSONC Parser Plugin Bundle Fix

## Intent

Fix the Justice 6.4.0 OpenCode server plugin load failure caused by the bundled
`jsonc-parser` UMD entry requiring `./impl/format` from a path absent in the
published plugin package.

## Scope

- Keep `jsonc-parser` as the existing runtime dependency and externalize it from
  the OpenCode V2 server and TUI bundles.
- Add regression coverage that loads both built plugin entrypoints from the
  package layout, ensuring the package dependency resolves correctly.
- Do not change JSONC parsing behavior, credentials, or plugin configuration.

## Approaches

- **Chosen: externalize `jsonc-parser`.** Minimal change, preserves the current
  parser and relies on the dependency already declared by the package.
- Replace the parser or import implementation internals: broader and riskier
  than needed to fix the bundling boundary.

## Success criteria

The packaged server and TUI entrypoints import without a missing
`./impl/format` error, and relevant distribution tests pass.
