import { Schema } from "effect";

/**
 * A moment in time: an ISO 8601 string on the wire, a `DateTime.Utc` once decoded. Every time
 * field of the contracts uses it.
 *
 * The identifier sits on the encoded side, so the OpenAPI spec names the component `Timestamp`
 * (on the decoded side it would be `TimestampEncoded`). effect drops `format: "date-time"` from
 * the spec, so this name is how a client generator knows the string is a date.
 */
export const Timestamp = Schema.DateTimeUtcFromString.pipe(
  Schema.annotateEncoded({ identifier: "Timestamp" }),
);
export type Timestamp = typeof Timestamp.Type;
