import * as AtomVue from "@effect/atom-vue";
import * as ApiTesting from "@stash/web-api-client/testing";
import type * as Invite from "@stash/contracts-domain/invite";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import type * as HttpClientRequest from "effect/http/HttpClientRequest";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { afterEach, describe, expect, it } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";
import LoginPage from "../src/login-page.vue";
import * as Routes from "../src/routes.ts";

enableAutoUnmount(afterEach);

let registry: AtomRegistry.AtomRegistry | undefined;
afterEach(() => {
  registry?.dispose();
  registry = undefined;
});

/** Lets stub responses and Effect fibers settle. */
const settle = async () => {
  for (let i = 0; i < 5; i++) await flushPromises();
};

/** The JSON a stubbed request was sent with. */
const bodyOf = (request: HttpClientRequest.HttpClientRequest): unknown =>
  request.body._tag === "Uint8Array" ? JSON.parse(new TextDecoder().decode(request.body.body)) : {};

// Mounts the login page against a stub api that records every invite check.
const mountPage = async (
  options: {
    /** The invite of an invite link, and what the api says about it. */
    readonly invite?: string | null;
    readonly inviteCheck?: () => Response;
  } = {},
) => {
  const checks: Array<unknown> = [];
  registry = ApiTesting.makeRegistry({
    "GET /auth/providers": () => ApiTesting.json({ google: true }),
    "POST /invites/check": (request) => {
      checks.push(bodyOf(request));
      return options.inviteCheck?.() ?? ApiTesting.json({ expiresAt: "2026-02-01T00:00:00.000Z" });
    },
  });
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: "/", name: "links", component: { template: "<h1>Links</h1>" } },
      ...Routes.routes,
    ],
  });
  await router.push("/login");
  const wrapper = mount(LoginPage, {
    ...(options.invite === undefined
      ? {}
      : { props: { invite: options.invite as Invite.InviteToken | null } }),
    global: { plugins: [router], provide: { [AtomVue.registryKey]: registry } },
  });
  await settle();
  return { wrapper, checks };
};

describe("login page", () => {
  it("offers a passkey and Google, and nothing else", async () => {
    const { wrapper } = await mountPage();
    expect(wrapper.findAll("button").map((button) => button.text())).toEqual([
      "Continue with passkey",
      "Continue with Google",
    ]);
    expect(wrapper.text()).not.toMatch(/github/i);
  });
});

// An invite link (`/invite/<token>`) opens the login page with the invite (#177).
describe("login page opened by an invite link", () => {
  const token = "t".repeat(43);

  it("is a public route that hands the token to the page, and only a well-formed one", () => {
    const route = Routes.routes.find((candidate) => candidate.name === Routes.invite);
    expect(route?.path).toBe("/invite/:token");
    expect(route?.meta).toEqual({ public: true });
    expect(Routes.inviteOf({ token })).toBe(token);
    expect(Routes.inviteOf({ token: "short" })).toBeUndefined();
    expect(Routes.inviteOf({ token: `${token}/../x` })).toBeUndefined();
  });

  it("says the visitor is invited", async () => {
    const { wrapper, checks } = await mountPage({ invite: token });
    expect(checks).toEqual([{ token }]);
    const line = wrapper.find("[data-test=invite]");
    expect(line.attributes("data-state")).toBe("open");
    expect(line.text()).toContain("You were invited to Stash");
  });

  it("says so when the invite no longer works, and still lets an existing account sign in", async () => {
    const { wrapper } = await mountPage({
      invite: token,
      inviteCheck: () => ApiTesting.json({ _tag: "NotFound", resource: "invite", id: "" }, 404),
    });
    const line = wrapper.find("[data-test=invite]");
    expect(line.attributes("data-state")).toBe("closed");
    expect(line.attributes("role")).toBe("alert");
    expect(line.text()).toContain("no longer works");
    expect(wrapper.find("[data-test=passkey]").exists()).toBe(true);
  });

  it("treats a malformed link as an invite that does not work, without asking the api", async () => {
    const { wrapper, checks } = await mountPage({ invite: null });
    expect(checks).toEqual([]);
    expect(wrapper.find("[data-test=invite]").attributes("data-state")).toBe("closed");
  });

  it("the plain login page shows no invite line and asks about no invite", async () => {
    const { wrapper, checks } = await mountPage();
    expect(wrapper.find("[data-test=invite]").exists()).toBe(false);
    expect(checks).toEqual([]);
  });
});
