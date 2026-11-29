import * as ConnectStatus from "@stash/web-connect/connect-status";
import * as ConnectRoutes from "@stash/web-connect/routes";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import type { RouteLocationNormalized, RouteLocationRaw, RouteRecordRaw } from "vue-router";
import * as SettingsSections from "./settings-sections.ts";

const layout = () => import("./settings-layout.vue");
const accountPage = () => import("./account/account-section.vue");
const devicesPage = () => import("./devices/devices-section.vue");
const membersPage = () => import("./members/members-section.vue");
const developerPage = () => import("./developer/developer-section.vue");

const isSource = (value: unknown): value is ConnectStatus.Source =>
  typeof value === "string" && (ConnectStatus.sources as ReadonlyArray<string>).includes(value);

/**
 * Where an address of the one-page Settings leads now: a guide (`/settings?guide=mac`) or the
 * `#connections` anchor to Devices & connections, `#security` and the Google link's
 * `?signin=` answer to Account. `undefined` keeps `/settings` itself.
 */
export const legacyTarget = (
  to: Pick<RouteLocationNormalized, "query" | "hash">,
): RouteLocationRaw | undefined => {
  if (isSource(to.query.guide) || to.hash === ConnectRoutes.connectionsHash) {
    const query = isSource(to.query.guide) ? { guide: to.query.guide } : {};
    return { name: SettingsSections.devices.name, query };
  }
  if (to.hash === "#security" || to.query.signin !== undefined) {
    return { name: SettingsSections.account.name, query: to.query };
  }
  return undefined;
};

/**
 * Settings, one address per section (`settings-sections.ts`). `/settings` is the list of
 * sections on a phone and the first section beside it from `sm` up. On Devices & connections,
 * `?guide=iphone|extension|mac|claude` opens that guide in place (`/connect?guide=…` leads there).
 */
export const routes: ReadonlyArray<RouteRecordRaw> = [
  {
    path: "/settings",
    component: layout,
    children: [
      {
        path: "",
        name: "settings",
        component: accountPage,
        beforeEnter: (to) => legacyTarget(to) ?? true,
      },
      {
        path: SettingsSections.account.path,
        name: SettingsSections.account.name,
        component: accountPage,
      },
      {
        path: SettingsSections.devices.path,
        name: SettingsSections.devices.name,
        component: devicesPage,
        props: (route) => (isSource(route.query.guide) ? { guide: route.query.guide } : {}),
      },
      {
        path: SettingsSections.members.path,
        name: SettingsSections.members.name,
        component: membersPage,
      },
      {
        path: SettingsSections.developer.path,
        name: SettingsSections.developer.name,
        component: developerPage,
      },
    ],
  },
];

/** Loads the layout and the sections' code ahead of the first visit. */
export const preload = (): void => {
  void layout();
  void accountPage();
  void devicesPage();
  void membersPage();
  void developerPage();
};

/** Loads the code and first data of Settings, for when the pointer is on its menu item. */
export const prefetch = (registry: AtomRegistry.AtomRegistry): void => {
  preload();
  void import("./settings-prefetch.ts").then((module) => module.run(registry));
};
