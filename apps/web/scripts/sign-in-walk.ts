// `pnpm --filter @stash/web walk:sign-in`: runs `@stash/web-checks/sign-in-walk` on this app.
import * as Path from "node:path";
import * as SignInWalk from "@stash/web-checks/sign-in-walk";

await SignInWalk.run(Path.resolve(import.meta.dirname, ".."));
