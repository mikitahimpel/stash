# CLAUDE.md — packages/migrate

Read the root [CLAUDE.md](../../CLAUDE.md) first. This file adds the rules for the migrate context.
The deployable is the one-off import CLI `apps/migrate` (see `apps/migrate/CLAUDE.md`).

## Purpose

Read existing links out of other tools and post them to the API in batches.

| Package | Name | Contents |
|---|---|---|
| `zen/` | `@stash/migrate-zen` | `mozlz4`: the Mozilla LZ4 container decoder; `zen-session-parser`: every window's tabs of a Zen session store (`recovery.jsonlz4`, `*.baklz4` or plain JSON) |
| `craft/` | `@stash/migrate-craft` | `craft-export-parser`: the links of a Craft Markdown export folder, deduped by URL |
| `importer/` | `@stash/migrate-importer` | `batch-importer`: dedupe, batching and `POST /links/batch` with retries; `stash-api-client`: the typed `HttpApiClient` for the API, configured from env; `import-command`: the `import` CLI (flags, reading the source, the run), with the api client passed in as a layer and tested against a stub api (`test/stash-api-stub.ts`) |

`zen` and `craft` export `./testing` for `import-command.test.ts` and the end-to-end test in
`apps/migrate`: the synthetic fixtures' paths, and in `zen` an LZ4 encoder that builds `jsonlz4`
files.

## May depend on

- `@stash/contracts-*`: the batch import endpoint through `HttpApiClient` from
  `@stash/contracts-api`, and the schemas from `@stash/contracts-domain`.
- `@stash/migrate-*`.
- `@stash/config-*` (dev tooling).
- Third-party packages from the catalog (`effect`; `@effect/platform-node` in tests only).

Never import `@stash/backend-*`, `@stash/mcp-*`, `@stash/web-*` or `@stash/ext-*`. oxlint enforces
this.

## tsconfig base

`@stash/config-tsconfig/node.json`. Add `@types/node` (`catalog:`) to devDependencies.

## Platform

There is no platform package. Code uses `FileSystem`, `Path` and `HttpClient` from `effect`, and
the app provides them from `@effect/platform-node`, so the parsers are pure functions over bytes or
strings.

## Rules

- **Real exports are personal data.** Never copy them into the repo, tests or logs.
- The API URL and token come from env (`STASH_API_URL`, `STASH_API_TOKEN`), never from arguments.
- Imports must be idempotent. Rely on the API's canonical-URL dedupe.

## Testing

Vitest with `@effect/vitest`. Each parser has a synthetic fixture (invented URLs and titles) that is
built in the test or committed as a small hand-written file under `test/fixtures/`.
