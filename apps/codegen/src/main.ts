import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Effect } from "effect";
import { Command } from "effect/cli";
import * as CodegenCommand from "./codegen-command.ts";

// Entry point: `pnpm codegen` at the repo root (`pnpm --filter @stash/codegen run generate`).

Command.run(CodegenCommand.command, { version: "0.0.0" }).pipe(
  Effect.provide(NodeServices.layer),
  NodeRuntime.runMain,
);
