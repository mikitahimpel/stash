import { afterEach, describe, expect, it, vi } from "vitest";
import config from "../wxt.config.ts";

// The build entry bakes the Stash address in from `STASH_WEB_ORIGIN`, which the web app's deploy
// sets (`alchemy.run.ts`). Every address here is invented.

const wxtEnv = {
  mode: "production",
  command: "build",
  browser: "firefox",
  manifestVersion: 2,
} as const;

const viteDefine = async () => {
  const vite = typeof config.vite === "function" ? await config.vite(wxtEnv) : undefined;
  return vite?.define;
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("wxt.config.ts", () => {
  it("takes the build-time origin from the environment", async () => {
    vi.stubEnv("STASH_WEB_ORIGIN", "https://stash.example.com/");
    expect(await viteDefine()).toEqual({
      "import.meta.env.STASH_WEB_ORIGIN": '"https://stash.example.com"',
    });
  });

  it("builds without an origin when the environment has none", async () => {
    vi.stubEnv("STASH_WEB_ORIGIN", "");
    expect(await viteDefine()).toEqual({ "import.meta.env.STASH_WEB_ORIGIN": '""' });
  });
});
