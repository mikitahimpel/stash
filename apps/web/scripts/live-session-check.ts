// `pnpm --filter @stash/web check:live`: the check of a deployed web origin from
// `@stash/web-checks/live-session-check`. It reads the origin and credentials from the env.
import * as LiveSessionCheck from "@stash/web-checks/live-session-check";

await LiveSessionCheck.run();
