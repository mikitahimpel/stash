import { Schema } from "effect";
import * as Device from "./device.ts";
import * as Link from "./link.ts";
import * as Tab from "./tab.ts";
import * as Timestamp from "./timestamp.ts";

// What the live stream (`GET /events`, a WebSocket) carries: changes of links, the open tabs
// that a device reported, and changes of a device. The server sends each event as one
// text message holding its JSON. `at` is the server's clock, so a client that keeps the `at` of the
// last event it saw can ask for what it missed (`GET /links?updatedSince=<at>`) whatever its own
// clock says.

/** A link changed: enrichment finished, its metadata was filled, or a client edited it. */
export const LinkUpdated = Schema.Struct({
  type: Schema.Literal("link.updated"),
  at: Timestamp.Timestamp,
  /** The whole link as it is now, so a client replaces its copy and asks for nothing. */
  link: Link.Link,
}).annotate({ identifier: "LinkUpdated" });
export type LinkUpdated = typeof LinkUpdated.Type;

/** A link was deleted. */
export const LinkDeleted = Schema.Struct({
  type: Schema.Literal("link.deleted"),
  at: Timestamp.Timestamp,
  id: Link.LinkId,
}).annotate({ identifier: "LinkDeleted" });
export type LinkDeleted = typeof LinkDeleted.Type;

/**
 * A device reported its open tabs (`PUT /devices/:id/tabs`): the whole new set, which replaces the
 * device's previous one, and which of its tabs are saved. Devices report on every tab change
 * (debounced), so Open now shows what is open without asking again.
 */
export const TabsUpdated = Schema.Struct({
  type: Schema.Literal("tabs.updated"),
  at: Timestamp.Timestamp,
  device: Device.Device,
  snapshot: Tab.TabsSnapshot,
  /** The tabs of `snapshot` whose page is a stored link. */
  saved: Schema.Array(Tab.SavedTab),
}).annotate({ identifier: "TabsUpdated" });
export type TabsUpdated = typeof TabsUpdated.Type;

/**
 * A device changed (its mode, #196): the whole device as it is now, so Open now and Settings show
 * the actions it allows without asking again.
 */
export const DeviceUpdated = Schema.Struct({
  type: Schema.Literal("device.updated"),
  at: Timestamp.Timestamp,
  device: Device.Device,
}).annotate({ identifier: "DeviceUpdated" });
export type DeviceUpdated = typeof DeviceUpdated.Type;

/** The first message of every stream: it is open, and this is the server's time. */
export const StreamReady = Schema.Struct({
  type: Schema.Literal("stream.ready"),
  at: Timestamp.Timestamp,
}).annotate({ identifier: "StreamReady" });
export type StreamReady = typeof StreamReady.Type;

/** One message of the live stream, discriminated by `type`. */
export const LinkEvent = Schema.Union([
  LinkUpdated,
  LinkDeleted,
  TabsUpdated,
  DeviceUpdated,
  StreamReady,
]).annotate({ identifier: "LinkEvent" });
export type LinkEvent = typeof LinkEvent.Type;

/** A `LinkEvent` as the text of one stream message. */
export const LinkEventFromJson = Schema.fromJsonString(LinkEvent);

/**
 * The keep-alive of the stream, outside the events: a client that sends the text `ping` gets the
 * text `pong` back, and a client that gets none knows its connection is dead.
 */
export const ping = "ping";
export const pong = "pong";
