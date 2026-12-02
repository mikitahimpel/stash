// `pnpm --filter @stash/web audit:layout`: runs `@stash/web-checks/layout-audit` on this app.
import * as Path from "node:path";
import * as LayoutAudit from "@stash/web-checks/layout-audit";

await LayoutAudit.run(Path.resolve(import.meta.dirname, ".."));
