import * as Context from "effect/Context";
import * as Layer from "effect/Layer";
import type * as Effect from "effect/Effect";
import { tryCall, type BrowserError } from "./browser-error.ts";

/**
 * Safari ignores the application id of `runtime.sendNativeMessage`: a Safari Web Extension only
 * ever talks to the app that contains it (on iPhone, Stash's `SafariWebExtensionHandler`). The
 * argument is still required, so it names that app. It is fixed on purpose and doesn't follow
 * `STASH_BUNDLE_ID` in `apps/ios/project.yml`: a build with another bundle id works unchanged.
 */
export const applicationId = "link.seelater.ios";

/**
 * The native app that contains the extension (Safari on iPhone). Each request is one message to
 * the app's extension handler and its one answer. Needs the `nativeMessaging` permission.
 */
export class HostApp extends Context.Service<
  HostApp,
  {
    /** Sends `message` and returns the app's answer, still to be decoded. */
    readonly request: (message: unknown) => Effect.Effect<unknown, BrowserError>;
  }
>()("@stash/ext-platform/HostApp") {}

/** The live service, backed by `browser.runtime.sendNativeMessage`. */
export const layer: Layer.Layer<HostApp> = Layer.succeed(HostApp)({
  request: (message) =>
    tryCall("runtime.sendNativeMessage", () =>
      browser.runtime.sendNativeMessage(applicationId, message),
    ),
});
