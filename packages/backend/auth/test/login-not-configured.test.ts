import { describe, expect, it } from "vitest";
import { handleLoginNotConfigured } from "../src/sign-in/login-not-configured.ts";

const webOrigin = "https://web.example.com";
const post = (path: string) => new Request(`https://api.example.com${path}`, { method: "POST" });

describe("handleLoginNotConfigured", () => {
  const get = (path: string) => new Request(`https://api.example.com${path}`);

  it("answers 503 on the Google routes without a client id and secret", async () => {
    for (const request of [
      get("/auth/google/start"),
      get("/auth/google/callback?code=x&state=y"),
      post("/auth/google/link"),
    ]) {
      expect(handleLoginNotConfigured(request, { WEB_ORIGIN: webOrigin })?.status).toBe(503);
      const response = handleLoginNotConfigured(request, { WEB_ORIGIN: webOrigin });
      expect(response?.headers.get("access-control-allow-origin")).toBe(webOrigin);
      expect(await response?.json()).toMatchObject({ _tag: "NotConfigured" });
      // A client id without its secret is not enough.
      expect(
        handleLoginNotConfigured(request, {
          WEB_ORIGIN: webOrigin,
          GOOGLE_CLIENT_ID: "synthetic-google-client-id",
        })?.status,
      ).toBe(503);
    }
  });

  it("passes the Google routes through once both are set, and never blocks passkeys", () => {
    const env = {
      WEB_ORIGIN: webOrigin,
      GOOGLE_CLIENT_ID: "synthetic-google-client-id",
      GOOGLE_CLIENT_SECRET: "synthetic-google-client-secret",
    };
    expect(handleLoginNotConfigured(get("/auth/google/start"), env)).toBeUndefined();
    expect(
      handleLoginNotConfigured(post("/auth/passkey/options"), { WEB_ORIGIN: webOrigin }),
    ).toBeUndefined();
    expect(handleLoginNotConfigured(post("/links"), { WEB_ORIGIN: webOrigin })).toBeUndefined();
  });
});
