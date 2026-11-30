import { describe, expect, it } from "vitest";
import { handleLoginNotConfigured } from "../src/login-not-configured.ts";

const site = "https://stash.example.com";
const legacy = "https://stash-mcp.example-account.workers.dev";
const get = (at: string, path: string) => new Request(`${at}${path}`);

describe("handleLoginNotConfigured", () => {
  it("keeps the sign-in pages on the web app's own host", () => {
    const env = { MCP_ORIGIN: site, WEB_ORIGIN: site };
    expect(handleLoginNotConfigured(get(site, "/authorize"), env)).toBeUndefined();
    expect(handleLoginNotConfigured(get(site, "/authorize/session?state=x"), env)).toBeUndefined();
  });

  it("answers 503 on the old host, naming the site's address", async () => {
    const env = { MCP_ORIGIN: site, WEB_ORIGIN: site };
    for (const path of ["/authorize", "/authorize/session?state=x"]) {
      const response = handleLoginNotConfigured(get(legacy, path), env);
      expect(response?.status).toBe(503);
      expect(await response?.text()).toContain(`${site}/mcp`);
    }
  });

  it("answers 503 on a deployment without the site's own domain", async () => {
    const env = { MCP_ORIGIN: legacy, WEB_ORIGIN: "https://stash-web.example-account.workers.dev" };
    const response = handleLoginNotConfigured(get(legacy, "/authorize"), env);
    expect(response?.status).toBe(503);
    expect(await response?.text()).toContain("own domain");
  });

  it("keeps the OAuth metadata, registration, token and MCP endpoints everywhere", () => {
    const env = { MCP_ORIGIN: legacy };
    for (const path of ["/.well-known/oauth-authorization-server", "/register", "/token", "/mcp"]) {
      expect(handleLoginNotConfigured(get(legacy, path), env)).toBeUndefined();
    }
    expect(handleLoginNotConfigured(get(legacy, "/authorizex"), env)).toBeUndefined();
  });
});
