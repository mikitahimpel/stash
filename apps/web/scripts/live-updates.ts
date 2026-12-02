// `pnpm --filter @stash/web check:live-updates`: runs `@stash/web-checks/live-updates` on this app.
import * as Path from "node:path";
import * as LiveUpdates from "@stash/web-checks/live-updates";

await LiveUpdates.run(Path.resolve(import.meta.dirname, ".."));
