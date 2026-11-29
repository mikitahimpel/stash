<script setup lang="ts">
import { injectRegistry, useAtomValue } from "@effect/atom-vue";
import ErrorState from "@stash/web-ui/error-state";
import ListRow from "@stash/web-ui/list-row";
import ListRowSkeleton from "@stash/web-ui/list-row-skeleton";
import ListRowTitle from "@stash/web-ui/list-row-title";
import SectionHeader from "@stash/web-ui/section-header";
import { useDelayedLoading } from "@stash/web-ui/use-delayed-loading";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { computed } from "vue";
import * as MembersAtoms from "../members/members-atoms.ts";
import * as SettingsRows from "../settings-rows.ts";
import SecuritySection from "../security/security-section.vue";

// Settings → Account: who is signed in, today's AI summaries for a user with a daily cap (a
// quiet line), then the ways this user signs in.
const account = useAtomValue(() => MembersAtoms.account);
const me = computed(() => (AsyncResult.isSuccess(account.value) ? account.value.value : undefined));
// The skeleton shows only on a first load that takes a while; before that the row holds its
// place unseen.
const loading = useDelayedLoading(() => AsyncResult.isInitial(account.value));
const registry = injectRegistry();
const retry = () => registry.refresh(MembersAtoms.account);
const notice = computed(() =>
  me.value === undefined ? undefined : MembersAtoms.quotaNotice(me.value.ai),
);
</script>

<template>
  <section aria-label="Account" class="flex flex-col gap-1" data-test="account">
    <SectionHeader title="Profile" />
    <ErrorState
      v-if="AsyncResult.isFailure(account)"
      title="Couldn't load your account"
      @retry="retry"
    />
    <ul
      v-else-if="me === undefined"
      aria-busy="true"
      :data-state="loading ? 'loading' : undefined"
      :class="loading ? undefined : 'invisible'"
    >
      <ListRowSkeleton as="li" />
    </ul>
    <ul v-else>
      <ListRow as="li" data-test="profile">
        <template #title>
          <ListRowTitle v-bind="{ 'data-test': 'display-name' }">{{ me.displayName }}</ListRowTitle>
        </template>
        <template #meta>
          <span>{{ me.role === "owner" ? "Owner" : "Member" }}</span>
          <span>joined {{ SettingsRows.formatDate(me.createdAt) }}</span>
        </template>
      </ListRow>
      <ListRow v-if="notice" as="li" data-test="ai-quota">
        <template #title>
          <ListRowTitle muted>{{ notice }}</ListRowTitle>
        </template>
      </ListRow>
    </ul>
  </section>

  <SecuritySection />
</template>
