import * as AtomVue from "@effect/atom-vue";
import * as ConnectRoutes from "@stash/web-connect/routes";
import * as ApiTesting from "@stash/web-api-client/testing";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import { createMemoryHistory, createRouter, RouterView } from "vue-router";
import * as Routes from "../src/routes.ts";
import * as SettingsSections from "../src/settings-sections.ts";
import { connectInfo } from "./mount-section.ts";

enableAutoUnmount(afterEach);

let registry: AtomRegistry.AtomRegistry | undefined;
afterEach(() => {
  registry?.dispose();
  registry = undefined;
});

const account = (role: "owner" | "member") => ({
  id: "user-1",
  displayName: "Synthetic person",
  role,
  createdAt: "2026-01-01T00:00:00.000Z",
  dailyAiQuota: null,
  ai: { dailyQuota: null, usedToday: 0, waiting: 0, resetsAt: "2026-01-03T00:00:00.000Z" },
});

const router = () => {
  const app = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: "/", component: { render: () => null } }, ...Routes.routes],
  });
  Routes.installRedirects(app);
  return app;
};

const mountAt = async (path: string, role: "owner" | "member" = "owner") => {
  registry = ApiTesting.makeRegistry({
    "GET /members/me": () => ApiTesting.json(account(role)),
    "GET /members": () => ApiTesting.json([]),
    "GET /invites": () => ApiTesting.json([]),
    "GET /devices": () => ApiTesting.json([]),
    "GET /tokens": () => ApiTesting.json([]),
    "GET /devices/activity": () => ApiTesting.json([]),
    "GET /connect/info": () => ApiTesting.json(connectInfo),
    "GET /tabs": () => ApiTesting.json({ devices: [] }),
    "GET /auth/methods": () =>
      ApiTesting.json({ passkeys: [], accounts: [], providers: { google: false, github: false } }),
  });
  const app = router();
  await app.push(path);
  const wrapper = mount(defineComponent({ render: () => h(RouterView) }), {
    global: { plugins: [app], provide: { [AtomVue.registryKey]: registry } },
  });
  await vi.waitFor(async () => {
    await flushPromises();
    expect(wrapper.find("[data-section=account]").exists()).toBe(true);
  });
  await vi.waitFor(async () => {
    await flushPromises();
    expect(wrapper.find("li[aria-hidden=true]").exists()).toBe(false);
  });
  return { wrapper, router: app };
};

const items = (wrapper: ReturnType<typeof mount>) =>
  wrapper.findAll("nav[aria-label='Settings sections'] a").map((a) => a.text());

describe("Settings sections", () => {
  it("lists every section for the owner, the first one open at /settings", async () => {
    const { wrapper } = await mountAt("/settings");
    expect(items(wrapper)).toEqual(["Account", "Devices & connections", "Members", "Developer"]);
    expect(wrapper.find("[aria-current=page]").text()).toBe("Account");
    expect(wrapper.findAll("h1").map((heading) => heading.text())).toEqual(["Settings"]);
    await vi.waitFor(() =>
      expect(wrapper.find("[data-test=display-name]").text()).toBe("Synthetic person"),
    );
    // The list alone is the page on a phone: there is no way back from it.
    expect(wrapper.find("[data-action=back]").exists()).toBe(false);
  });

  it("shows a member no Members section", async () => {
    const { wrapper } = await mountAt("/settings", "member");
    expect(items(wrapper)).toEqual(["Account", "Devices & connections", "Developer"]);
  });

  it("opens a section from the list, with a way back to the list on a phone", async () => {
    const { wrapper, router } = await mountAt("/settings");
    await wrapper.find("[data-section=developer] a").trigger("click");
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe("/settings/developer"));
    await vi.waitFor(() => expect(wrapper.find("[data-test=tokens]").exists()).toBe(true));
    expect(wrapper.find("[aria-current=page]").text()).toBe("Developer");
    expect(wrapper.find("[data-action=back]").attributes("href")).toBe("/settings");
    // On a phone the section's name is the page's title; from `sm` up it stays Settings.
    expect(wrapper.find("[data-slot=page-header-phone-title]").text()).toBe("Developer");
    expect(wrapper.find("[data-slot=page-header-title]").text()).toBe("Settings");
  });

  it.each([
    ["/settings#connections", "/settings/devices"],
    ["/settings?guide=mac", "/settings/devices?guide=mac"],
    ["/settings#security", "/settings/account"],
  ])("leads %s to its section also from /settings itself", async (to, landed) => {
    const app = router();
    await app.push("/settings");
    // The same route with another hash or query: no route is entered, the guard still runs.
    await app.push(to);
    expect(app.currentRoute.value.fullPath).toBe(landed);
  });

  it.each([
    ["/settings?guide=mac", "/settings/devices?guide=mac"],
    ["/settings#connections", "/settings/devices"],
    ["/settings#security", "/settings/account"],
    ["/settings?signin=google_taken", "/settings/account?signin=google_taken"],
    ["/settings", "/settings"],
  ])("leads the old address %s to %s", async (from, to) => {
    const app = router();
    await app.push(from);
    expect(app.currentRoute.value.fullPath).toBe(to);
  });

  it.each([
    ["/settings?guide=mac", "/settings/devices?guide=mac"],
    ["/settings", "/settings"],
  ])("finds the section of %s as %s", (from, to) => {
    const resolved = router().resolve(from);
    const target = Routes.legacyTarget(resolved);
    expect(target === undefined ? resolved.fullPath : router().resolve(target).fullPath).toBe(to);
  });

  it("names Devices & connections as the Connect guides do", () => {
    expect(SettingsSections.devices.name).toBe(ConnectRoutes.settingsDevices);
    expect(router().resolve({ name: ConnectRoutes.settingsDevices }).path).toBe(
      "/settings/devices",
    );
  });
});
