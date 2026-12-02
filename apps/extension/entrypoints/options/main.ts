import * as OptionsActions from "@stash/ext-options/options-actions";
import OptionsPage from "@stash/ext-options/options-page";
import * as Live from "@stash/ext-platform/live";
import * as ManagedRuntime from "effect/ManagedRuntime";
import { createApp } from "vue";
import * as BuildOrigin from "../../build-origin.ts";

createApp(OptionsPage, {
  actions: OptionsActions.make(ManagedRuntime.make(Live.layer), BuildOrigin.builtIn()),
}).mount("#app");
