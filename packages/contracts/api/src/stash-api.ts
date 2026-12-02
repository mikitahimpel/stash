import { HttpApi, OpenApi } from "effect/http-api";
import * as Auth from "./auth-group.ts";
import * as Connect from "./connect-group.ts";
import * as Devices from "./devices-group.ts";
import * as Digest from "./digest-group.ts";
import * as Events from "./events-group.ts";
import * as Invites from "./invites-group.ts";
import * as LinkEventComponent from "./link-event-component.ts";
import * as Links from "./links-group.ts";
import * as Members from "./members-group.ts";
import * as Pairings from "./pairings-group.ts";
import * as Search from "./search-group.ts";
import * as SignIn from "./sign-in-group.ts";
import * as Tabs from "./tabs-group.ts";
import * as Tokens from "./tokens-group.ts";

/**
 * The whole Stash HTTP API. `apps/api` serves it and every client derives from it. Its OpenAPI
 * spec, with `LinkEvent` added for the live stream, is committed as `openapi.json`.
 */
export class StashApi extends HttpApi.make("stash")
  .add(Links.LinksGroup)
  .add(Search.SearchGroup)
  .add(Tabs.TabsGroup)
  .add(Devices.DevicesGroup)
  .add(Tokens.TokensGroup)
  .add(Auth.AuthGroup)
  .add(Digest.DigestGroup)
  .add(Pairings.PairingsGroup)
  .add(Connect.ConnectGroup)
  .add(Events.EventsGroup)
  .add(Members.MembersGroup)
  .add(Invites.InvitesGroup)
  .add(SignIn.SignInGroup)
  .annotateMerge(
    OpenApi.annotations({
      title: "Stash API",
      transform: LinkEventComponent.addLinkEvent,
    }),
  ) {}
