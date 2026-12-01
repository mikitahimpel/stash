import { enableAutoUnmount, RouterLinkStub } from "@vue/test-utils";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as LinkEvent from "@stash/contracts-domain/link-event";
import * as TabPatches from "@stash/web-api-client/tab-patches";
import * as Schema from "effect/Schema";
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

  it("switches a device between View only and Control browser (#196)", async () => {
    const { body, calls, click } = await mountDevices();
    const selected = () => body.find("[data-test=device-mode] [aria-checked=true]").text();
    expect(selected()).toBe("View only");
    expect(body.find("[data-test=device-mode-hint]").text()).toContain("changes nothing");

    const control = body
      .findAll("[data-test=device-mode] [role=radio]")
      .find((segment) => segment.text() === "Control browser");
    await control!.trigger("click");
    await settle();
    expect(calls).toEqual(["set d1 control"]);
    await vi.waitFor(() => expect(selected()).toBe("Control browser"));
    expect(body.find("[data-test=device-mode-hint]").text()).toContain("close its tabs");

    // Choosing the mode it has already sends nothing.
    await click("[data-test=device-mode] [aria-checked=true]");
    expect(calls).toEqual(["set d1 control"]);
  });

  it("brings the old mode back and says so when the change fails", async () => {
    const { body, calls } = await mountDevices({ failUpdate: 404 });
    const segments = body.findAll("[data-test=device-mode] [role=radio]");
    await segments[1]!.trigger("click");
    await settle();
    expect(calls).toEqual(["set d1 control"]);
    await vi.waitFor(() =>
      expect(body.find("[data-test=device-mode-error]").text()).toContain("Couldn't change it"),
    );
    expect(body.find("[data-test=device-mode] [aria-checked=true]").text()).toBe("View only");
  });

  it("says since when a silent device has not reported, with Reconnect and Remove (#224)", async () => {
    const { body, calls, click } = await mountDevices({ silent: true });
    const row = body.find("[data-test=device]");
    expect(row.find("[data-test=device-silent]").text()).toBe("Not reporting since 22 Nov");
    expect(row.find("[data-test=new-token]").exists()).toBe(false);
    expect(
      row
        .findAllComponents(RouterLinkStub)
        .map((link: { props: (name: string) => unknown }) => link.props("to"))
        .at(-1),
    ).toEqual({ name: "settings-devices", query: { guide: "extension" } });

    await click("[data-test=remove-device]");
    expect(body.find("[role=alertdialog]").text()).toContain("Remove Work laptop?");
    expect(calls).toEqual([]);
    await click("[data-test=confirm]");
    expect(calls).toEqual(["remove d1"]);
    await vi.waitFor(() => expect(body.find("[data-test=no-devices]").exists()).toBe(true));
  });

  it("shows a mode changed elsewhere at once, from the live stream", async () => {
    const { body, registry } = await mountDevices();
    const selected = () => body.find("[data-test=device-mode] [aria-checked=true]").text();
    expect(selected()).toBe("View only");
    TabPatches.recordDevice(
      registry,
      Schema.decodeUnknownSync(LinkEvent.DeviceUpdated)({
        type: "device.updated",
        at: "2026-01-06T00:00:00.000Z",
        device: Fixtures.device("d1", "Work laptop", "zen", "control"),
      }),
    );
    await settle();
    expect(selected()).toBe("Control browser");
  });

  it("says so when there are no devices", async () => {
    const { wrapper } = await mountDevices({ empty: true });
    expect(wrapper.find("[data-test=no-devices]").text()).toContain("No devices");
  });
});
