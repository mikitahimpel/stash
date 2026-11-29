import type { RouteRecordRaw } from "vue-router";

/** The anchor of the "Devices & connections" section, from when Settings was one page. */
export const connectionsHash = "#connections";

/** The route of Settings → Devices & connections (mounted by `@stash/web-settings`). */
export const settingsDevices = "settings-devices";

/**
 * Connect is the Devices & connections section of Settings (`connect-section.vue`, mounted by
 * `@stash/web-settings`). `/connect` and `/connect?guide=iphone|extension|mac|claude`, which the
 * guides, the docs and the extension link to, go to that section with the same guide open.
 * `/connect/extension?code=…` is the page the extension opens to be approved.
 */
export const routes: ReadonlyArray<RouteRecordRaw> = [
  {
    path: "/connect",
    name: "connect",
    redirect: (to) => ({ name: settingsDevices, query: to.query }),
  },
  {
    path: "/connect/extension",
    name: "connect-extension",
    component: () => import("./pair/connect-extension-page.vue"),
    props: (route) => ({
      code: typeof route.query.code === "string" ? route.query.code : undefined,
    }),
  },
];
