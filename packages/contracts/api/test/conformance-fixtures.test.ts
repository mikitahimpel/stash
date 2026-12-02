import { describe, expect, it } from "@effect/vitest";
import spec from "../openapi.json" with { type: "json" };
import * as ConformanceFixtures from "../src/conformance-fixtures.ts";

const components = Object.keys(spec.components.schemas);

describe("conformance fixtures", () => {
  it("name components of openapi.json", () => {
    for (const fixture of ConformanceFixtures.fixtures) {
      expect(components).toContain(fixture.schema);
    }
  });

  it("have unique names per schema", () => {
    const keys = ConformanceFixtures.fixtures.map(({ schema, name }) => `${schema}/${name}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("include times with milliseconds", () => {
    const text = JSON.stringify(ConformanceFixtures.fixtures);
    expect(text).toMatch(/T\d\d:\d\d:\d\d\.(?!000)\d{3}Z/);
  });

  it("cover every member of LinkEvent", () => {
    const types = ConformanceFixtures.fixtures
      .filter(({ schema }) => schema === "LinkEvent")
      .map(({ value }) => (value as { type: string }).type);
    expect(types.toSorted()).toEqual([
      "device.updated",
      "link.deleted",
      "link.updated",
      "stream.ready",
      "tabs.updated",
    ]);
  });
});
