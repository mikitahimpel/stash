import * as FetchHttpClient from "effect/http/FetchHttpClient";
import type * as HttpClient from "effect/http/HttpClient";
import * as Layer from "effect/Layer";
import * as ExtensionConfig from "./extension-config.ts";
import * as ExtensionPages from "./extension-pages.ts";
import * as HostApp from "./host-app.ts";
import * as StashApiClient from "./stash-api-client.ts";
import * as ToolbarAction from "./browser-action.ts";
import * as Alarms from "./browser-alarms.ts";
import * as Commands from "./browser-commands.ts";
import * as Spaces from "./browser-spaces.ts";
import * as Storage from "./browser-storage.ts";
import * as Tabs from "./browser-tabs.ts";
import * as Windows from "./browser-windows.ts";
import * as Workspaces from "./browser-workspaces.ts";

/**
 * Every extension platform service, provided by the browser. `apps/extension` provides this
 * layer in each entrypoint. The manifest needs the `tabs`, `storage`, `alarms` and
 * `contextualIdentities` permissions, host permission for the API origin and a toolbar button (`browser_action`).
 *
 * - `Tabs`, `Windows`, `Storage`, `Alarms`, `Commands`, `Workspaces`, `TabGroups`, `Containers`,
 *   `ToolbarAction`, `ExtensionPages`: `browser.*` (`tabGroups` and `contextualIdentities` are
 *   feature-detected).
 * - `SpaceOf`: built on `Workspaces`, `TabGroups` and `Containers`; `OpenInSpace`: on `Tabs` and `TabGroups`.
 * - `HttpClient` (`effect/http/HttpClient`): backed by `fetch`.
 * - `ExtensionConfig`, `StashApiClient`: built on `Storage` and `HttpClient`.
 */
export type Services =
  | Tabs.Tabs
  | Windows.Windows
  | Storage.Storage
  | Alarms.Alarms
  | Commands.Commands
  | Workspaces.Workspaces
  | Spaces.TabGroups
  | Spaces.Containers
  | Spaces.SpaceOf
  | Spaces.OpenInSpace
  | ToolbarAction.ToolbarAction
  | ExtensionPages.ExtensionPages
  | HttpClient.HttpClient
  | ExtensionConfig.ExtensionConfig
  | StashApiClient.StashApiClient;

export const layerHttpClient: Layer.Layer<HttpClient.HttpClient> = FetchHttpClient.layer;

const browserLayer = Layer.mergeAll(
  Tabs.layer,
  Windows.layer,
  Storage.layer,
  Alarms.layer,
  Commands.layer,
  Workspaces.layer,
  Spaces.layerTabGroups,
  Spaces.layerContainers,
  ToolbarAction.layer,
  ExtensionPages.layer,
  layerHttpClient,
);

export const layer: Layer.Layer<Services> = StashApiClient.layer.pipe(
  Layer.provideMerge(ExtensionConfig.layer),
  Layer.provideMerge(Layer.mergeAll(Spaces.layer, Spaces.layerOpenInSpace)),
  Layer.provideMerge(browserLayer),
);

/**
 * Every service of `layer`, for the Safari Web Extension inside the iPhone app. The config comes
 * from that app (`ExtensionConfig.layerHostApp`, over `HostApp`), not from extension storage; the
 * rest is the same `browser.*` code, with the APIs Safari lacks (tab groups, containers) feature
 * detected as in any browser without them. Needs the `nativeMessaging` permission.
 */
export const layerSafari: Layer.Layer<Services> = StashApiClient.layer.pipe(
  Layer.provideMerge(ExtensionConfig.layerHostApp.pipe(Layer.provide(HostApp.layer))),
  Layer.provideMerge(Layer.mergeAll(Spaces.layer, Spaces.layerOpenInSpace)),
  Layer.provideMerge(browserLayer),
);
