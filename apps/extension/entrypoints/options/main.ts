import * as BuildOrigin from "@stash/ext-build/build-origin";
import * as OptionsActions from "@stash/ext-options/options-actions";
import OptionsPage from "@stash/ext-options/options-page";
import * as Live from "@stash/ext-platform/live";
import * as ManagedRuntime from "effect/ManagedRuntime";
import { createApp } from "vue";

// The Stash this bundle was built for (`wxt.config.ts`), or `""` when the build had none.
const builtInOrigin = BuildOrigin.normalize(import.meta.env.STASH_WEB_ORIGIN);

createApp(OptionsPage, {
  actions: OptionsActions.make(ManagedRuntime.make(Live.layer), builtInOrigin),
}).mount("#app");
