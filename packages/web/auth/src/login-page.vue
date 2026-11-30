<script setup lang="ts">
import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-vue";
import type * as Invite from "@stash/contracts-domain/invite";
import Button from "@stash/web-ui/button";
import CenteredScreen from "@stash/web-ui/centered-screen";
import TextLink from "@stash/web-ui/text-link";
import * as PageNavigation from "@stash/web-platform/page-navigation";
import Wordmark from "@stash/web-ui/wordmark";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { computed, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import * as AuthAtoms from "./auth-atoms.ts";
import * as InviteAtoms from "./invite-atoms.ts";
import * as Routes from "./routes.ts";
import * as SignInAtoms from "./sign-in-atoms.ts";

// What the page reads when it has no invite to check.
const noInvite = Atom.make(AsyncResult.initial<InviteAtoms.InviteState>());

const props = defineProps<{
  /**
   * The token of the invite link the page was opened with (`/invite/<token>`); `null` for a link
   * that has not the shape of one. Not set on the plain login page.
   */
  invite?: Invite.InviteToken | null;
}>();

// An invite link says what it is before anyone signs in: an open invite, or one that no longer
// works. Signing in is offered either way: someone with an account needs no invite.
const inviteCheck = useAtomValue(() =>
  props.invite ? InviteAtoms.invite(props.invite) : noInvite,
);
const inviteState = computed(() => {
  if (props.invite === undefined) return undefined;
  if (props.invite === null) return "closed";
  if (AsyncResult.isSuccess(inviteCheck.value)) return inviteCheck.value.value.state;
  // Asking failed (no connection): say nothing wrong, the sign-in itself will tell.
  return AsyncResult.isFailure(inviteCheck.value) ? "unknown" : "checking";
});

const route = useRoute();
const router = useRouter();
const setSignedOut = useAtomSet(() => AuthAtoms.signedOut);

// Signed in: the session cookie is set, and the guard lets the app through to the page the user
// wanted. A page outside the app (the MCP sign-in's `/authorize/session`) is a full navigation.
const signedIn = ref(false);
const openApp = () => {
  signedIn.value = true;
  setSignedOut(false);
  const path = Routes.returnTo(route.query);
  if (Routes.isServerPath(path)) PageNavigation.navigateTo(path);
  else void router.push(path);
};

// Passkeys and Google.
const providers = useAtomValue(() => SignInAtoms.providers);
const googleOn = computed(
  () => AsyncResult.isSuccess(providers.value) && providers.value.value.google,
);
// An open invite makes a new account with a passkey; otherwise a passkey signs in.
const joining = computed(() => props.invite && inviteState.value === "open");
const [passkeyIn, runSignIn] = useAtom(() => SignInAtoms.signInWithPasskey);
const [passkeyUp, runSignUp] = useAtom(() => SignInAtoms.signUpWithPasskey);
const passkeyResult = ref<"in" | "up" | undefined>();
const passkeyOutcome = computed(() => {
  const result = passkeyResult.value === "up" ? passkeyUp.value : passkeyIn.value;
  return passkeyResult.value !== undefined && AsyncResult.isSuccess(result)
    ? result.value
    : undefined;
});
const passkeyBusy = computed(
  () =>
    (passkeyResult.value === "up" ? passkeyUp.value : passkeyIn.value).waiting &&
    passkeyResult.value !== undefined,
);
watch(passkeyOutcome, (outcome) => {
  if (outcome === "signedIn") openApp();
});
const passkey = (mode: "in" | "up") => {
  passkeyResult.value = mode;
  if (mode === "up" && props.invite) runSignUp(props.invite);
  else runSignIn();
};
const passkeyText = computed(() => {
  switch (passkeyOutcome.value) {
    case "unknown":
      return "This passkey doesn't open an account in this stash.";
    case "exists":
      return "This device already has a passkey for this account.";
    case "unsupported":
      return "This browser can't use passkeys. Continue with Google.";
    case "closed":
      return "This invite link no longer works. Ask for a new one.";
    case "rateLimited":
      return "Too many tries. Wait a minute and try again.";
    case "failed":
      return "Couldn't sign in with the passkey. Check the connection and try again.";
    default:
      return undefined;
  }
});

const google = () =>
  PageNavigation.navigateTo(
    SignInAtoms.googleStartUrl({
      invite: joining.value ? (props.invite ?? undefined) : undefined,
      redirect: Routes.returnTo(route.query),
    }),
  );
// The Google callback comes back with `?signin=<code>` when it did not sign anyone in.
const googleText = computed(() => SignInAtoms.googleErrorText(route.query[SignInAtoms.errorParam]));
</script>

<template>
  <CenteredScreen>
    <Wordmark as="h1" size="xl" />

    <template v-if="!signedIn">
      <!-- The line keeps its place while the invite is checked, so the buttons do not move. -->
      <p
        v-if="inviteState !== undefined"
        class="max-w-sm text-center text-body"
        :class="inviteState === 'checking' || inviteState === 'unknown' ? 'invisible' : undefined"
        :role="inviteState === 'closed' ? 'alert' : undefined"
        data-test="invite"
        :data-state="inviteState"
      >
        {{
          inviteState === "closed"
            ? "This invite link no longer works. If you already have an account, sign in."
            : "You were invited to Stash. Choose how you'll sign in."
        }}
      </p>
      <p
        v-if="googleText ?? passkeyText"
        role="alert"
        class="max-w-sm text-center text-body"
        data-test="sign-in-error"
      >
        {{ passkeyText ?? googleText }}
      </p>
      <div class="flex w-full max-w-xs flex-col gap-2">
        <Button as-child variant="primary" size="lg" class="w-full">
          <button
            type="button"
            :disabled="passkeyBusy"
            data-test="passkey"
            @click="passkey(joining ? 'up' : 'in')"
          >
            Continue with passkey
          </button>
        </Button>
        <Button v-if="googleOn" as-child size="lg" class="w-full">
          <button type="button" data-test="google" @click="google">Continue with Google</button>
        </Button>
      </div>
      <p class="text-meta text-muted-foreground">
        <template v-if="joining">
          Already a member?
          <TextLink as-child
            ><button type="button" data-test="passkey-sign-in" @click="passkey('in')">
              Sign in with a passkey
            </button></TextLink
          >
        </template>
        <template v-else>Face ID, Touch ID or a security key</template>
      </p>
    </template>

    <p v-else class="text-body text-muted-foreground" data-test="signed-in">
      Signed in. Opening stash…
    </p>
  </CenteredScreen>
</template>
