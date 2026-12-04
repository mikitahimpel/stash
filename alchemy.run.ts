// Infrastructure for Stash, declared with Alchemy v2 (beta). See docs/alchemy.md.
//
// Physical names are derived from the stack, the stage (`--stage` or ALCHEMY_STAGE) and the logical
// ids below, except on stage `prod`, which pins them (`PROD_NAMES`). The only personal value is the
// hostname of `prod`, committed at the owner's request. The
// Cloudflare account comes from CLOUDFLARE_ACCOUNT_ID or the Alchemy profile, used only by
// `alchemy deploy`.
// `alchemy dev` emulates every resource here locally and needs no credentials.
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as BuildMemo from "@stash/web/build-memo";
import * as Alchemy from "alchemy";
import * as D1State from "./alchemy-d1-state.ts";
import * as State from "alchemy/State";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpIncomingMessage from "effect/http/HttpIncomingMessage";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";

// The hostname stage `prod` is served on, given by the owner: the web app, the api under `/api`
// and the MCP server under `/mcp`. Its zone is in the deploy's Cloudflare account. Env
// (`STASH_DOMAIN`) overrides it. Any other deployed stage has no domain unless env sets one, and
// stays on `workers.dev`. The apex `seelater.link` is the landing page.
const PROD_DOMAIN = "app.seelater.link";

// Hostnames stage `prod` was served on before (#179), still attached to the `Web` Worker on its
// default domain: there it redirects pages to `PROD_DOMAIN` and keeps serving `/api` and `/mcp`,
// so paired extensions, the Mac agent and MCP connectors keep working with the old address.
const PROD_FORMER_DOMAINS = ["stash.mikitahimpel.com"];

// Physical names of the prod storage, fixed to the resources the first deploys created (#46), so a
// deploy adopts them by name even without state and never creates a second set. Other stages keep
// Alchemy's derived names (`stash-<LogicalId>-<stage>-<hash>`).
const PROD_NAMES = {
  Database: "stash-Database-prod-mf7bdmx2cin6nqko",
  EnrichmentQueue: "stash-enrichmentqueue-prod-xr6su4vb2weizt5f",
  OAuthState: "stash-OAuthState-prod-wtlexz4tokrclmex",
  Kv: "stash-Kv-prod-ddgdjqdf2o62pk44",
  Blobs: "stash-blobs-prod-c44vgsaqvuv5q444",
  Vectors: "stash-vectors-prod-7xiz3wsxkfqiiid4",
} as const;

// The apex the landing page (`Landing` below) is served on, on stage `prod`. The web app has its
// own hostname (`PROD_DOMAIN`).
const LANDING_DOMAIN = "seelater.link";

// Deployed stage `prod` keeps its state in D1 (see alchemy-d1-state.ts), so it no longer lives in
// the checkout that deployed. `alchemy dev` and other stages keep it in the gitignored `.alchemy/`.
const state = Layer.unwrap(
  Effect.gen(function* () {
    const stage = yield* Alchemy.Stage;
    const dev = yield* Alchemy.ALCHEMY_DEV;
    return stage === "prod" && !dev
      ? (D1State.d1State({ databaseName: "stash-alchemy-state" }) as Layer.Layer<
          State.State,
          never,
          HttpClient.HttpClient | FileSystem.FileSystem | Path.Path
        >)
      : State.localState();
  }).pipe(Effect.orDie),
);

export default Alchemy.Stack(
  "stash",
  {
    providers: Cloudflare.providers(),
    state,
  },
  Effect.gen(function* () {
    const port = yield* Config.Port("STASH_API_PORT").pipe(Config.withDefault(8787));
    const host = yield* Config.String("STASH_API_HOST").pipe(Config.withDefault("0.0.0.0"));
    const webPort = yield* Config.Port("STASH_WEB_PORT").pipe(Config.withDefault(8791));
    const webHost = yield* Config.String("STASH_WEB_HOST").pipe(Config.withDefault("0.0.0.0"));
    // The `/_smoke/*` routes exist only under `alchemy dev` (see apps/api/src/smoke-routes.ts).
    const dev = yield* Alchemy.ALCHEMY_DEV;
    const stage = yield* Alchemy.Stage;
    // The owner's Google address (#199): until the owner has a way in, the first Google sign-in
    // with this address becomes the owner's (docs/deploy.md#the-owners-first-sign-in). Personal, so
    // it comes from env only and is never committed; without it a new deploy has no owner sign-in.
    const ownerEmail = yield* Config.option(Config.String("OWNER_EMAIL"));
    // Sign in with Google (#178): an OAuth web client whose id is a plain var and whose secret is
    // bound as `secret_text`, both from env (`pass://Stash/Google/...`, see .env.example). Without
    // both, the Google button is hidden and its routes answer 503, so a stage deploys without
    // them. `alchemy dev` binds them only when set, and may point them at a fake OpenID provider
    // (`GOOGLE_FAKE_IDP`, the sign-in walk's): never on a deploy.
    const googleClientId = yield* Config.option(Config.String("GOOGLE_CLIENT_ID"));
    const googleClientSecret = yield* Config.option(Config.Redacted("GOOGLE_CLIENT_SECRET"));
    const googleFakeIdp = dev
      ? yield* Config.option(Config.String("GOOGLE_FAKE_IDP"))
      : Option.none<string>();
    // The iPhone app's passkeys (#215): the `Web` Worker serves apple-app-site-association with
    // `<APPLE_TEAM_ID>.<bundle id>`. The Team ID is not secret but is the owner's, so it comes from
    // env only; without it the file is a 404 and the app cannot sign in with a passkey.
    const appleTeamId = yield* Config.option(Config.String("APPLE_TEAM_ID"));
    const appleBundleId = yield* Config.option(Config.String("APPLE_BUNDLE_ID"));
    const mcpPort = yield* Config.Port("STASH_MCP_PORT").pipe(Config.withDefault(8790));
    // The classifier's key, bound as `secret_text`. `alchemy dev` never reads it, so local dev stays
    // credential-free (the enrichment consumer then retries each message, see apps/api/src/worker.ts).
    const anthropicApiKey = dev
      ? Option.none<Redacted.Redacted<string>>()
      : yield* Config.option(Config.Redacted("ANTHROPIC_API_KEY"));

    // Deployed Workers get fixed names: `stash-<role>` on stage `prod`, `stash-<role>-<stage>`
    // otherwise. `alchemy dev` keeps the derived names.
    const workerName = (role: string) =>
      stage === "prod"
        ? `stash-${role}`
        : `stash-${role}-${stage.toLowerCase().replace(/[^a-z0-9-]/g, "-")}`;
    const named = (role: string) => (dev ? {} : { name: workerName(role) });
    // The custom domain of a deployed stage: a bare hostname whose zone is in the Cloudflare
    // account. `alchemy dev` has none. An empty `STASH_DOMAIN` keeps a stage on `workers.dev`.
    const domain = dev
      ? Option.none<string>()
      : Option.filter(
          yield* Config.option(
            stage === "prod"
              ? Config.String("STASH_DOMAIN").pipe(Config.withDefault(PROD_DOMAIN))
              : Config.String("STASH_DOMAIN"),
          ),
          (name) => name !== "",
        );
    // Only prod on its default domain has former domains; an overridden domain starts fresh.
    const usesProdDomain = stage === "prod" && Option.contains(domain, PROD_DOMAIN);
    const formerDomains = usesProdDomain ? PROD_FORMER_DOMAINS : [];
    // The public origins. Everything that names the site derives from them: the api's CORS and
    // the origin its live stream accepts (`WEB_ORIGIN`), the Connect page's MCP URL, the OAuth
    // issuer and MCP resource (`MCP_ORIGIN`), and the origin baked into the extension the site
    // serves (`STASH_WEB_ORIGIN` of the build). Session cookies are host-only, so they follow.
    //
    // With a domain, the site and the MCP server share it (`https://<domain>` and
    // `https://<domain>/mcp`): the `Web` Worker owns the hostname and hands the MCP paths to `Mcp`
    // through a Service Binding (see `Web` below), and `STASH_WEB_ORIGIN` / `STASH_MCP_ORIGIN` are
    // not read. `mcpLegacy` is then the `workers.dev` address `Mcp` had before and the former
    // domains, where it keeps answering for connectors added with an old URL. Without a domain the origins are derived
    // from the fixed names and the account's workers.dev subdomain, unless set.
    const origins: {
      readonly web: string;
      readonly mcp: string;
      readonly mcpLegacy?: ReadonlyArray<string>;
    } = dev
      ? {
          web: yield* Config.String("STASH_WEB_ORIGIN").pipe(
            Config.withDefault("http://localhost:5173"),
          ),
          mcp: yield* Config.String("STASH_MCP_ORIGIN").pipe(
            Config.withDefault(`http://localhost:${mcpPort}`),
          ),
        }
      : yield* Effect.gen(function* () {
          const subdomain = yield* workersSubdomain;
          const workersDev = (role: string) =>
            `https://${workerName(role)}.${subdomain}.workers.dev`;
          if (Option.isSome(domain)) {
            const origin = `https://${domain.value}`;
            const formerOrigins = formerDomains.map((name) => `https://${name}`);
            return { web: origin, mcp: origin, mcpLegacy: [workersDev("mcp"), ...formerOrigins] };
          }
          return {
            web: yield* Config.String("STASH_WEB_ORIGIN").pipe(
              Config.withDefault(workersDev("web")),
            ),
            mcp: yield* Config.String("STASH_MCP_ORIGIN").pipe(
              Config.withDefault(workersDev("mcp")),
            ),
          };
        });
    const optional = <K extends string, A>(key: K, value: Option.Option<A>) =>
      Option.match(value, {
        onNone: () => ({}),
        onSome: (a) => ({ [key]: a }),
      }) as { readonly [P in K]?: A };

    const prodName = <K extends keyof typeof PROD_NAMES>(id: K, key: "name" | "title" = "name") =>
      stage === "prod" && !dev ? { [key]: PROD_NAMES[id] } : {};

    // Migrations are applied in order on every reconcile (`alchemy dev` and deploy). Bookkeeping
    // lives in Alchemy's `__alchemy_migrations` table. Paths resolve from the repo root.
    const db = yield* Cloudflare.D1.Database("Database", {
      migrations: "./apps/api/migrations",
      ...prodName("Database"),
    });
    const queue = yield* Cloudflare.Queues.Queue("EnrichmentQueue", prodName("EnrichmentQueue"));
    // OAuth clients, grants and tokens of the MCP server (`@cloudflare/workers-oauth-provider`).
    const oauthState = yield* Cloudflare.KV.Namespace(
      "OAuthState",
      prodName("OAuthState", "title"),
    );
    // Save rate limits of the `Api` Worker.
    const kv = yield* Cloudflare.KV.Namespace("Kv", prodName("Kv", "title"));
    // Extracted page text and transcripts, written by the enrichment consumer.
    const blobs = yield* Cloudflare.R2.Bucket("Blobs", prodName("Blobs"));
    // Link embeddings: `@cf/baai/bge-m3` vectors (1024-d), compared by cosine similarity. Vectorize
    // and Workers AI have no local provider, so only a deploy creates and binds them.
    const vectors = dev
      ? undefined
      : yield* Cloudflare.Vectorize.Index("Vectors", {
          dimensions: 1024,
          metric: "cosine",
          ...prodName("Vectors"),
        });
    // Semantic search filters every query on the vector metadata `userId` (#177), and Vectorize
    // filters only on a property with a metadata index. Vectorize indexes a vector's metadata
    // only when the vector is written after the index exists, so the index must be there before
    // the new code writes its first vector: the `Api` Worker takes the indexed property's name
    // from this resource (`VECTORS_USER_PROPERTY`), which makes the Worker depend on it and
    // deploy after it. The vectors stored before the index are written again by the hourly cron
    // (`backfill-vectors.ts`).
    const vectorsUserIndex =
      vectors === undefined
        ? undefined
        : yield* Cloudflare.Vectorize.MetadataIndex("VectorsUserIndex", {
            indexName: vectors.indexName,
            propertyName: "userId",
            indexType: "string",
          });

    const api = yield* Cloudflare.Worker("Api", {
      main: "./apps/api/src/worker.ts",
      ...named("api"),
      env: {
        DB: db,
        ENRICHMENT_QUEUE: queue,
        KV: kv,
        BLOBS: blobs,
        // The Worker's own Durable Object class `LinkEvents` (apps/api/src/worker.ts): one object
        // per user holds the open WebSockets of `GET /events` (the live link updates). Alchemy
        // creates the class with SQLite storage, the only kind a new namespace can have, and
        // drives its class migration. A namespace has no name of its own: it belongs to the
        // Worker script, which `named("api")` fixes, so `PROD_NAMES` has nothing to pin here.
        LINK_EVENTS: Cloudflare.DurableObject("LinkEvents"),
        ...(vectors === undefined || vectorsUserIndex === undefined
          ? {}
          : {
              VECTORS: vectors,
              AI: Cloudflare.Workers.AI(),
              VECTORS_USER_PROPERTY: vectorsUserIndex.propertyName,
            }),
        WEB_ORIGIN: origins.web,
        // For the Connect page's Claude guide (`GET /connect/info` answers `<MCP_ORIGIN>/mcp`).
        MCP_ORIGIN: origins.mcp,
        ...optional("OWNER_EMAIL", ownerEmail),
        ...optional("GOOGLE_CLIENT_ID", googleClientId),
        ...optional("GOOGLE_CLIENT_SECRET", googleClientSecret),
        ...optional("GOOGLE_FAKE_IDP", googleFakeIdp),
        ...optional("ANTHROPIC_API_KEY", anthropicApiKey),
        SMOKE_ROUTES: dev ? "on" : "off",
      },
      // Auto-done of stale Zen tabs (daily), the weekly digest (Mondays) and the requeue of links
      // still waiting for enrichment (hourly), in UTC. Must match the expressions in
      // packages/backend/server/src/scheduled-handler.ts, which dispatches on them.
      crons: ["0 3 * * *", "0 6 * * 1", "0 * * * *"],
      dev: { host, port, strictPort: true },
    });

    yield* Cloudflare.Queues.Consumer("EnrichmentConsumer", {
      queueId: queue.queueId,
      scriptName: api.workerName,
      settings: { batchSize: 10, maxWaitTimeMs: 1000 },
    });

    // Bindings must match apps/mcp/src/worker-env.ts.
    const mcp = yield* Cloudflare.Worker("Mcp", {
      main: "./apps/mcp/src/worker.ts",
      ...named("mcp"),
      env: {
        // The api's `InternalApi` entrypoint: the public `StashApi` plus
        // `POST /internal/mcp-tokens/session`, which mints the api token for each grant when a user
        // authorizes Claude. A named
        // entrypoint is reachable only through this binding, never from the internet.
        API: Cloudflare.WorkerEntrypoint(api, "InternalApi"),
        OAUTH_KV: oauthState,
        MCP_ORIGIN: origins.mcp,
        // On a custom domain the two origins are one: the sign-in pages then use the web app's
        // own sign-in (passkey or Google) through its session cookie.
        WEB_ORIGIN: origins.web,
        ...optional(
          "MCP_LEGACY_ORIGINS",
          Option.map(Option.fromNullishOr(origins.mcpLegacy), (list) => list.join(",")),
        ),
      },
      dev: { host, port: mcpPort, strictPort: true },
    });

    // The SPA, served as Workers Static Assets, with the api same-origin under `/api`: the `Web`
    // Worker (`apps/web/src/web-worker.ts`) forwards `/api/*` to `Api` through the `API` Service
    // Binding with the prefix stripped, so the session cookie is first-party (`*.workers.dev` is
    // on the Public Suffix List, so `stash-web` and `stash-api` are different sites). The Worker
    // runs first for every path but the static files under `/assets/` and `/downloads/`, and
    // hands what is not its own to the assets, where unknown paths fall back to `index.html` so
    // the client router takes over. The build needs no api URL: the client calls
    // `/api` on its own origin. `alchemy dev` builds `apps/web` and serves `dist/` the same way,
    // against the local `Api`. For hot reload use `pnpm dev:web` (Vite, which proxies `/api`).
    // `build:deploy` also puts the installable clients under `/downloads/` (the Connect page links
    // them): the Zen / Firefox extension (`stash-extension.xpi`, signed when `WEB_EXT_API_KEY` and
    // `WEB_EXT_API_SECRET` are set, see apps/extension/README.md) and the Mac agent with its
    // installer (`stash-mac-agent.mjs`, `install-mac-agent.sh`). `alchemy dev` skips them and keeps
    // the plain build, which starts much faster. The build gets the site's own origin as
    // `STASH_WEB_ORIGIN` (`env` also reaches the build command), and the extension build bakes it
    // in (`@stash/ext-build/build-origin`), so the `.xpi` this site serves pairs with this site
    // without asking for an address.
    //
    // With a domain, Alchemy attaches the hostname to this Worker as a Cloudflare custom domain
    // (it creates the DNS record and the certificate; the zone is looked up by name), and the
    // Worker also serves the MCP server on it: `/mcp`, `/authorize*`, `/token`, `/register` and
    // `/.well-known/oauth-*` go to `Mcp` through the `MCP` binding with the URL unchanged, so the
    // OAuth discovery documents name this host. The SPA has no route under those paths
    // (apps/web/smoke/web-worker.test.ts). The Worker keeps its `workers.dev` address: there it
    // answers a GET of a page with a 301 to the domain, and still serves `/api` to old clients. The
    // former domains are attached as aliases and answer the same way, and also serve the MCP paths.
    const web = yield* Cloudflare.Website.StaticSite("Web", {
      cwd: "./apps/web",
      command: dev ? "pnpm run build" : "pnpm run build:deploy",
      outdir: "dist",
      main: "./apps/web/src/web-worker.ts",
      ...named("web"),
      // Bindings must match `WorkerEnv` in apps/web/src/web-worker.ts.
      env: {
        API: api,
        ...(Option.isSome(domain) ? { MCP: mcp } : {}),
        STASH_WEB_ORIGIN: origins.web,
        ...(formerDomains.length > 0 ? { STASH_FORMER_HOSTS: formerDomains.join(",") } : {}),
        ...optional("APPLE_TEAM_ID", appleTeamId),
        ...optional("APPLE_BUNDLE_ID", appleBundleId),
      },
      ...(Option.isSome(domain)
        ? { domain: { name: domain.value, aliases: [...formerDomains] } }
        : {}),
      assets: {
        notFoundHandling: "single-page-application",
        runWorkerFirst: ["/*", "!/assets/*", "!/downloads/*"],
      },
      // Rebuild when an input of the build changes. The globs, and why they must stay narrow, are
      // in apps/web/scripts/build-memo.ts.
      memo: { include: BuildMemo.include(dev), lockfile: true },
      dev: { host: webHost, port: webPort },
    });

    // The landing page (apps/landing): a static build with no Worker code of its own, so Cloudflare's
    // asset layer serves every request. It shares nothing with the app: no bindings, its own
    // hostname. Stage `prod` serves it on the apex `LANDING_DOMAIN` (owner's decision, a zone in the
    // deploy's account; Alchemy creates the DNS record and certificate), and env (`LANDING_DOMAIN`)
    // overrides it. Any other deployed stage stays on `workers.dev` unless env names a domain, and
    // an empty `LANDING_DOMAIN` keeps `prod` there too.
    const landingDomain = dev
      ? Option.none<string>()
      : Option.filter(
          yield* Config.option(
            stage === "prod"
              ? Config.String("LANDING_DOMAIN").pipe(Config.withDefault(LANDING_DOMAIN))
              : Config.String("LANDING_DOMAIN"),
          ),
          (name) => name !== "",
        );
    const landingPort = yield* Config.Port("STASH_LANDING_PORT").pipe(Config.withDefault(8792));
    yield* Cloudflare.Website.StaticSite("Landing", {
      cwd: "./apps/landing",
      command: "pnpm run build",
      outdir: "dist",
      ...named("landing"),
      ...(Option.isSome(landingDomain) ? { domain: landingDomain.value } : {}),
      // The app itself, gitignored files (node_modules, dist) excluded; it bundles no workspace code.
      memo: { include: ["**/*"], lockfile: true },
      dev: { host: webHost, port: landingPort },
    });

    // With a domain, `webUrl` is `https://<domain>` and the MCP server is reached through it.
    return {
      url: api.url,
      mcpUrl: Option.isSome(domain) ? origins.mcp : mcp.url,
      webUrl: web.url,
    };
  }),
);

/**
 * The account's workers.dev subdomain (`<subdomain>` in `https://<name>.<subdomain>.workers.dev`),
 * read once from the Cloudflare API with the deploy's own credentials, or taken from
 * `CLOUDFLARE_WORKERS_SUBDOMAIN` (which Alchemy also honours). Neither value is ever logged.
 */
const workersSubdomain = Effect.gen(function* () {
  const configured = yield* Config.option(Config.String("CLOUDFLARE_WORKERS_SUBDOMAIN"));
  if (Option.isSome(configured) && configured.value !== "") return configured.value;
  const accountId = yield* Config.String("CLOUDFLARE_ACCOUNT_ID");
  const apiToken = yield* Config.Redacted("CLOUDFLARE_API_TOKEN");
  const client = (yield* HttpClient.HttpClient).pipe(HttpClient.filterStatusOk);
  const response = yield* client.execute(
    HttpClientRequest.get(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/subdomain`,
    ).pipe(HttpClientRequest.bearerToken(Redacted.value(apiToken))),
  );
  const body = yield* HttpIncomingMessage.schemaBodyJson(SubdomainResponse)(response);
  return body.result.subdomain;
}).pipe(
  Effect.provide(FetchHttpClient.layer),
  // The cause may quote the request URL, which holds the account id.
  Effect.mapError(
    () =>
      new Error(
        "Could not read the account's workers.dev subdomain. Set CLOUDFLARE_WORKERS_SUBDOMAIN, " +
          "or CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN (see docs/deploy.md).",
      ),
  ),
  Effect.orDie,
);

const SubdomainResponse = Schema.Struct({
  result: Schema.Struct({ subdomain: Schema.String }),
});
