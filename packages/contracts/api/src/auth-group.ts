import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";
import * as Security from "./security.ts";

/** Who is signed in, and signing out. Signing in is in `signIn` (`./sign-in`). */
export class AuthGroup extends HttpApiGroup.make("auth").add(
  HttpApiEndpoint.get("me", "/auth/me", {
    success: Security.Principal,
  }).middleware(Security.Authorization),
  HttpApiEndpoint.post("logout", "/auth/logout", {
    success: HttpApiSchema.NoContent,
  }).middleware(Security.Authorization),
) {}
