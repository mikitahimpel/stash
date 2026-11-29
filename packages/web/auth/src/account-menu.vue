<script setup lang="ts">
import { useAtomSet, useAtomValue } from "@effect/atom-vue";
import { LogOut } from "@lucide/vue";
import AvatarButton from "@stash/web-ui/avatar-button";
import DropdownMenu from "@stash/web-ui/dropdown-menu";
import DropdownMenuContent from "@stash/web-ui/dropdown-menu-content";
import DropdownMenuItem from "@stash/web-ui/dropdown-menu-item";
import DropdownMenuLabel from "@stash/web-ui/dropdown-menu-label";
import DropdownMenuSeparator from "@stash/web-ui/dropdown-menu-separator";
import DropdownMenuTrigger from "@stash/web-ui/dropdown-menu-trigger";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { computed, ref } from "vue";
import { useRouter } from "vue-router";
import * as AuthAtoms from "./auth-atoms.ts";
import * as Routes from "./routes.ts";

const props = defineProps<{
  /** Something in the menu that needs a look, such as `offline`: a dot on the button, and its name. */
  alert?: string | undefined;
  /** Who is signed in (their name), a quiet line at the top of the menu once it is known. */
  heading?: string | undefined;
}>();
defineSlots<{ default?: () => unknown }>();

const router = useRouter();

const me = useAtomValue(() => AuthAtoms.me);
// The avatar: the first letter of the login, else of the name, or an icon until one is known.
const initial = computed(() => {
  if (!AsyncResult.isSuccess(me.value) || me.value.value.kind !== "user") return undefined;
  const source = me.value.value.login ?? props.heading;
  return source?.charAt(0).toUpperCase() || undefined;
});

const name = computed(() => (props.alert ? `Account (${props.alert})` : "Account"));

const logout = useAtomSet(() => AuthAtoms.logout, { mode: "promiseExit" });
const pending = ref(false);

// The login page follows whatever the api answers: on `Unauthorized` the session was already gone.
const signOut = async () => {
  pending.value = true;
  try {
    await logout(undefined);
    await router.push({ name: Routes.login });
  } finally {
    pending.value = false;
  }
};

// The one control at the end of the app header: who is signed in on top, then the default slot
// (what else belongs in the menu), and Sign out last.
</script>

<template>
  <DropdownMenu>
    <DropdownMenuTrigger as-child>
      <AvatarButton
        :initial="initial"
        :alert="alert !== undefined"
        v-bind="{ 'aria-label': name, title: name, 'data-test': 'account-menu' }"
      />
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" class="min-w-56">
      <template v-if="heading">
        <DropdownMenuLabel
          class="truncate"
          v-bind="{ 'data-test': 'account-name', title: heading }"
        >
          {{ heading }}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
      </template>
      <template v-if="$slots.default">
        <slot />
        <DropdownMenuSeparator />
      </template>
      <DropdownMenuItem :disabled="pending" data-test="sign-out" @select="signOut">
        <LogOut aria-hidden="true" />
        Sign out
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
