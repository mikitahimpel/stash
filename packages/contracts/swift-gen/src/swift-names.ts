import { unsupported } from "./open-api.ts";

// How names in the spec become Swift identifiers.

// Swift keywords that cannot be used as a plain identifier (they need backticks).
const keywords = new Set([
  "Any",
  "Self",
  "as",
  "associatedtype",
  "await",
  "break",
  "case",
  "catch",
  "class",
  "continue",
  "default",
  "defer",
  "deinit",
  "do",
  "else",
  "enum",
  "extension",
  "fallthrough",
  "false",
  "fileprivate",
  "for",
  "func",
  "guard",
  "if",
  "import",
  "in",
  "init",
  "inout",
  "internal",
  "is",
  "let",
  "nil",
  "open",
  "operator",
  "private",
  "precedencegroup",
  "protocol",
  "public",
  "repeat",
  "rethrows",
  "return",
  "self",
  "static",
  "struct",
  "subscript",
  "super",
  "switch",
  "throw",
  "throws",
  "true",
  "try",
  "typealias",
  "var",
  "where",
  "while",
]);

// Nested type names that mean something else after a dot (`Foo.Type` is the metatype).
const reservedTypeNames = new Set(["Type", "Protocol", "Self"]);

const identifierPattern = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** A property, parameter or case name, in backticks when it is a keyword. */
export const identifier = (name: string): string => (keywords.has(name) ? `\`${name}\`` : name);

/** A JSON key used as a Swift property name as is, so `Codable` needs no coding keys. */
export const propertyName = (jsonKey: string, where: string): string =>
  identifierPattern.test(jsonKey)
    ? jsonKey
    : unsupported(where, `property ${jsonKey} is not a Swift identifier`);

const words = (text: string): ReadonlyArray<string> =>
  text.split(/[^A-Za-z0-9]+/).filter((word) => word.length > 0);

const capitalize = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1);

const lowerFirst = (word: string): string => word.charAt(0).toLowerCase() + word.slice(1);

/** `link.updated` → `LinkUpdated`, `signIn` → `SignIn`. */
export const upperCamel = (text: string): string => words(text).map(capitalize).join("");

/** `mac-agent` → `macAgent`, `LinkUpdated` → `linkUpdated`. A leading digit gets a `_`. */
export const lowerCamel = (text: string): string => {
  const name = lowerFirst(upperCamel(text));
  return /^[0-9]/.test(name) ? `_${name}` : name;
};

/** effect names a component of a transformation's encoded side `<Id>Encoded`; drop the suffix. */
const encodedSuffix = /Encoded$/;

/** An ID component (`LinkId`) becomes a `LinkID` type, after Swift's naming of acronyms. */
const idSuffix = /Id$/;

export const isIdComponent = (componentName: string): boolean =>
  idSuffix.test(componentName.replace(encodedSuffix, ""));

/** The Swift type name of a component. */
export const typeName = (componentName: string): string => {
  const name = componentName.replace(encodedSuffix, "");
  return idSuffix.test(name) ? name.replace(idSuffix, "ID") : name;
};

/** The name of a type nested in a struct for the inline enum of one of its properties. */
export const nestedTypeName = (property: string): string => {
  const name = upperCamel(property);
  return reservedTypeNames.has(name) ? `${name}Value` : name;
};
