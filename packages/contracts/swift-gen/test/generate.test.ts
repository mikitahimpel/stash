import { describe, expect, it } from "@effect/vitest";
import stashSpec from "@stash/contracts-api/openapi.json" with { type: "json" };
import { Effect, Exit } from "effect";
import * as Generate from "../src/generate.ts";
import type * as OpenApi from "../src/open-api.ts";
import { fixtureSpec } from "./fixture-spec.ts";

// The Swift for a small fixture spec is snapshotted as text: nothing on this machine compiles
// Swift, so a review of that snapshot's diff is how a generator change is checked here. `swift test`
// in packages/ios/api compiles and runs the Swift for the real spec on a Mac.

const generateSync = (spec: OpenApi.Spec) => Effect.runSync(Generate.generate(spec));

const contentsOf = (files: ReadonlyArray<Generate.SwiftFile>, name: string): string => {
  const file = files.find((candidate) => candidate.path.endsWith(`/${name}`));
  if (file === undefined) throw new Error(`no generated ${name}`);
  return file.contents;
};

const swiftFiles = ["Models.swift", "Endpoints.swift", "ConformanceRoundTrips.swift"];

const failureOf = (spec: OpenApi.Spec) => {
  const exit = Effect.runSyncExit(Generate.generate(spec));
  if (Exit.isSuccess(exit)) throw new Error("expected the generator to fail");
  return exit.cause;
};

const withSchemas = (schemas: Record<string, OpenApi.JsonSchema>): OpenApi.Spec => ({
  paths: {},
  components: { schemas },
});

describe("swift-gen", () => {
  describe("the fixture spec", () => {
    const files = generateSync(fixtureSpec);

    it("writes the models, the endpoints and the conformance table", () => {
      expect(files.map(({ path }) => path)).toEqual([
        "Sources/StashAPI/Generated/Models.swift",
        "Sources/StashAPI/Generated/Endpoints.swift",
        "Tests/StashAPITests/Generated/ConformanceRoundTrips.swift",
      ]);
    });

    for (const name of swiftFiles) {
      it(`renders ${name}`, async () => {
        await expect(contentsOf(files, name)).toMatchFileSnapshot(`snapshots/fixture/${name}`);
      });
    }

    it("maps Timestamp to Date and drops effect's Encoded suffix", () => {
      const models = contentsOf(files, "Models.swift");
      expect(models).toContain("public var createdAt: Date");
      expect(models).toContain("public struct NotePatch:");
      expect(models).not.toContain("Encoded");
    });

    it("leaves WebSocket and redirect endpoints to hand-written code", () => {
      const endpoints = contentsOf(files, "Endpoints.swift");
      expect(endpoints).toContain("// - blocks.stream: a WebSocket (426 for a plain request)");
      expect(endpoints).toContain("// - auth.start: a browser redirect");
      expect(endpoints).not.toContain("AuthClient");
    });
  });

  // The Swift for the real spec is not committed (openapi.json is the only committed generated
  // file): it must generate, and a few shapes the iOS app relies on are checked by name.
  describe("openapi.json of StashApi", () => {
    const files = generateSync(stashSpec as OpenApi.Spec);
    const models = contentsOf(files, "Models.swift");
    const endpoints = contentsOf(files, "Endpoints.swift");

    it("decodes LinkEvent by its type", () => {
      expect(models).toContain('case "link.updated":\n            self = .linkUpdated(');
    });

    it("decodes PostMedia by kind, with both kinds of a video", () => {
      expect(models).toContain('case "video", "gif":\n            self = .postVideo(');
    });

    it("encodes a required nullable field of OpenTab as null", () => {
      expect(models).toContain("try container.encode(title, forKey: .title)");
    });

    it("has a group client per API group with typed errors", () => {
      expect(endpoints).toContain("public var links: LinksClient { LinksClient(client: self) }");
      expect(endpoints).toContain(
        "public func get(id: LinkID) async throws(LinksGetError) -> Link {",
      );
      expect(endpoints).toContain("case notFound(NotFound)");
    });

    it("calls search as stash.search(q:)", () => {
      expect(endpoints).toContain("public func callAsFunction(");
      expect(endpoints).toContain(") async throws(SearchError) -> SearchResults {");
    });

    it("leaves the event stream and the Google redirects to hand-written code", () => {
      expect(endpoints).toContain("// - events.stream: a WebSocket (426 for a plain request)");
      expect(endpoints).toContain("// - signIn.googleStart: a browser redirect");
    });
  });

  describe("unsupported schemas", () => {
    it("rejects a union whose members share no tag field", () => {
      const spec = withSchemas({
        A: { type: "object", properties: { x: { type: "string" } } },
        B: { type: "object", properties: { y: { type: "string" } } },
        AorB: { anyOf: [{ $ref: "#/components/schemas/A" }, { $ref: "#/components/schemas/B" }] },
      });
      expect(String(failureOf(spec))).toContain("AorB: union members share no tag field");
    });

    it("rejects an inline object with properties", () => {
      const spec = withSchemas({
        Outer: {
          type: "object",
          properties: { inner: { type: "object", properties: { x: { type: "string" } } } },
        },
      });
      expect(String(failureOf(spec))).toContain("Outer.inner: inline object with properties");
    });

    it("rejects a JSON key that is not a Swift identifier", () => {
      const spec = withSchemas({
        Header: { type: "object", properties: { "content-type": { type: "string" } } },
      });
      expect(String(failureOf(spec))).toContain("is not a Swift identifier");
    });
  });
});
