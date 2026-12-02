// `pnpm --filter @stash/web screenshots`: runs `@stash/web-checks/screenshots` on this app.
import * as Path from "node:path";
import * as Screenshots from "@stash/web-checks/screenshots";

await Screenshots.run(Path.resolve(import.meta.dirname, ".."));
