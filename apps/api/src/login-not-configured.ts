import * as GoogleConfig from "@stash/backend-platform/google-config";

// A deploy may run before Sign in with Google is set up (no `GOOGLE_CLIENT_ID` and
// `GOOGLE_CLIENT_SECRET`). Its routes (start, callback and linking) then answer 503 instead of
// calling Google with no client.
//
// Passkeys need no provider and always work. `GET /auth/providers` tells the web app which buttons
// to show. CORS headers are set so the SPA can read the answer; preflights still go through the
// api's own CORS middleware.
const googlePaths = new Set([
  "GET /auth/google/start",
  "GET /auth/google/callback",
  "POST /auth/google/link",
]);

export interface Env extends Partial<GoogleConfig.Env> {
  readonly WEB_ORIGIN: string;
}

const notConfigured = (env: Env, provider: string) =>
  Response.json(
    { _tag: "NotConfigured", message: `${provider} login is not configured on this deployment` },
    {
      status: 503,
      headers: {
        "access-control-allow-origin": env.WEB_ORIGIN,
        "access-control-allow-credentials": "true",
        vary: "Origin",
      },
    },
  );

export const handleLoginNotConfigured = (request: Request, env: Env): Response | undefined => {
  const route = `${request.method} ${new URL(request.url).pathname}`;
  if (googlePaths.has(route) && !GoogleConfig.isConfigured(env)) {
    return notConfigured(env, "Google");
  }
  return undefined;
};
