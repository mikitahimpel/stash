import * as OpenApi from "./open-api.ts";
import * as Names from "./swift-names.ts";

// Maps the components of the spec to Swift declarations (still data, rendered by swift-models.ts),
// and schemas at a use site to Swift type expressions.

/** The component that holds every time field; it is an ISO 8601 string on the wire. */
export const timestampComponent = "Timestamp";

/** The hand-written Swift type for a JSON object with no declared properties. */
export const freeFormObject = "JSONValue";

/** Fields that tell the members of a union of structs apart, in the order they are tried. */
const tagKeys = ["type", "kind", "state", "_tag"] as const;

export type NestedEnum = {
  readonly name: string;
  readonly values: ReadonlyArray<string>;
};

export type SwiftType = {
  /** The type without the `?` of `nullable`. */
  readonly swift: string;
  /** The wire value may be `null`. */
  readonly nullable: boolean;
  /** An inline literal union, declared as an enum nested in the struct that uses it. */
  readonly nested?: NestedEnum;
};

export type Property = {
  readonly jsonKey: string;
  readonly name: string;
  readonly type: SwiftType;
  /** The key must be present. A required nullable property is encoded as `null`, not left out. */
  readonly required: boolean;
};

export type UnionMember = {
  readonly caseName: string;
  readonly typeName: string;
  readonly tags: ReadonlyArray<string>;
};

export type Decl = DeclBody & {
  /** The component's name in the spec, which the conformance fixtures use. */
  readonly component: string;
};

type DeclBody =
  | { readonly kind: "id"; readonly name: string }
  | { readonly kind: "alias"; readonly name: string; readonly target: string }
  | { readonly kind: "enum"; readonly name: string; readonly values: ReadonlyArray<string> }
  | {
      readonly kind: "struct";
      readonly name: string;
      readonly properties: ReadonlyArray<Property>;
    }
  | {
      readonly kind: "union";
      readonly name: string;
      readonly tagKey: string;
      readonly members: ReadonlyArray<UnionMember>;
    };

const primitives: Readonly<Record<string, string>> = {
  string: "String",
  integer: "Int",
  number: "Double",
  boolean: "Bool",
};

const notNullable = (swift: string): SwiftType => ({ swift, nullable: false });

const refType = (spec: OpenApi.Spec, ref: string, where: string): SwiftType => {
  const name = OpenApi.refTarget(ref, where);
  if (name === timestampComponent) return notNullable("Date");
  const target = OpenApi.component(spec, name, where);
  // A nullable component (`DailyAiQuota = NullOr(Int)`) is declared without the null, and every
  // use of it is optional.
  const nullable = OpenApi.nullableInner(target) !== undefined;
  return { swift: Names.typeName(name), nullable };
};

const objectType = (schema: OpenApi.JsonSchema, where: string): SwiftType =>
  schema.properties === undefined
    ? notNullable(freeFormObject)
    : OpenApi.unsupported(where, "inline object with properties; give it an identifier");

/**
 * The Swift type of a schema at a use site. `nestedName` names the enum to declare for an inline
 * literal union; without it, such a union is unsupported.
 */
export const typeOf = (
  spec: OpenApi.Spec,
  schema: OpenApi.JsonSchema,
  where: string,
  nestedName?: string,
): SwiftType => {
  if (schema.$ref !== undefined) return refType(spec, schema.$ref, where);
  const inner = OpenApi.nullableInner(schema);
  if (inner !== undefined) {
    return { ...typeOf(spec, inner, where, nestedName), nullable: true };
  }
  const literals = OpenApi.literalUnion(schema);
  if (literals !== undefined) {
    if (nestedName === undefined) return OpenApi.unsupported(where, "inline literal union");
    return { swift: nestedName, nullable: false, nested: { name: nestedName, values: literals } };
  }
  if (schema.type === "array") {
    const items = schema.items ?? OpenApi.unsupported(where, "array without items");
    const element = typeOf(spec, items, `${where}[]`);
    const elementSwift = element.nullable ? `${element.swift}?` : element.swift;
    return notNullable(`[${elementSwift}]`);
  }
  if (schema.type === "object") return objectType(schema, where);
  const primitive = schema.type === undefined ? undefined : primitives[schema.type];
  return primitive === undefined
    ? OpenApi.unsupported(where, `no Swift type for ${JSON.stringify(schema)}`)
    : notNullable(primitive);
};

const structDecl = (spec: OpenApi.Spec, name: string, schema: OpenApi.JsonSchema): DeclBody => {
  const required = new Set(schema.required ?? []);
  const properties = Object.entries(schema.properties ?? {}).map(([jsonKey, property]) => {
    const where = `${name}.${jsonKey}`;
    return {
      jsonKey,
      name: Names.propertyName(jsonKey, where),
      type: typeOf(spec, property, where, Names.nestedTypeName(jsonKey)),
      required: required.has(jsonKey),
    };
  });
  return { kind: "struct", name: Names.typeName(name), properties };
};

/** The tag values of each member for one tag key, or undefined when a member has none. */
const tagsFor = (
  spec: OpenApi.Spec,
  members: ReadonlyArray<string>,
  key: string,
  where: string,
): ReadonlyArray<ReadonlyArray<string>> | undefined => {
  const tags = members.map((member) => {
    const property = OpenApi.component(spec, member, where).properties?.[key];
    return property === undefined ? undefined : OpenApi.stringEnum(property);
  });
  return tags.every((values) => values !== undefined) ? tags : undefined;
};

const assertDisjoint = (tags: ReadonlyArray<ReadonlyArray<string>>, where: string): void => {
  const all = tags.flat();
  if (new Set(all).size !== all.length) OpenApi.unsupported(where, "union members share a tag");
};

// There is no discriminator in the spec: each member has a one-value enum on its tag field (or
// several, like `PostVideo.kind`: `video` or `gif`), and that is what tells them apart.
const unionDecl = (spec: OpenApi.Spec, name: string, schema: OpenApi.JsonSchema): DeclBody => {
  const members = (schema.anyOf ?? []).map((member) =>
    member.$ref === undefined
      ? OpenApi.unsupported(name, "union member is not a component")
      : OpenApi.refTarget(member.$ref, name),
  );
  for (const key of tagKeys) {
    const tags = tagsFor(spec, members, key, name);
    if (tags === undefined) continue;
    assertDisjoint(tags, name);
    return {
      kind: "union",
      name: Names.typeName(name),
      tagKey: key,
      members: members.map((member, index) => ({
        caseName: Names.lowerCamel(Names.typeName(member)),
        typeName: Names.typeName(member),
        tags: tags[index] ?? [],
      })),
    };
  }
  return OpenApi.unsupported(name, `union members share no tag field (${tagKeys.join(", ")})`);
};

const aliasTarget = (spec: OpenApi.Spec, name: string, schema: OpenApi.JsonSchema): string => {
  const type = typeOf(spec, schema, name);
  return type.nullable ? OpenApi.unsupported(name, "nested nullable alias") : type.swift;
};

const bodyOf = (
  spec: OpenApi.Spec,
  name: string,
  schema: OpenApi.JsonSchema,
): DeclBody | undefined => {
  if (name === timestampComponent) return undefined;
  const inner = OpenApi.nullableInner(schema);
  if (inner !== undefined) {
    return { kind: "alias", name: Names.typeName(name), target: aliasTarget(spec, name, inner) };
  }
  const literals = OpenApi.literalUnion(schema);
  if (literals !== undefined) return { kind: "enum", name: Names.typeName(name), values: literals };
  if (schema.type === "string" && Names.isIdComponent(name)) {
    return { kind: "id", name: Names.typeName(name) };
  }
  if (schema.type === "object" && schema.properties !== undefined) {
    return structDecl(spec, name, schema);
  }
  if (schema.anyOf !== undefined) return unionDecl(spec, name, schema);
  return { kind: "alias", name: Names.typeName(name), target: aliasTarget(spec, name, schema) };
};

/** The declaration of one component, or undefined when it maps to a built-in type. */
export const declOf = (
  spec: OpenApi.Spec,
  name: string,
  schema: OpenApi.JsonSchema,
): Decl | undefined => {
  const body = bodyOf(spec, name, schema);
  return body === undefined ? undefined : { ...body, component: name };
};

const byName = (a: Decl, b: Decl): number => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

const assertUniqueNames = (decls: ReadonlyArray<Decl>): void => {
  const names = decls.map((decl) => decl.name);
  const duplicate = names.find((name, index) => names.indexOf(name) !== index);
  if (duplicate !== undefined) OpenApi.unsupported(duplicate, "two components map to this name");
};

/** Every declaration of the spec, sorted by Swift name so the output does not depend on order. */
export const declarations = (spec: OpenApi.Spec): ReadonlyArray<Decl> => {
  const decls = Object.entries(spec.components.schemas)
    .map(([name, schema]) => declOf(spec, name, schema))
    .filter((decl): decl is Decl => decl !== undefined)
    .toSorted(byName);
  assertUniqueNames(decls);
  return decls;
};
