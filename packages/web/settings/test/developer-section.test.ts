import { enableAutoUnmount } from "@vue/test-utils";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { afterEach, describe, expect, it } from "vitest";
import DeveloperSection from "../src/developer/developer-section.vue";
import * as Fixtures from "./fixtures.ts";
import { type Mounted, mountSection } from "./mount-section.ts";

enableAutoUnmount(afterEach);

let registry: AtomRegistry.AtomRegistry | undefined;
afterEach(() => {
  registry?.dispose();
  registry = undefined;
});

const mountDeveloper = async (
  options: Parameters<typeof mountSection>[1] = {},
): Promise<Mounted> => {
  const mounted = await mountSection(DeveloperSection, options);
  registry = mounted.registry;
  return mounted;
};

describe("Settings → Developer", () => {
  it("lists the API tokens by what they are for", async () => {
    const { wrapper } = await mountDeveloper();
    expect(wrapper.find("section").attributes("aria-label")).toBe("API tokens");
    const tokens = wrapper.findAll("[data-test=token]");
    expect(tokens).toHaveLength(1);
    expect(tokens[0]?.text()).toContain("Work laptop");
    expect(tokens[0]?.text()).toContain("created 2026-01-02");
  });

  it("revokes a token only after confirming", async () => {
    const { wrapper, body, calls, click } = await mountDeveloper();

    await click("[data-test=revoke-token]");
    expect(body.find("[role=alertdialog]").text()).toContain("Work laptop");
    await click("[data-test=cancel-revoke]");
    expect(calls).toEqual([]);
    expect(body.find("[role=alertdialog]").exists()).toBe(false);

    await click("[data-test=revoke-token]");
    await click("[data-test=confirm-revoke]");

    expect(calls).toEqual(["revoke t1"]);
    expect(body.find("[role=alertdialog]").exists()).toBe(false);
    const token = wrapper.find("[data-test=token]");
    expect(token.find("[data-test=revoked]").text()).toBe("revoked 2026-01-03");
    expect(token.find("[data-test=revoke-token]").exists()).toBe(false);
  });

  it("lists the MCP connector's token by name and revokes it", async () => {
    const { wrapper, body, calls, click } = await mountDeveloper({
      tokens: [Fixtures.token("t1", null, { name: "Claude (MCP)" })],
    });
    expect(wrapper.find("[data-test=token]").text()).toContain("Claude (MCP)");

    await click("[data-test=revoke-token]");
    expect(body.find("[role=alertdialog]").text()).toContain("Claude (MCP)");
    await click("[data-test=confirm-revoke]");
    expect(calls).toEqual(["revoke t1"]);
    expect(wrapper.find("[data-test=token] [data-test=revoked]").exists()).toBe(true);
  });

  it("says so when there are no tokens", async () => {
    const { wrapper } = await mountDeveloper({ empty: true });
    expect(wrapper.find("[data-test=no-tokens]").text()).toContain("No tokens");
  });
});
