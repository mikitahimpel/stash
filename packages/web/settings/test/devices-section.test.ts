import { enableAutoUnmount, RouterLinkStub } from "@vue/test-utils";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { afterEach, describe, expect, it } from "vitest";
import DevicesSection from "../src/devices/devices-section.vue";
import * as SettingsAtoms from "../src/settings-atoms.ts";
import * as Fixtures from "./fixtures.ts";
import { type Mounted, mountSection, settle } from "./mount-section.ts";

enableAutoUnmount(afterEach);

let registry: AtomRegistry.AtomRegistry | undefined;
afterEach(() => {
  registry?.dispose();
  registry = undefined;
});

const mountDevices = async (options: Parameters<typeof mountSection>[1] = {}): Promise<Mounted> => {
  const mounted = await mountSection(DevicesSection, options);
  registry = mounted.registry;
  return mounted;
};

describe("Settings → Devices & connections", () => {
  it("holds the Connect sources, then the devices", async () => {
    const { wrapper, body } = await mountDevices();
    const section = wrapper.find("section#connections");
    expect(section.attributes("aria-label")).toBe("Devices & connections");
    expect(section.findAll("[data-source]").map((row) => row.attributes("data-source"))).toEqual([
      "iphone",
      "extension",
      "mac",
      "claude",
    ]);
    const devices = section.findAll("[data-test=device]");
    expect(devices).toHaveLength(1);
    expect(devices[0]?.text()).toContain("Work laptop");
    expect(devices[0]?.text()).toContain("Zen");
    // Setting up a source opens its guide in this section.
    expect(section.findComponent(RouterLinkStub).props("to")).toEqual({
      name: "settings-devices",
      query: { guide: "iphone" },
    });
    // The tokens live in Developer.
    expect(wrapper.find("[data-test=token]").exists()).toBe(false);
    expect(body.find("[role=dialog]").exists()).toBe(false);
  });

  it("opens the guide the URL names, in place", async () => {
    const { wrapper } = await mountDevices({ props: { guide: "claude" } });
    expect(wrapper.find("[data-source=claude] [data-guide=claude]").exists()).toBe(true);
    expect(wrapper.findAll("[data-guide]")).toHaveLength(1);
  });

  it("creates a token for a device and shows it once, then clears it on close", async () => {
    const { body, calls, click } = await mountDevices();
    const plaintext = Fixtures.plaintext("t2");
    const field = () => body.find<HTMLInputElement>("[data-test=token-plaintext]");

    await click("[data-test=new-token]");

    expect(calls).toEqual(["create token d1"]);
    expect(field().element.value).toBe(plaintext);
    expect(field().attributes("readonly")).toBeDefined();
    expect(body.find("[data-test=token-warning]").text()).toContain("only once");

    await click("[data-test=dismiss-token]");

    expect(field().exists()).toBe(false);
    expect(body.html()).not.toContain(plaintext);
    expect(AsyncResult.isInitial(registry!.get(SettingsAtoms.issueToken))).toBe(true);
  });

  it("clears the token when the dialog is closed with Escape", async () => {
    const { body, click } = await mountDevices();
    await click("[data-test=new-token]");
    const field = () => body.find<HTMLInputElement>("[data-test=token-plaintext]");
    expect(field().element.value).toBe(Fixtures.plaintext("t2"));

    await body.find("[role=dialog]").trigger("keydown", { key: "Escape" });
    await settle();

    expect(field().exists()).toBe(false);
    expect(AsyncResult.isInitial(registry!.get(SettingsAtoms.issueToken))).toBe(true);
  });

  it("copies the token through the platform Clipboard", async () => {
    const { body, copied, click } = await mountDevices();
    await click("[data-test=new-token]");
    await click("[data-test=copy-token]");
    expect(copied).toEqual([Fixtures.plaintext("t2")]);
    expect(body.find("[data-test=copy-token]").text()).toBe("Copied");
  });

  it("says so when there are no devices", async () => {
    const { wrapper } = await mountDevices({ empty: true });
    expect(wrapper.find("[data-test=no-devices]").text()).toContain("No devices");
  });
});
