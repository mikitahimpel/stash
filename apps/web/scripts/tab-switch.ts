// `pnpm --filter @stash/web check:tab-switch`: runs `@stash/web-checks/tab-switch` on this app.
import * as Path from "node:path";
import * as TabSwitch from "@stash/web-checks/tab-switch";

await TabSwitch.run(Path.resolve(import.meta.dirname, ".."));
