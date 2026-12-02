import * as OpenApi from "./open-api.ts";
import * as Names from "./swift-names.ts";
import * as SwiftLines from "./swift-lines.ts";
import * as Types from "./swift-types.ts";

// Renders the paths of the spec as group clients: `stash.links.get(id:)` is an
// `async throws(LinksGetError)` method on `LinksClient`, and `LinksGetError` has one case per error
// response plus `unexpected` for everything the spec does not describe. The hand-written
// `StashClient` (packages/ios/api) does the HTTP.

const jsonMediaType = "application/json";

/** effect's `NumberFromString` in a query (Stash uses it for counts such as `limit`). */
const numberStringPattern = "^[+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+)(?:[Ee][+-]?\\d+)?$";

/** A query flag (`seen=true`) is a two-value string enum on the wire. */
const booleanLiterals = ["true", "false"];

/** Local names in a generated method; a parameter with one of these names would shadow it. */
const reservedLocals = new Set(["request", "response", "error", "client"]);

type Encoding = "string" | "rawValue" | "bool" | "int" | "date";

type Parameter = {
  readonly jsonName: string;
  readonly name: string;
  readonly swift: string;
  readonly encoding: Encoding;
  readonly required: boolean;
};

type ErrorCase = { readonly status: string; readonly caseName: string; readonly typeName: string };

type Endpoint = {
  readonly method: string;
  readonly path: string;
  readonly name: string;
  readonly errorType: string;
  readonly pathParameters: ReadonlyArray<Parameter>;
  readonly queryParameters: ReadonlyArray<Parameter>;
  readonly bodyType: string | undefined;
  readonly success: { readonly status: string; readonly type: string | undefined };
  readonly errors: ReadonlyArray<ErrorCase>;
};

type Group = {
  readonly property: string;
  readonly typeName: string;
  readonly endpoints: ReadonlyArray<Endpoint>;
};

export type Skipped = { readonly operationId: string; readonly reason: string };

// --- Reading the spec ---

const sameValues = (a: ReadonlyArray<string>, b: ReadonlyArray<string>): boolean =>
  a.length === b.length && a.every((value, index) => value === b[index]);

const refEncoding = (spec: OpenApi.Spec, ref: string, where: string): Encoding => {
  const name = OpenApi.refTarget(ref, where);
  if (name === Types.timestampComponent) return "date";
  const decl = Types.declOf(spec, name, OpenApi.component(spec, name, where));
  if (decl?.kind === "id" || decl?.kind === "enum") return "rawValue";
  if (decl?.kind === "alias" && decl.target === "String") return "string";
  if (decl?.kind === "alias" && decl.target === "Int") return "int";
  return OpenApi.unsupported(where, `parameter of type ${name}`);
};

const inlineParameter = (schema: OpenApi.JsonSchema, where: string) => {
  const literals = OpenApi.literalUnion(schema);
  if (literals !== undefined && sameValues(literals, booleanLiterals)) {
    return { swift: "Bool", encoding: "bool" as const };
  }
  if (literals !== undefined) return OpenApi.unsupported(where, "inline enum parameter");
  if (schema.type === "string" && schema.pattern === numberStringPattern) {
    return { swift: "Int", encoding: "int" as const };
  }
  if (schema.type === "string") return { swift: "String", encoding: "string" as const };
  if (schema.type === "integer") return { swift: "Int", encoding: "int" as const };
  if (schema.type === "boolean") return { swift: "Bool", encoding: "bool" as const };
  return OpenApi.unsupported(where, `parameter schema ${JSON.stringify(schema)}`);
};

const parameterOf = (
  spec: OpenApi.Spec,
  parameter: OpenApi.Parameter,
  where: string,
): Parameter => {
  const at = `${where} ${parameter.name}`;
  const name = Names.lowerCamel(parameter.name);
  if (reservedLocals.has(name)) OpenApi.unsupported(at, "parameter name shadows a local");
  const required = parameter.in === "path" || parameter.required === true;
  if (parameter.schema.$ref !== undefined) {
    const swift = Types.typeOf(spec, parameter.schema, at).swift;
    const encoding = refEncoding(spec, parameter.schema.$ref, at);
    return { jsonName: parameter.name, name, swift, encoding, required };
  }
  return { jsonName: parameter.name, name, required, ...inlineParameter(parameter.schema, at) };
};

const contentType = (
  spec: OpenApi.Spec,
  content: OpenApi.Content | undefined,
  where: string,
): string | undefined => {
  if (content === undefined) return undefined;
  const json = content[jsonMediaType] ?? OpenApi.unsupported(where, "content is not JSON");
  const type = Types.typeOf(spec, json.schema, where);
  return type.nullable ? `${type.swift}?` : type.swift;
};

const isSuccess = (status: string): boolean => status.startsWith("2");
const isRedirect = (status: string): boolean => status.startsWith("3");

/** The WebSocket upgrade status: such an endpoint is a stream, written by hand. */
const upgradeRequired = "426";

const skipReason = (operation: OpenApi.Operation): string | undefined => {
  const statuses = Object.keys(operation.responses);
  if (statuses.includes(upgradeRequired)) return "a WebSocket (426 for a plain request)";
  const answers = statuses.filter((status) => isSuccess(status) || isRedirect(status));
  if (answers.length > 0 && answers.every(isRedirect)) return "a browser redirect";
  return undefined;
};

const errorCases = (
  spec: OpenApi.Spec,
  operation: OpenApi.Operation,
  where: string,
): ReadonlyArray<ErrorCase> => {
  const cases = Object.entries(operation.responses)
    .filter(([status]) => !isSuccess(status))
    .map(([status, response]) => {
      const typeName =
        contentType(spec, response.content, `${where} ${status}`) ??
        OpenApi.unsupported(`${where} ${status}`, "error response without a body");
      return { status, caseName: Names.lowerCamel(typeName), typeName };
    });
  const names = cases.map(({ caseName }) => caseName);
  if (new Set(names).size !== names.length) OpenApi.unsupported(where, "error cases collide");
  return cases;
};

const successOf = (spec: OpenApi.Spec, operation: OpenApi.Operation, where: string) => {
  const successes = Object.entries(operation.responses).filter(([status]) => isSuccess(status));
  const [first, ...rest] = successes;
  if (first === undefined || rest.length > 0) {
    return OpenApi.unsupported(where, "expected exactly one success response");
  }
  const [status, response] = first;
  return { status, type: contentType(spec, response.content, `${where} ${status}`) };
};

const bodyTypeOf = (spec: OpenApi.Spec, operation: OpenApi.Operation, where: string) => {
  const body = operation.requestBody;
  if (body === undefined) return undefined;
  if (body.required !== true) return OpenApi.unsupported(where, "optional request body");
  return contentType(spec, body.content, `${where} body`);
};

const groupKey = (operation: OpenApi.Operation): string =>
  operation.tags?.[0] ?? operation.operationId.split(".")[0] ?? operation.operationId;

const operationName = (operationId: string): string =>
  operationId.slice(operationId.indexOf(".") + 1);

/**
 * An endpoint named after its group (`search.search`) is the group's `callAsFunction`, so the call
 * reads `stash.search(q:)` instead of `stash.search.search(q:)`.
 */
const isGroupCall = (operation: OpenApi.Operation): boolean =>
  operationName(operation.operationId) === groupKey(operation);

const methodName = (operation: OpenApi.Operation): string =>
  isGroupCall(operation)
    ? "callAsFunction"
    : Names.identifier(operationName(operation.operationId));

/** `LinksGetError`, or `SearchError` for the group call of `search`. */
const errorTypeName = (operation: OpenApi.Operation): string => {
  const group = Names.upperCamel(groupKey(operation));
  const name = isGroupCall(operation) ? "" : Names.upperCamel(operationName(operation.operationId));
  return `${group}${name}Error`;
};

const endpointOf = (
  spec: OpenApi.Spec,
  path: string,
  method: string,
  operation: OpenApi.Operation,
): Endpoint => {
  const where = operation.operationId;
  const parameters = (operation.parameters ?? []).map((p) => ({
    in: p.in,
    parameter: parameterOf(spec, p, where),
  }));
  const query = parameters.filter((p) => p.in === "query").map((p) => p.parameter);
  return {
    method: method.toUpperCase(),
    path,
    name: methodName(operation),
    errorType: errorTypeName(operation),
    pathParameters: parameters.filter((p) => p.in === "path").map((p) => p.parameter),
    // Required query parameters first, so the optional ones can default to nil at the end.
    queryParameters: [...query.filter((p) => p.required), ...query.filter((p) => !p.required)],
    bodyType: bodyTypeOf(spec, operation, where),
    success: successOf(spec, operation, where),
    errors: errorCases(spec, operation, where),
  };
};

/** The endpoints of the spec in group clients, and those left to hand-written code. */
export const groupsOf = (
  spec: OpenApi.Spec,
): { readonly groups: ReadonlyArray<Group>; readonly skipped: ReadonlyArray<Skipped> } => {
  const byGroup = new Map<string, Array<Endpoint>>();
  const skipped: Array<Skipped> = [];
  for (const [path, methods] of Object.entries(spec.paths)) {
    for (const [method, operation] of Object.entries(methods)) {
      const reason = skipReason(operation);
      if (reason !== undefined) {
        skipped.push({ operationId: operation.operationId, reason });
        continue;
      }
      const key = groupKey(operation);
      const endpoints = byGroup.get(key) ?? [];
      endpoints.push(endpointOf(spec, path, method, operation));
      byGroup.set(key, endpoints);
    }
  }
  const groups = [...byGroup].map(([key, endpoints]) => ({
    property: Names.lowerCamel(key),
    typeName: `${Names.upperCamel(key)}Client`,
    endpoints,
  }));
  return { groups, skipped };
};

// --- Rendering ---

const { indent } = SwiftLines;

/** A Swift expression for the wire text of a parameter value. */
const encodeValue = (encoding: Encoding, value: string): string => {
  switch (encoding) {
    case "string":
      return value;
    case "rawValue":
      return `${value}.rawValue`;
    case "bool":
      return `(${value} ? "true" : "false")`;
    case "int":
      return `String(${value})`;
    case "date":
      return `StashDate.string(from: ${value})`;
  }
};

const queryValue = (parameter: Parameter): string => {
  const name = Names.identifier(parameter.name);
  if (parameter.required) return encodeValue(parameter.encoding, name);
  if (parameter.encoding === "string") return name;
  if (parameter.encoding === "rawValue") return `${name}?.rawValue`;
  return `${name}.map { ${encodeValue(parameter.encoding, "$0")} }`;
};

/** The text of a Swift string literal without its quotes. */
const escapeText = (text: string): string => JSON.stringify(text).slice(1, -1);

const pathTemplate = /\{([^}]+)\}/g;

/** `/links/{id}` → `"/links/\(StashRequest.pathSegment(id.rawValue))"`. */
const pathLiteral = (endpoint: Endpoint): string => {
  const interpolation = (jsonName: string): string => {
    const parameter =
      endpoint.pathParameters.find((p) => p.jsonName === jsonName) ??
      OpenApi.unsupported(endpoint.path, `no parameter for {${jsonName}}`);
    const value = encodeValue(parameter.encoding, Names.identifier(parameter.name));
    return `\\(StashRequest.pathSegment(${value}))`;
  };
  // `split` with a capturing group alternates text and parameter names.
  const parts = endpoint.path.split(pathTemplate);
  const literal = parts
    .map((part, index) => (index % 2 === 0 ? escapeText(part) : interpolation(part)))
    .join("");
  return `"${literal}"`;
};

const signature = (endpoint: Endpoint): ReadonlyArray<string> => {
  const parameter = (p: Parameter) => {
    const label = `${Names.identifier(p.name)}: ${p.swift}`;
    return p.required ? label : `${label}? = nil`;
  };
  const body = endpoint.bodyType === undefined ? [] : [`_ body: ${endpoint.bodyType}`];
  const parameters = [
    ...endpoint.pathParameters.map(parameter),
    ...body,
    ...endpoint.queryParameters.map(parameter),
  ];
  const result = endpoint.success.type === undefined ? "" : ` -> ${endpoint.success.type}`;
  const throwsClause = `async throws(${endpoint.errorType})`;
  const head = `public func ${endpoint.name}`;
  return SwiftLines.wrapList(head, parameters, ` ${throwsClause}${result} {`, 1);
};

const unexpected = (endpoint: Endpoint): string => `${endpoint.errorType}.unexpected`;

const requestLines = (endpoint: Endpoint): ReadonlyArray<string> => {
  const mutable = endpoint.bodyType !== undefined || endpoint.queryParameters.length > 0;
  const binding = mutable ? "var" : "let";
  const method = JSON.stringify(endpoint.method);
  const body =
    endpoint.bodyType === undefined
      ? []
      : [`request.body = try client.encode(body, orThrow: ${unexpected(endpoint)})`];
  return [
    `${binding} request = StashRequest(method: ${method}, path: ${pathLiteral(endpoint)})`,
    ...endpoint.queryParameters.map(
      (p) => `request.addQuery(${JSON.stringify(p.jsonName)}, ${queryValue(p)})`,
    ),
    ...body,
  ];
};

const decodeCall = (endpoint: Endpoint, type: string): string =>
  `try client.decode(${type}.self, from: response, orThrow: ${unexpected(endpoint)})`;

const successLines = (endpoint: Endpoint): ReadonlyArray<string> => {
  const { status, type } = endpoint.success;
  const body = type === undefined ? "return" : `return ${decodeCall(endpoint, type)}`;
  return [`case ${status}:`, `    ${body}`];
};

const errorLines = (endpoint: Endpoint, error: ErrorCase): ReadonlyArray<string> => [
  `case ${error.status}:`,
  `    let error = ${decodeCall(endpoint, error.typeName)}`,
  `    throw ${endpoint.errorType}.${error.caseName}(error)`,
];

const renderMethod = (endpoint: Endpoint): ReadonlyArray<string> => [
  `/// \`${endpoint.method} ${endpoint.path}\``,
  ...signature(endpoint),
  ...indent([
    ...requestLines(endpoint),
    `let response = try await client.send(request, orThrow: ${unexpected(endpoint)})`,
    "switch response.status {",
    ...successLines(endpoint),
    ...endpoint.errors.flatMap((error) => errorLines(endpoint, error)),
    "default:",
    `    throw ${unexpected(endpoint)}(.status(response.status, response.body))`,
    "}",
  ]),
  "}",
];

const renderErrorEnum = (endpoint: Endpoint): ReadonlyArray<string> => [
  `public enum ${endpoint.errorType}: Error, Sendable {`,
  ...indent([
    ...endpoint.errors.map((error) => `case ${error.caseName}(${error.typeName})`),
    "/// A failure the spec does not describe: transport, an undeclared status, a bad body.",
    "case unexpected(StashFailure)",
  ]),
  "}",
];

const renderGroup = (group: Group): ReadonlyArray<string> => [
  "",
  `public struct ${group.typeName}: Sendable {`,
  ...indent([
    "let client: StashClient",
    ...group.endpoints.flatMap((endpoint) => ["", ...renderMethod(endpoint)]),
  ]),
  "}",
  ...group.endpoints.flatMap((endpoint) => ["", ...renderErrorEnum(endpoint)]),
];

const renderAccessors = (groups: ReadonlyArray<Group>): ReadonlyArray<string> => [
  "",
  "extension StashClient {",
  ...indent(
    groups.map(
      (group) =>
        `public var ${group.property}: ${group.typeName} { ${group.typeName}(client: self) }`,
    ),
  ),
  "}",
];

const renderSkipped = (skipped: ReadonlyArray<Skipped>): ReadonlyArray<string> =>
  skipped.length === 0
    ? []
    : [
        "",
        "// Not generated (hand-written where a client needs them):",
        ...skipped.map(({ operationId, reason }) => `// - ${operationId}: ${reason}`),
      ];

export const renderEndpoints = (spec: OpenApi.Spec): ReadonlyArray<string> => {
  const { groups, skipped } = groupsOf(spec);
  return [
    "import Foundation",
    ...renderSkipped(skipped),
    ...renderAccessors(groups),
    ...groups.flatMap(renderGroup),
  ];
};
