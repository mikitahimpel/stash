// Stands in for the workerd-only `cloudflare:workers` module when tests run on Node. A test fills
// `env` before it imports `src/worker.ts`, which reads it at module scope.

export class WorkerEntrypoint {}

export const env: Record<string, unknown> = {};
