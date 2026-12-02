import * as OpenApi from "./open-api.ts";
import * as Names from "./swift-names.ts";
import * as SwiftLines from "./swift-lines.ts";
import type * as Types from "./swift-types.ts";

// Renders the declarations of swift-types.ts as Swift source: one file with every model type.

const { indent } = SwiftLines;

const conformances = "Codable, Sendable, Hashable";

const swiftString = (text: string): string => JSON.stringify(text);

type EnumCase = { readonly name: string; readonly rawValue: string };

const enumCases = (values: ReadonlyArray<string>, where: string): ReadonlyArray<EnumCase> => {
  const cases = values.map((rawValue) => ({ name: Names.lowerCamel(rawValue), rawValue }));
  const names = cases.map((item) => item.name);
  if (new Set(names).size !== names.length) OpenApi.unsupported(where, "enum cases collide");
  return cases;
};

const caseLine = ({ name, rawValue }: EnumCase): string =>
  name === rawValue
    ? `case ${Names.identifier(name)}`
    : `case ${Names.identifier(name)} = ${swiftString(rawValue)}`;

const renderEnum = (name: string, values: ReadonlyArray<string>): ReadonlyArray<string> => [
  `public enum ${name}: String, ${conformances}, CaseIterable {`,
  ...indent(enumCases(values, name).map(caseLine)),
  "}",
];

const renderId = (name: string): ReadonlyArray<string> => [
  `public struct ${name}: RawRepresentable, ${conformances} {`,
  ...indent([
    "public let rawValue: String",
    "",
    "public init(rawValue: String) {",
    "    self.rawValue = rawValue",
    "}",
    "",
    "public init(_ rawValue: String) {",
    "    self.rawValue = rawValue",
    "}",
    "",
    "public init(from decoder: any Decoder) throws {",
    "    rawValue = try decoder.singleValueContainer().decode(String.self)",
    "}",
    "",
    "public func encode(to encoder: any Encoder) throws {",
    "    var container = encoder.singleValueContainer()",
    "    try container.encode(rawValue)",
    "}",
  ]),
  "}",
];

const fieldType = ({ type }: Types.Property): string =>
  type.nullable ? `${type.swift}?` : type.swift;

/** A property that can be left out or be `null` is optional in Swift. */
const isOptional = (property: Types.Property): boolean =>
  property.type.nullable || !property.required;

const declaredType = (property: Types.Property): string =>
  isOptional(property) && !property.type.nullable ? `${fieldType(property)}?` : fieldType(property);

/** A one-value enum is a constant (a union member's tag), so `init` fills it in. */
const constantCase = (property: Types.Property): string | undefined => {
  const values = property.type.nested?.values;
  if (values === undefined || values.length !== 1 || values[0] === undefined) return undefined;
  return Names.lowerCamel(values[0]);
};

const initParameter = (property: Types.Property): string => {
  const name = Names.identifier(property.name);
  const constant = constantCase(property);
  if (constant !== undefined) return `${name}: ${declaredType(property)} = .${constant}`;
  if (isOptional(property)) return `${name}: ${declaredType(property)} = nil`;
  return `${name}: ${declaredType(property)}`;
};

const renderInit = (properties: ReadonlyArray<Types.Property>): ReadonlyArray<string> => [
  ...SwiftLines.wrapList("public init", properties.map(initParameter), " {", 1),
  ...indent(properties.map(({ name }) => `self.${name} = ${Names.identifier(name)}`)),
  "}",
];

// Synthesized `Encodable` leaves out a `nil` property. The server needs a required nullable
// property (`OpenTab.title`) as `null`, so a struct with one encodes by hand.
const hasRequiredNullable = (properties: ReadonlyArray<Types.Property>): boolean =>
  properties.some((property) => property.required && property.type.nullable);

const encodeLine = (property: Types.Property): string => {
  const method = property.required ? "encode" : "encodeIfPresent";
  const name = Names.identifier(property.name);
  return `try container.${method}(${name}, forKey: .${name})`;
};

const renderEncode = (properties: ReadonlyArray<Types.Property>): ReadonlyArray<string> => [
  "private enum CodingKeys: String, CodingKey {",
  ...indent(properties.map(({ name }) => `case ${Names.identifier(name)}`)),
  "}",
  "",
  "public func encode(to encoder: any Encoder) throws {",
  ...indent(["var container = encoder.container(keyedBy: CodingKeys.self)"]),
  ...indent(properties.map(encodeLine)),
  "}",
];

const nestedEnums = (properties: ReadonlyArray<Types.Property>): ReadonlyArray<string> =>
  properties.flatMap(({ type }) =>
    type.nested === undefined ? [] : ["", ...renderEnum(type.nested.name, type.nested.values)],
  );

const renderStruct = (
  name: string,
  properties: ReadonlyArray<Types.Property>,
): ReadonlyArray<string> => {
  const stored = properties.map(
    (property) => `public var ${Names.identifier(property.name)}: ${declaredType(property)}`,
  );
  const encode = hasRequiredNullable(properties) ? ["", ...renderEncode(properties)] : [];
  return [
    `public struct ${name}: ${conformances} {`,
    ...indent([...stored, "", ...renderInit(properties), ...encode, ...nestedEnums(properties)]),
    "}",
  ];
};

const unionDecodeCase = (member: Types.UnionMember): ReadonlyArray<string> => [
  `case ${member.tags.map(swiftString).join(", ")}:`,
  `    self = .${member.caseName}(try ${member.typeName}(from: decoder))`,
];

const unionEncodeCase = (member: Types.UnionMember): ReadonlyArray<string> => [
  `case .${member.caseName}(let value):`,
  "    try value.encode(to: encoder)",
];

const renderUnion = (
  name: string,
  tagKey: string,
  members: ReadonlyArray<Types.UnionMember>,
): ReadonlyArray<string> => [
  `public enum ${name}: ${conformances} {`,
  ...indent([
    ...members.map((member) => `case ${member.caseName}(${member.typeName})`),
    "",
    "private enum TagKey: String, CodingKey {",
    `    case tag = ${swiftString(tagKey)}`,
    "}",
    "",
    "public init(from decoder: any Decoder) throws {",
    "    let container = try decoder.container(keyedBy: TagKey.self)",
    "    let tag = try container.decode(String.self, forKey: .tag)",
    "    switch tag {",
    ...indent(members.flatMap(unionDecodeCase)),
    "    default:",
    "        throw DecodingError.dataCorruptedError(",
    "            forKey: .tag,",
    "            in: container,",
    `            debugDescription: "Unknown ${name} ${tagKey} \\(tag)"`,
    "        )",
    "    }",
    "}",
    "",
    "public func encode(to encoder: any Encoder) throws {",
    "    switch self {",
    ...indent(members.flatMap(unionEncodeCase)),
    "    }",
    "}",
  ]),
  "}",
];

export const renderDecl = (decl: Types.Decl): ReadonlyArray<string> => {
  switch (decl.kind) {
    case "id":
      return renderId(decl.name);
    case "alias":
      return [`public typealias ${decl.name} = ${decl.target}`];
    case "enum":
      return renderEnum(decl.name, decl.values);
    case "struct":
      return renderStruct(decl.name, decl.properties);
    case "union":
      return renderUnion(decl.name, decl.tagKey, decl.members);
  }
};

export const renderModels = (decls: ReadonlyArray<Types.Decl>): ReadonlyArray<string> => [
  "import Foundation",
  ...decls.flatMap((decl) => ["", ...renderDecl(decl)]),
];
