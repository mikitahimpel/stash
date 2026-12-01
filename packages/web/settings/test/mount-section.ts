import * as AtomVue from "@effect/atom-vue";
import * as Clipboard from "@effect/platform-browser/Clipboard";
import * as ApiTesting from "@stash/web-api-client/testing";
import { DOMWrapper, flushPromises, mount, RouterLinkStub } from "@vue/test-utils";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { expect, vi } from "vitest";
import type { Component } from "vue";
import * as SettingsAtoms from "../src/settings-atoms.ts";
import * as Fixtures from "./fixtures.ts";

/** What the Connect section asks besides the devices and tokens. */
export const connectInfo = { mcpUrl: "https://mcp.example.com/mcp" };

export const settle = async () => {
  // Stub responses resolve over a few microtask and timer turns.
  for (let i = 0; i < 5; i++) {
    await flushPromises();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
};

export interface Mounted {
  readonly wrapper: ReturnType<typeof mount>;
  readonly registry: AtomRegistry.AtomRegistry;
  /** Dialogs teleport to <body>, outside the wrapper, so tests query the whole page. */
  readonly body: DOMWrapper<HTMLElement>;
  /** The writes the api saw, in order. */
  readonly calls: Array<string>;
  /** What was copied to the clipboard. */
  readonly copied: Array<string>;
  readonly click: (selector: string) => Promise<void>;
}

/**
 * Mounts one section of Settings against a stub api with one Zen device (`d1`, "Work laptop")
 * and `tokens` (one token of `d1` by default), or with nothing at all when `empty`.
 */
export const mountSection = async (
  section: Component,
  options: {
    readonly tokens?: Array<ReturnType<typeof Fixtures.token>>;
    readonly props?: Record<string, unknown>;
    readonly empty?: boolean;
    /** `PATCH /devices/:id` answers this status instead of the changed device. */
    readonly failUpdate?: number;
    /** The api calls `d1` silent (#224): last in touch on 22 Nov 2025. */
    readonly silent?: boolean;
  } = {},
): Promise<Mounted> => {
  const calls: Array<string> = [];
  const copied: Array<string> = [];
  const devices = options.empty ? [] : [Fixtures.device("d1", "Work laptop")];
  const tokens = options.empty ? [] : [...(options.tokens ?? [Fixtures.token("t1", "d1")])];
  const registry = ApiTesting.makeRegistry(
    {
      "GET /devices": () => ApiTesting.json(devices),
      "GET /tokens": () => ApiTesting.json(tokens),
      "GET /devices/activity": () => ApiTesting.json([]),
      "GET /connect/info": () => ApiTesting.json(connectInfo),
      "GET /tabs": () => {
        if (options.empty) return ApiTesting.json({ devices: [] });
        const answer = Fixtures.reports([["d1", "2026-01-05T00:00:00.000Z"]]);
        if (!options.silent) return ApiTesting.json(answer);
        const silent = { silent: true, lastSeenAt: "2025-11-22T09:00:00.000Z" };
        return ApiTesting.json({
          devices: answer.devices.map((entry) => ({ ...entry, ...silent })),
        });
      },
      "DELETE /devices/:id": (_, { id }) => {
        calls.push(`remove ${id}`);
        devices.splice(
          devices.findIndex((device) => device.id === id),
          1,
        );
        return new Response(null, { status: 204 });
      },
      "POST /tokens": (request) => {
        const { deviceId } = Fixtures.body(request) as { deviceId: string };
        calls.push(`create token ${deviceId}`);
        tokens.push(Fixtures.token("t2", deviceId));
        return ApiTesting.json(Fixtures.created("t2", deviceId), 201);
      },
      "PATCH /devices/:id": (request, { id }) => {
        const { mode } = Fixtures.body(request) as { mode: string };
        calls.push(`set ${id} ${mode}`);
        if (options.failUpdate !== undefined) {
          return ApiTesting.json({ _tag: "NotFound", resource: "device", id }, options.failUpdate);
        }
        const index = devices.findIndex((device) => device.id === id);
        devices[index] = { ...devices[index]!, mode };
        return ApiTesting.json(devices[index]);
      },
      "DELETE /tokens/:id": (_, { id }) => {
        calls.push(`revoke ${id}`);
        tokens[0] = { ...tokens[0]!, revokedAt: "2026-01-03T00:00:00.000Z" };
        return new Response(null, { status: 204 });
      },
    },
    {
      initialValues: [
        [
          SettingsAtoms.clipboard,
          Layer.succeed(Clipboard.Clipboard)(
            Clipboard.make({
              read: Effect.succeed([]),
              readString: Effect.succeed(""),
              write: () => Effect.void,
              writeString: (text) => Effect.sync(() => void copied.push(text)),
            }),
          ),
        ],
      ],
    },
  );
  const wrapper = mount(section, {
    attachTo: "body",
    props: options.props ?? {},
    global: { provide: { [AtomVue.registryKey]: registry }, stubs: { RouterLink: RouterLinkStub } },
  });
  const body = new DOMWrapper(wrapper.element.ownerDocument.body);
  await settle();
  // Under load the stub can take more turns than `settle` gives it.
  await vi.waitFor(() => expect(body.find("[aria-busy=true]").exists()).toBe(false));
  const click = async (selector: string) => {
    await body.find(selector).trigger("click");
    await settle();
  };
  return { wrapper, registry, body, calls, copied, click };
};
