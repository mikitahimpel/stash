import { Data } from "effect";

// The part of OpenAPI 3.1 that `OpenApi.fromApi` writes for `StashApi` and that the generator
// reads. Anything else in a schema is ignored, and a shape the generator cannot map fails with
// `UnsupportedSchema` instead of producing Swift that drifts from the wire format.

export type JsonSchema = {
  readonly $ref?: string;
  readonly type?: string;
  readonly enum?: ReadonlyArray<unknown>;
  readonly anyOf?: ReadonlyArray<JsonSchema>;
  readonly properties?: Readonly<Record<string, JsonSchema>>;
  readonly required?: ReadonlyArray<string>;
  readonly items?: JsonSchema;
  readonly pattern?: string;
};

export type Parameter = {
  readonly name: string;
  readonly in: string;
  readonly required?: boolean;
  readonly schema: JsonSchema;
};

export type Content = Readonly<Record<string, { readonly schema: JsonSchema }>>;

export type Operation = {
  readonly operationId: string;
  readonly tags?: ReadonlyArray<string>;
  readonly parameters?: ReadonlyArray<Parameter>;
  readonly requestBody?: { readonly content: Content; readonly required?: boolean };
  readonly responses: Readonly<
    Record<string, { readonly description?: string; readonly content?: Content }>
  >;
};

export type Spec = {
  readonly paths: Readonly<Record<string, Readonly<Record<string, Operation>>>>;
  readonly components: { readonly schemas: Readonly<Record<string, JsonSchema>> };
};

/** A schema the generator has no Swift mapping for. `where` names the place in the spec. */
export class UnsupportedSchema extends Data.TaggedError("UnsupportedSchema")<{
  readonly where: string;
  readonly reason: string;
}> {
  override get message(): string {
    return `${this.where}: ${this.reason}`;
  }
}

export const unsupported = (where: string, reason: string): never => {
  throw new UnsupportedSchema({ where, reason });
};

const componentPrefix = "#/components/schemas/";

/** The component a `$ref` points at, as it is keyed in `components.schemas`. */
export const refTarget = (ref: string, where: string): string =>
  ref.startsWith(componentPrefix)
    ? ref.slice(componentPrefix.length)
    : unsupported(where, `only refs to ${componentPrefix}* are supported, got ${ref}`);

export const component = (spec: Spec, name: string, where: string): JsonSchema =>
  spec.components.schemas[name] ?? unsupported(where, `missing component ${name}`);

export const isNull = (schema: JsonSchema): boolean => schema.type === "null";

/** `NullOr(x)`: an `anyOf` of `x` and `null`. Returns `x`, or undefined for any other schema. */
export const nullableInner = (schema: JsonSchema): JsonSchema | undefined => {
  const members = schema.anyOf;
  if (members === undefined || members.length !== 2) return undefined;
  const nonNull = members.filter((member) => !isNull(member));
  return nonNull.length === 1 ? nonNull[0] : undefined;
};

/** The string values of a `{ type: "string", enum: [...] }` schema, or undefined. */
export const stringEnum = (schema: JsonSchema): ReadonlyArray<string> | undefined => {
  if (schema.type !== "string" || schema.enum === undefined) return undefined;
  const values = schema.enum.filter((value): value is string => typeof value === "string");
  return values.length === schema.enum.length ? values : undefined;
};

/**
 * A union of string literals: one string enum, or an `anyOf` whose members are all string enums
 * (effect writes `Schema.Literals(["google"])` with one member as `anyOf: [{ enum: ["google"] }]`).
 */
export const literalUnion = (schema: JsonSchema): ReadonlyArray<string> | undefined => {
  const direct = stringEnum(schema);
  if (direct !== undefined) return direct;
  const members = schema.anyOf?.map(stringEnum);
  if (members === undefined || members.some((values) => values === undefined)) return undefined;
  return members.flatMap((values) => values ?? []);
};
