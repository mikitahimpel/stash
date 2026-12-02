import * as SaveAllAndCloseActions from "@stash/ext-capture/save-all-and-close-actions";
import SaveAllAndClosePage from "@stash/ext-capture/save-all-and-close-page";
import * as Live from "@stash/ext-platform/live";
import * as ManagedRuntime from "effect/ManagedRuntime";
import { createApp } from "vue";

createApp(SaveAllAndClosePage, SaveAllAndCloseActions.make(ManagedRuntime.make(Live.layer))).mount(
  "#app",
);
