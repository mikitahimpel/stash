# @stash/config-app-tests

`pnpm check:app-tests` at the repo root: fails when a test in `apps/` is not a smoke or end-to-end
check of the whole app. The rule is in
[docs/architecture.md](../../../docs/architecture.md#tests-in-apps). Turbo runs it as the root
task `//#check:app-tests`, which every package's `test` depends on, so CI and
`--filter=...[origin/main]` runs both include it.

| File | What it does |
|---|---|
| `src/app-tests.ts` | The rule, over a list of files: where tests live, what they may import, what a smoke and an end-to-end test must do, the apps' Vitest `include`, and Swift UI tests |
| `src/app-entries.ts` | Each app's entries, the only app code a test may import. A new app adds its entries here with its first smoke test |
| `src/main.ts` | Lists `apps/` with `git ls-files` (tracked and untracked, without what `.gitignore` leaves out), runs the rule and prints one line per problem |

Imports are read with regular expressions, not a parser: static `import` / `export … from`,
`import "x"` and `import("x")` with a string literal. `import type` is ignored, since it loads
nothing.

`test/app-tests.test.ts` runs the rule on synthetic trees. The package has no `exports`: nothing
imports it, and the root script runs `src/main.ts` with Node's type stripping.
