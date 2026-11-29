import * as AtomVue from "@effect/atom-vue";
import * as ApiTesting from "@stash/web-api-client/testing";
import * as Unauthenticated from "@stash/web-api-client/unauthenticated";
import { DOMWrapper, enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import * as Effect from "effect/Effect";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMemoryHistory, createRouter, RouterView } from "vue-router";
import * as AuthGuard from "../src/auth-guard.ts";
import AccountMenu from "../src/account-menu.vue";
import * as Routes from "../src/routes.ts";

enableAutoUnmount(afterEach);

const user = () => ApiTesting.json({ kind: "user" });

// Opens the account menu and picks Sign out. The menu teleports to <body>.
const signOut = async (wrapper: ReturnType<typeof mount>) => {
  await wrapper.find("[data-test=account-menu]").trigger("keydown", { key: "Enter" });
  const body = new DOMWrapper(wrapper.element.ownerDocument.body);
  await body.find("[data-test=sign-out]").trigger("click");
};

const Page = { template: "<h1>Links</h1>" };

// A stub api whose `GET /auth/me` answers with whatever `session.me` is at the time.
const setup = (
  session: { me: () => Response | Effect.Effect<Response> },
  routes: ApiTesting.Routes = {},
) => {
  const registry = ApiTesting.makeRegistry({ "GET /auth/me": () => session.me(), ...routes });
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: "/", redirect: "/links" },
      { path: "/links", name: "links", component: Page },
      { path: "/search", name: "search", component: Page },
      { path: "/gallery", name: "gallery", component: Page, meta: { public: true } },
      ...Routes.routes,
    ],
  });
  const remove = AuthGuard.install(router, registry);
  return { registry, router, remove };
};

const mountApp = (
  registry: AtomRegistry.AtomRegistry,
  router: ReturnType<typeof setup>["router"],
) =>
  mount(RouterView, {
    global: { plugins: [router], provide: { [AtomVue.registryKey]: registry } },
  });

describe("auth guard", () => {
  it("renders a guarded route when me succeeds", async () => {
    const { registry, router } = setup({ me: user });
    await router.push("/links");
    const wrapper = mountApp(registry, router);
    await flushPromises();
    expect(router.currentRoute.value.name).toBe("links");
    expect(wrapper.find("h1").text()).toBe("Links");
    registry.dispose();
  });

  it("redirects a guarded route to the login page when me fails", async () => {
    const { registry, router } = setup({ me: () => ApiTesting.unauthorized() });
    await router.push("/links");
    const wrapper = mountApp(registry, router);
    await flushPromises();
    expect(router.currentRoute.value.name).toBe("login");
    expect(wrapper.find("[data-test=passkey]").text()).toBe("Continue with passkey");
    registry.dispose();
  });

  it("trusts a cached me, refreshes it in the background, and goes to login on its 401", async () => {
    let asked = 0;
    const session: { me: () => Response | Effect.Effect<Response> } = { me: user };
    const { registry, router } = setup({
      me: () => {
        asked++;
        return session.me();
      },
    });
    await router.push("/links");
    expect(asked).toBe(1);
    let answer: () => void = () => {};
    const answered = new Promise<void>((resolve) => (answer = resolve));
    session.me = () => Effect.promise(() => answered.then(() => ApiTesting.unauthorized()));
    // The cached answer lets the navigation through without waiting for the api.
    await router.push("/search");
    expect(router.currentRoute.value.name).toBe("search");
    // The refresh behind it answers 401.
    answer();
    await vi.waitFor(() =>
      expect(router.currentRoute.value.fullPath).toBe("/login?redirect=/search"),
    );
    expect(asked).toBe(2);
    registry.dispose();
  });

  it("keeps the page the user wanted, and returns there once signed in", async () => {
    const { registry, router } = setup({ me: () => ApiTesting.unauthorized() });
    await router.push("/search?q=rust");
    expect(router.currentRoute.value.name).toBe("login");
    expect(Routes.returnTo(router.currentRoute.value.query)).toBe("/search?q=rust");
    registry.dispose();
  });

  it("stays on the login page after a 401 even while a cached me says signed in", async () => {
    const { registry, router } = setup({ me: user });
    await router.push("/links");
    Unauthenticated.emit(registry);
    await vi.waitFor(() =>
      expect(router.currentRoute.value.fullPath).toBe("/login?redirect=/links"),
    );
    await flushPromises();
    expect(router.currentRoute.value.name).toBe("login");
    // Other guarded pages lead back to the login page too, until a sign-in completes.
    await router.push("/search");
    expect(router.currentRoute.value.fullPath).toBe("/login?redirect=/search");
    registry.dispose();
  });

  it("lets navigation go on when the api can't tell", async () => {
    const { registry, router } = setup({ me: () => new Response("oops", { status: 500 }) });
    await router.push("/links");
    expect(router.currentRoute.value.name).toBe("links");
    registry.dispose();
  });

  it("sends a signed-in user away from the login page", async () => {
    const { registry, router } = setup({ me: user });
    await router.push("/login");
    expect(router.currentRoute.value.name).toBe("links");
    registry.dispose();
  });

  it.each([
    ["signed in", user],
    ["signed out", ApiTesting.unauthorized],
  ])("opens other public routes without redirecting when %s", async (_, me) => {
    const { router } = setup({ me });
    await router.push("/gallery");
    expect(router.currentRoute.value.name).toBe("gallery");
  });

  it("goes to the login page on any later 401", async () => {
    const session = { me: user };
    const { registry, router } = setup(session);
    await router.push("/links");
    session.me = () => ApiTesting.unauthorized();
    Unauthenticated.emit(registry);
    await flushPromises();
    expect(router.currentRoute.value.fullPath).toBe("/login?redirect=/links");
    registry.dispose();
  });

  it("stops guarding once removed", async () => {
    const { registry, router, remove } = setup({ me: () => ApiTesting.unauthorized() });
    remove();
    await router.push("/links");
    Unauthenticated.emit(registry);
    await flushPromises();
    expect(router.currentRoute.value.name).toBe("links");
    registry.dispose();
  });
});

describe("logout from the account menu", () => {
  it("ends the session and shows the login page", async () => {
    const session = { me: user };
    let loggedOut = 0;
    const { registry, router } = setup(session, {
      "POST /auth/logout": () => {
        loggedOut++;
        session.me = () => ApiTesting.unauthorized();
        return new Response(null, { status: 204 });
      },
    });
    await router.push("/links");
    const wrapper = mount(AccountMenu, {
      attachTo: "body",
      global: { plugins: [router], provide: { [AtomVue.registryKey]: registry } },
    });
    await signOut(wrapper);
    await flushPromises();
    expect(loggedOut).toBe(1);
    expect(router.currentRoute.value.name).toBe("login");
    registry.dispose();
  });

  it("names who is signed in at the top of the menu, and Sign out last", async () => {
    const { registry, router } = setup({ me: user });
    await router.push("/links");
    const wrapper = mount(AccountMenu, {
      attachTo: "body",
      props: { heading: "Ada Example" },
      slots: { default: '<div role="menuitem" data-test="entry">Settings</div>' },
      global: { plugins: [router], provide: { [AtomVue.registryKey]: registry } },
    });
    await flushPromises();
    await wrapper.find("[data-test=account-menu]").trigger("keydown", { key: "Enter" });
    const body = new DOMWrapper(wrapper.element.ownerDocument.body);
    await vi.waitFor(() => expect(body.find("[data-test=account-name]").exists()).toBe(true));
    const order = body
      .findAll("[data-test=account-name], [data-test=entry], [data-test=sign-out]")
      .map((element) => element.attributes("data-test"));
    expect(order).toEqual(["account-name", "entry", "sign-out"]);
    expect(body.find("[data-test=account-name]").text()).toBe("Ada Example");
    // No login in the session: the avatar shows the name's initial.
    expect(wrapper.find("[data-test=account-menu]").text()).toBe("A");
    registry.dispose();
  });

  it("shows the login page when the session was already gone", async () => {
    const session = { me: user };
    const { registry, router } = setup(session, {
      "POST /auth/logout": () => ApiTesting.unauthorized(),
    });
    await router.push("/links");
    session.me = () => ApiTesting.unauthorized();
    const wrapper = mount(AccountMenu, {
      attachTo: "body",
      global: { plugins: [router], provide: { [AtomVue.registryKey]: registry } },
    });
    await signOut(wrapper);
    await flushPromises();
    expect(router.currentRoute.value.name).toBe("login");
    registry.dispose();
  });
});

describe("Routes.returnTo", () => {
  it.each([
    [{ redirect: "/open-now" }, "/open-now"],
    [{}, "/"],
    [{ redirect: "//evil.example.com" }, "/"],
    [{ redirect: "https://evil.example.com" }, "/"],
    [{ redirect: ["/a", "/b"] }, "/"],
  ])("returns to %j as %s", (query, path) => {
    expect(Routes.returnTo(query)).toBe(path);
  });
});
