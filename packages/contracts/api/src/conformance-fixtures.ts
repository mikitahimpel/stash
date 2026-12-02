import * as Command from "@stash/contracts-domain/command";
import * as Device from "@stash/contracts-domain/device";
import * as Digest from "@stash/contracts-domain/digest";
import * as Errors from "@stash/contracts-domain/errors";
import * as Link from "@stash/contracts-domain/link";
import * as LinkEvent from "@stash/contracts-domain/link-event";
import * as SignIn from "@stash/contracts-domain/sign-in";
import * as Space from "@stash/contracts-domain/space";
import * as User from "@stash/contracts-domain/user";
import { Schema } from "effect";
import * as LinksGroup from "./links-group.ts";
import * as SearchGroup from "./search-group.ts";
import * as Security from "./security.ts";
import * as TabsGroup from "./tabs-group.ts";

// Synthetic wire values for clients that are not TypeScript. `apps/codegen` writes them next to the
// generated Swift, and the Swift tests decode each one with the type generated for `schema` and
// encode it again, so a drift between the spec, the schemas and the Swift fails there. Every value
// goes through its schema here (decode, then encode), so it is what the server would send.

export type Fixture = {
  /** The component of `openapi.json` the value is an instance of. */
  readonly schema: string;
  readonly name: string;
  readonly value: unknown;
};

const at = "2026-01-02T03:04:05.000Z";
const later = "2026-01-03T04:05:06.000Z";
// Times with milliseconds: a client must write them back as read (`updatedSince` of a resync).
const editedAt = "2026-01-03T04:05:06.123Z";
const activeAt = "2026-01-03T04:05:06.987Z";

const fixture = <T, E>(
  schema: string,
  codec: Schema.Codec<T, E>,
  name: string,
  input: unknown,
): Fixture => {
  const decoded = Schema.decodeUnknownSync(codec)(input);
  return { schema, name, value: Schema.encodeSync(codec)(decoded) };
};

const device = {
  id: "device-1",
  name: "Synthetic iPhone",
  kind: "ios",
  mode: "control",
  createdAt: at,
};

const author = {
  name: "Synthetic Author",
  handle: "synthetic_author",
  avatarUrl: null,
  verified: false,
};

const quoted = {
  id: "200",
  url: "https://example.com/synthetic_author/status/200",
  author,
  text: "A quoted post",
  entities: [],
  createdAt: null,
  media: [],
  replyTo: null,
  counts: null,
  long: false,
};

const post = {
  state: "available",
  id: "100",
  url: "https://example.com/synthetic_author/status/100",
  author: { ...author, avatarUrl: "https://example.com/avatar.png", verified: true },
  text: "A post with a link example.com/a",
  entities: [{ kind: "link", start: 17, end: 30, url: "https://example.com/a" }],
  createdAt: at,
  media: [
    { kind: "photo", url: "https://example.com/photo.jpg", width: 1200, height: 800 },
    {
      kind: "gif",
      posterUrl: "https://example.com/poster.jpg",
      videoUrl: null,
      width: null,
      height: null,
      durationMs: null,
    },
  ],
  replyTo: "someone_else",
  counts: { likes: 3, replies: null },
  long: true,
  quoted,
};

/** A link right after its save: enrichment has filled nothing yet. */
const newLink = {
  id: "link-1",
  url: "https://example.com/a",
  canonicalUrl: null,
  title: null,
  status: "new",
  type: null,
  summary: null,
  language: null,
  imageUrl: null,
  author: null,
  tags: [],
  sourceDeviceId: null,
  createdAt: at,
  enrichedAt: null,
  updatedAt: at,
  space: null,
};

const enrichedLink = {
  ...newLink,
  id: "link-2",
  url: "https://example.com/synthetic_author/status/100",
  canonicalUrl: "https://example.com/synthetic_author/status/100",
  title: "A synthetic post",
  status: "seen",
  type: "article",
  summary: "A summary.",
  language: "en",
  imageUrl: "https://example.com/photo.jpg",
  author: "Synthetic Author",
  tags: ["economics", "reading"],
  sourceDeviceId: "device-1",
  enrichedAt: later,
  post,
  updatedAt: editedAt,
  space: { name: "Research", color: "blue" },
};

const openTab = {
  url: "https://example.com/tab",
  title: null,
  openedAt: null,
  lastSeenAt: at,
  lastActiveAt: activeAt,
  window: { id: "window-1", name: "Research" },
  space: { name: "Research" },
  faviconUrl: "https://example.com/favicon.ico",
};

const snapshot = { deviceId: "device-1", takenAt: at, tabs: [openTab] };

const savedTab = { url: "https://example.com/tab", linkId: "link-1", imageUrl: null };

const quota = { dailyQuota: null, usedToday: 0, waiting: 0, resetsAt: later };

const links: ReadonlyArray<Fixture> = [
  fixture("Link", Link.Link, "a new link", newLink),
  fixture("Link", Link.Link, "an enriched link to a post", enrichedLink),
  fixture("Link", Link.Link, "a link to an unavailable post", {
    ...newLink,
    post: { state: "unavailable", id: "300", url: "https://example.com/x/status/300" },
  }),
  fixture("SavedLink", LinksGroup.SavedLink, "a saved link", { ...newLink, created: true }),
  fixture("LinksPage", LinksGroup.LinksPage, "a page of links", {
    items: [newLink, enrichedLink],
    nextCursor: "cursor-1",
  }),
  fixture("SearchResults", SearchGroup.SearchResults, "search hits", {
    hits: [{ link: enrichedLink, score: 0.5 }],
  }),
  fixture("Spaces", LinksGroup.Spaces, "the spaces of the links", {
    spaces: [
      { name: "Research", color: "blue", linkCount: 2 },
      { name: "Reading", linkCount: 0 },
    ],
  }),
  fixture("SpaceSummary", Space.SpaceSummary, "a space without a color", {
    name: "Inbox zero",
    linkCount: 1,
  }),
  fixture("SaveLinkInput", Link.SaveLinkInput, "a save with every field", {
    url: "https://example.com/a",
    title: "A title",
    tags: ["reading"],
    deviceId: "device-1",
    space: { name: "Research", color: "green" },
  }),
  fixture("LinkPatch", Link.LinkPatch, "a status change", { status: "done" }),
];

const events: ReadonlyArray<Fixture> = [
  fixture("LinkEvent", LinkEvent.LinkEvent, "stream.ready", { type: "stream.ready", at }),
  fixture("LinkEvent", LinkEvent.LinkEvent, "link.updated", {
    type: "link.updated",
    at,
    link: enrichedLink,
  }),
  fixture("LinkEvent", LinkEvent.LinkEvent, "link.deleted", {
    type: "link.deleted",
    at,
    id: "link-1",
  }),
  fixture("LinkEvent", LinkEvent.LinkEvent, "tabs.updated", {
    type: "tabs.updated",
    at,
    device,
    snapshot,
    saved: [savedTab],
  }),
  fixture("LinkEvent", LinkEvent.LinkEvent, "device.updated", {
    type: "device.updated",
    at,
    device: { ...device, mode: "view" },
  }),
];

const tabsAndDevices: ReadonlyArray<Fixture> = [
  fixture("AllTabs", TabsGroup.AllTabs, "two devices", {
    devices: [
      { device, snapshot, saved: [savedTab], lastSeenAt: at, silent: false },
      { device: { ...device, id: "device-2", kind: "zen" }, snapshot: null },
    ],
    at,
  }),
  fixture("ReportTabs", TabsGroup.ReportTabs, "a tab report", { takenAt: at, tabs: [openTab] }),
  fixture("DeviceActivity", Device.DeviceActivity, "a device that saved", {
    deviceId: "device-1",
    lastSeenAt: at,
    lastSave: { at, linkId: "link-1", url: "https://example.com/a", title: null },
  }),
  fixture("Command", Command.Command, "a pending close-tab", {
    id: "command-1",
    deviceId: "device-1",
    payload: { kind: "close-tab", url: "https://example.com/tab" },
    status: "pending",
    createdAt: at,
    completedAt: null,
  }),
  fixture("Principal", Security.Principal, "a device", { kind: "device", deviceId: "device-1" }),
  fixture("Principal", Security.Principal, "the user", { kind: "user" }),
];

const accounts: ReadonlyArray<Fixture> = [
  fixture("Account", User.Account, "the owner without a quota", {
    id: "owner",
    displayName: "Synthetic Owner",
    role: "owner",
    createdAt: at,
    dailyAiQuota: null,
    ai: quota,
  }),
  fixture("Digest", Digest.Digest, "a week", {
    periodStart: at,
    periodEnd: later,
    generatedAt: later,
    totals: { saved: 2, seen: 1, done: 0 },
    topTags: [{ name: "reading", count: 2 }],
    topTypes: [{ type: "article", count: 1 }],
    highlights: [
      { linkId: "link-2", url: "https://example.com/a", title: "A title", summary: null },
    ],
  }),
  fixture("PasskeyChallenge", SignIn.PasskeyChallenge, "a ceremony", {
    challengeId: "challenge-0123456789",
    options: { challenge: "c3ludGhldGlj", timeout: 60000, allowCredentials: [] },
  }),
  fixture("SignInMethods", SignIn.SignInMethods, "a passkey and a Google account", {
    passkeys: [
      {
        id: "c3ludGhldGljLXBhc3NrZXk",
        name: "iPhone",
        createdAt: at,
        lastUsedAt: null,
        synced: true,
      },
    ],
    accounts: [{ id: "google:1", provider: "google", label: "Synthetic Owner", linkedAt: at }],
    providers: { google: true },
  }),
  fixture("NotFound", Errors.NotFound, "a missing link", {
    _tag: "NotFound",
    resource: "link",
    id: "link-9",
  }),
  fixture("Unauthorized", Errors.Unauthorized, "a revoked token", {
    _tag: "Unauthorized",
    message: "Invalid token",
  }),
  fixture("Forbidden", Errors.Forbidden, "an owner-only endpoint", {
    _tag: "Forbidden",
    message: "Only the owner may do this",
  }),
  fixture("RateLimited", Errors.RateLimited, "rate limited", {
    _tag: "RateLimited",
    retryAfterSeconds: 30,
  }),
];

/** Every fixture, in a stable order. */
export const fixtures: ReadonlyArray<Fixture> = [
  ...links,
  ...events,
  ...tabsAndDevices,
  ...accounts,
];
