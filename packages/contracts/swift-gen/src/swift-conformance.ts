import type * as Types from "./swift-types.ts";

// Renders the table the Swift conformance test looks fixtures up in: for each model type, a
// closure that decodes a fixture and encodes it again (`roundTrip` lives in the hand-written test).

const hasCodableType = (decl: Types.Decl): boolean => decl.kind !== "alias";

export const renderConformance = (decls: ReadonlyArray<Types.Decl>): ReadonlyArray<string> => [
  "import Foundation",
  "import StashAPI",
  "",
  "/// Decodes a fixture of the named schema and encodes the value again.",
  "let conformanceRoundTrips: [String: @Sendable (Data) throws -> Data] = [",
  ...decls
    .filter(hasCodableType)
    .map(
      (decl) => `    ${JSON.stringify(decl.component)}: { try roundTrip(${decl.name}.self, $0) },`,
    ),
  "]",
];
