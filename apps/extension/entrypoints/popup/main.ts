import * as Live from "@stash/ext-platform/live";
import * as PopupActions from "@stash/ext-popup/popup-actions";
import PopupPage from "@stash/ext-popup/popup-page";
import * as ManagedRuntime from "effect/ManagedRuntime";
import { createApp } from "vue";

createApp(PopupPage, { actions: PopupActions.make(ManagedRuntime.make(Live.layer)) }).mount("#app");
