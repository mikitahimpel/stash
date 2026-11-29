<script setup lang="ts">
import { injectRegistry, useAtomSet, useAtomValue } from "@effect/atom-vue";
import Button from "@stash/web-ui/button";
import ErrorState from "@stash/web-ui/error-state";
import ListRow from "@stash/web-ui/list-row";
import ListRowSkeleton from "@stash/web-ui/list-row-skeleton";
import ListRowTitle from "@stash/web-ui/list-row-title";
import SectionHeader from "@stash/web-ui/section-header";
import { useDelayedLoading } from "@stash/web-ui/use-delayed-loading";
import * as Exit from "effect/Exit";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { computed, ref } from "vue";
import RevokeTokenDialog from "../revoke-token-dialog.vue";
import * as SettingsAtoms from "../settings-atoms.ts";
import * as SettingsRows from "../settings-rows.ts";

// Settings → Developer: every API token (a device's, or a user token such as Claude's), with
// Revoke. New tokens are made from a device in Devices & connections.
const registry = injectRegistry();
const rows = useAtomValue(() => SettingsAtoms.rows);
const loading = useDelayedLoading(() => AsyncResult.isInitial(rows.value));
const retry = () => SettingsAtoms.refresh(registry);
const count = computed(() =>
  AsyncResult.isSuccess(rows.value) ? { count: rows.value.value.tokens.length } : {},
);

// Revoking asks for confirmation first.
const revoke = useAtomSet(() => SettingsAtoms.revokeToken, { mode: "promiseExit" });
const revoking = ref<SettingsRows.TokenRow>();
const revokePending = ref(false);
const revokeError = ref<string>();
const askRevoke = (row: SettingsRows.TokenRow) => {
  revokeError.value = undefined;
  revoking.value = row;
};
const confirmRevoke = async () => {
  if (revoking.value === undefined) return;
  revokePending.value = true;
  const exit = await revoke(revoking.value.token.id);
  revokePending.value = false;
  if (Exit.isSuccess(exit)) revoking.value = undefined;
  else revokeError.value = "Couldn't revoke the token. Try again.";
};
</script>

<template>
  <section aria-label="API tokens" class="flex flex-col gap-1" data-test="tokens">
    <SectionHeader title="API tokens" v-bind="count" />

    <ul
      v-if="loading || AsyncResult.isInitial(rows)"
      aria-busy="true"
      :data-state="loading ? 'loading' : undefined"
      :class="loading ? undefined : 'invisible'"
    >
      <ListRowSkeleton v-for="n in 2" :key="n" as="li" trailing />
    </ul>
    <ErrorState
      v-else-if="AsyncResult.isFailure(rows)"
      title="Couldn't load tokens"
      @retry="retry"
    />
    <ul v-else-if="rows.value.tokens.length === 0">
      <ListRow as="li" data-test="no-tokens">
        <template #title><ListRowTitle muted>No tokens yet</ListRowTitle></template>
      </ListRow>
    </ul>
    <ul v-else>
      <ListRow v-for="row in rows.value.tokens" :key="row.token.id" as="li" data-test="token">
        <template #title>
          <ListRowTitle :muted="row.token.revokedAt !== null">{{
            row.label ?? "Unknown device"
          }}</ListRowTitle>
        </template>
        <template #meta>
          <span>created {{ SettingsRows.formatDate(row.token.createdAt) }}</span>
          <span v-if="row.token.revokedAt !== null" data-test="revoked">
            revoked {{ SettingsRows.formatDate(row.token.revokedAt) }}
          </span>
        </template>
        <template v-if="row.token.revokedAt === null" #trailing>
          <Button as-child variant="ghost" size="sm">
            <button type="button" data-test="revoke-token" @click="askRevoke(row)">Revoke</button>
          </Button>
        </template>
      </ListRow>
    </ul>

    <RevokeTokenDialog
      :device-name="revoking ? (revoking.label ?? 'This device') : undefined"
      :pending="revokePending"
      :error="revokeError"
      @confirm="confirmRevoke"
      @cancel="revoking = undefined"
    />
  </section>
</template>
