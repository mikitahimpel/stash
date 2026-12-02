import * as Errors from "@stash/contracts-domain/errors";
import { Schema } from "effect";
import { HttpApiSchema } from "effect/http-api";

// The domain errors carry no HTTP knowledge. These are the same schemas with the status each one
// maps to on the wire. Private to this package: groups attach them to endpoints. The identifier
// sits on the encoded side, so the OpenAPI component is `NotFound`, not `NotFoundEncoded`.

export const NotFound = Errors.NotFound.pipe(
  Schema.annotateEncoded({ identifier: "NotFound" }),
  HttpApiSchema.status(404),
);
export const ValidationError = Errors.ValidationError.pipe(
  Schema.annotateEncoded({ identifier: "ValidationError" }),
  HttpApiSchema.status(400),
);
export const Unauthorized = Errors.Unauthorized.pipe(
  Schema.annotateEncoded({ identifier: "Unauthorized" }),
  HttpApiSchema.status(401),
);
export const Forbidden = Errors.Forbidden.pipe(
  Schema.annotateEncoded({ identifier: "Forbidden" }),
  HttpApiSchema.status(403),
);
export const RateLimited = Errors.RateLimited.pipe(
  Schema.annotateEncoded({ identifier: "RateLimited" }),
  HttpApiSchema.status(429),
);
export const Conflict = Errors.Conflict.pipe(
  Schema.annotateEncoded({ identifier: "Conflict" }),
  HttpApiSchema.status(409),
);
export const LoginNotAllowed = Errors.LoginNotAllowed.pipe(
  Schema.annotateEncoded({ identifier: "LoginNotAllowed" }),
  HttpApiSchema.status(403),
);
export const UpgradeRequired = Errors.UpgradeRequired.pipe(
  Schema.annotateEncoded({ identifier: "UpgradeRequired" }),
  HttpApiSchema.status(426),
);
