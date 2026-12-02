import * as LinkEvent from "@stash/contracts-domain/link-event";
import { JsonSchema, Schema } from "effect";

// `LinkEvent` travels over the WebSocket of `GET /events`, which OpenAPI cannot describe, so no
// endpoint references it. This adds it, with the schemas it refers to, to the components of the
// spec, so that clients generated from the spec can decode the live stream too.

// The same option `OpenApi.fromApi` uses, so shared components come out identical.
const jsonSchemaOptions = { onExcessProperty: "error" } as const;

const linkEventDefinitions = (): JsonSchema.Definitions => {
  const document = Schema.toJsonSchemaDocument(LinkEvent.LinkEvent, jsonSchemaOptions);
  // Rewrites the `#/$defs/…` refs of the JSON Schema document to `#/components/schemas/…`.
  const openApi = JsonSchema.toMultiDocumentOpenApi3_1({
    dialect: document.dialect,
    schemas: [document.schema],
    definitions: document.definitions,
  });
  return openApi.definitions;
};

/**
 * An `OpenApi.Transform` for `StashApi`: adds `LinkEvent` and its parts to `components.schemas`. A
 * component that the endpoints already define must come out the same, or two schemas share a name.
 */
export const addLinkEvent = (spec: Record<string, any>): Record<string, any> => {
  const components: Record<string, unknown> = { ...spec.components?.schemas };
  for (const [name, definition] of Object.entries(linkEventDefinitions())) {
    const existing = components[name];
    if (existing !== undefined && JSON.stringify(existing) !== JSON.stringify(definition)) {
      throw new Error(`OpenAPI component ${name} differs between the endpoints and LinkEvent`);
    }
    components[name] = definition;
  }
  return { ...spec, components: { ...spec.components, schemas: components } };
};
