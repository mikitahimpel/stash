# CLAUDE.md — apps/migrate

Read the root [CLAUDE.md](../../CLAUDE.md) first.

## Purpose

A one-off CLI that imports existing links into the stash from Zen session backups
(`recovery.jsonlz4`) or a Craft export. It holds only the wiring: CLI parsing and the live layers.
The parsers and the batch importer live in the migrate context (`packages/migrate`, see
[packages/migrate/CLAUDE.md](../../packages/migrate/CLAUDE.md)).

## May depend on

- `@stash/contracts-*`: the schemas and limits of the batch import endpoint.
- `@stash/migrate-*`: the parsers and the importer.
- `@stash/config-*` (dev tooling).
- Third-party packages from the catalog (`effect`, `@effect/platform-node`).

Never import `@stash/backend-*`, `@stash/mcp-*`, `@stash/web-*` or `@stash/ext-*`. oxlint enforces
this.

## tsconfig base

`@stash/config-tsconfig/node.json`. Add `@types/node` (`catalog:`) to devDependencies.

## Platform

There is no platform package. `src/main.ts` provides `@effect/platform-node` (`FileSystem`,
`Path`, `HttpClient`) to the command.

## Rules

- **Real exports are personal data.** Read them from the gitignored `data/` folder or a path given
  on the command line. Never copy them into the repo, tests or logs.
- The API URL and token come from env (`pass://` reference, `pp run`).
- Imports must be idempotent. Rely on the API's canonical-URL dedupe and support `--dry-run`.

## Running

```sh
pnpm --filter @stash/migrate run import --zen <file> --dry-run   # counts only: no env, no network
pnpm --filter @stash/migrate run import --craft <dir> --dry-run
PROTON_PASS_AGENT_REASON="stash import" pp run --env-file .env -- \
  pnpm --filter @stash/migrate run import --zen <file> [--batch-size <n>]
```

- Use `run import`: bare `pnpm import` is a pnpm built-in command and never reaches the script.
- Paths are relative to where you run pnpm (`INIT_CWD`). `--zen` takes `recovery.jsonlz4`,
  `*.baklz4` or the same session as plain JSON.
- Batches are posted one at a time; rate limits, transport errors and 5xx are retried with an
  exponential `Schedule`. A failed import is resumed by running it again (the api dedupes).

## Testing

The app keeps only end-to-end runs of the CLI ([docs/architecture.md](../../docs/architecture.md#tests-in-apps)):
`e2e/import-cli.test.ts` runs `src/main.ts` in its own Node process with `--dry-run` on the
synthetic fixtures from `@stash/migrate-zen/testing` and `@stash/migrate-craft/testing`. The
command itself, against a stub API, is tested in `@stash/migrate-importer`
(`import-command.test.ts`), the parsers in their packages.

## File naming

- `src/main.ts` (entry: live layers over `@stash/migrate-importer/import-command`, the CLI flags
  and the run)
- `e2e/import-cli.test.ts`
