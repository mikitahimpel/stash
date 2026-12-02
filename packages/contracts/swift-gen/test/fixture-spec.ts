import type * as OpenApi from "../src/open-api.ts";

// A small spec with one of each shape the generator maps, written the way effect writes them.

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const nullOr = (schema: OpenApi.JsonSchema) => ({ anyOf: [schema, { type: "null" }] });
const json = (schema: OpenApi.JsonSchema) => ({ content: { "application/json": { schema } } });
const noContent = { description: "<No Content>" };

export const fixtureSpec: OpenApi.Spec = {
  components: {
    schemas: {
      Timestamp: { type: "string" },
      NoteId: { type: "string" },
      NoteTitle: { type: "string" },
      Quota: nullOr({ type: "integer" }),
      Color: { type: "string", enum: ["light-grey", "default", "blue"] },
      Sort: { anyOf: [{ type: "string", enum: ["recent"] }] },
      Extra: { type: "object" },
      Note: {
        type: "object",
        properties: {
          id: ref("NoteId"),
          title: nullOr(ref("NoteTitle")),
          color: ref("Color"),
          quota: ref("Quota"),
          kind: { type: "string", enum: ["plain", "list"] },
          tags: { type: "array", items: { type: "string" } },
          createdAt: ref("Timestamp"),
          editedAt: nullOr(ref("Timestamp")),
          pinned: { type: "boolean" },
          score: { type: "number" },
          extra: ref("Extra"),
          folder: nullOr(ref("NoteTitle")),
        },
        required: ["id", "title", "color", "quota", "kind", "tags", "createdAt", "editedAt"],
      },
      NotePatchEncoded: {
        type: "object",
        properties: { title: ref("NoteTitle") },
      },
      TextBlock: {
        type: "object",
        properties: { type: { type: "string", enum: ["text"] }, text: { type: "string" } },
        required: ["type", "text"],
      },
      MediaBlock: {
        type: "object",
        properties: {
          type: { type: "string", enum: ["image", "video"] },
          url: { type: "string" },
        },
        required: ["type", "url"],
      },
      Block: { anyOf: [ref("TextBlock"), ref("MediaBlock")] },
      Missing: {
        type: "object",
        properties: {
          _tag: { type: "string", enum: ["Missing"] },
          id: { type: "string" },
        },
        required: ["_tag", "id"],
      },
    },
  },
  paths: {
    "/notes": {
      get: {
        operationId: "notes.list",
        tags: ["notes"],
        parameters: [
          { name: "color", in: "query", required: false, schema: ref("Color") },
          {
            name: "pinned",
            in: "query",
            required: false,
            schema: { type: "string", enum: ["true", "false"] },
          },
          {
            name: "limit",
            in: "query",
            required: false,
            schema: {
              type: "string",
              pattern: "^[+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+)(?:[Ee][+-]?\\d+)?$",
            },
          },
          { name: "since", in: "query", required: false, schema: ref("Timestamp") },
          { name: "sort", in: "query", required: false, schema: ref("Sort") },
          { name: "q", in: "query", required: true, schema: { type: "string" } },
        ],
        responses: { "200": json({ type: "array", items: ref("Note") }) },
      },
      post: {
        operationId: "notes.create",
        tags: ["notes"],
        requestBody: { ...json(ref("Note")), required: true },
        responses: { "201": json(ref("Note")), "404": json(ref("Missing")) },
      },
    },
    "/notes/{id}": {
      patch: {
        operationId: "notes.update",
        tags: ["notes"],
        parameters: [{ name: "id", in: "path", required: true, schema: ref("NoteId") }],
        requestBody: { ...json(ref("NotePatchEncoded")), required: true },
        responses: { "200": json(ref("Note")), "404": json(ref("Missing")) },
      },
      delete: {
        operationId: "notes.remove",
        tags: ["notes"],
        parameters: [{ name: "id", in: "path", required: true, schema: ref("NoteId") }],
        responses: { "204": noContent, "404": json(ref("Missing")) },
      },
    },
    "/blocks/latest": {
      get: {
        operationId: "blocks.latest",
        tags: ["blocks"],
        responses: { "200": json(ref("Block")) },
      },
    },
    "/stream": {
      get: {
        operationId: "blocks.stream",
        tags: ["blocks"],
        responses: { "204": noContent, "426": json(ref("Missing")) },
      },
    },
    "/search": {
      get: {
        operationId: "search.search",
        tags: ["search"],
        parameters: [{ name: "q", in: "query", required: true, schema: { type: "string" } }],
        responses: { "200": json({ type: "array", items: ref("Note") }) },
      },
    },
    "/login": {
      get: {
        operationId: "auth.start",
        tags: ["auth"],
        responses: { "302": noContent },
      },
    },
  },
};
