# CLAUDE.md — apps/codegen

Read the root [CLAUDE.md](../../CLAUDE.md) first.

## Purpose

A CLI that writes the Swift API client into `packages/ios/api`: the generated Swift from
`@stash/contracts-swift-gen` (`Sources/StashAPI/Generated/`, `Tests/StashAPITests/Generated/`) and
the conformance fixtures from `@stash/contracts-api/conformance-fixtures`
(`Tests/StashAPITests/Generated/fixtures.json`). It empties both generated folders first. It holds
only the wiring; the generator lives in `packages/contracts/swift-gen`.

## May depend on

- `@stash/contracts-*`.
- `@stash/config-*` (dev tooling).
- Third-party packages from the catalog (`effect`, `@effect/platform-node`).

No other context. oxlint enforces this.

## tsconfig base

`@stash/config-tsconfig/node.json`, with `@types/node` in devDependencies.

## Running

```sh
pnpm codegen                                                   # into packages/ios/api
pnpm --filter @stash/codegen run generate --out <swift-package> # anywhere else
```

Run it before every Swift build and test (the Xcode pre-build script and `swift test` both need
it). Nothing it writes is committed.

## Testing

One end-to-end run ([docs/architecture.md](../../docs/architecture.md#tests-in-apps)): `e2e/generate.test.ts` runs `src/main.ts` in its own Node
process into a temp folder. Tests of the generator itself belong in
`packages/contracts/swift-gen`.
