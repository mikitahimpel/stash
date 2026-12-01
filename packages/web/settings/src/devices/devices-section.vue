<script setup lang="ts">
import { injectRegistry, useAtom, useAtomSet, useAtomValue } from "@effect/atom-vue";
import type * as Device from "@stash/contracts-domain/device";
import ConnectSection from "@stash/web-connect/connect-section";
import type * as ConnectStatus from "@stash/web-connect/connect-status";
import Button from "@stash/web-ui/button";
import ErrorState from "@stash/web-ui/error-state";
import ListRow from "@stash/web-ui/list-row";
import ListRowSkeleton from "@stash/web-ui/list-row-skeleton";
import ListRowTitle from "@stash/web-ui/list-row-title";
import SegmentedControl from "@stash/web-ui/segmented-control";
import Skeleton from "@stash/web-ui/skeleton";
import SectionHeader from "@stash/web-ui/section-header";
import { useDelayedLoading } from "@stash/web-ui/use-delayed-loading";
import * as DateTime from "effect/DateTime";
import * as Exit from "effect/Exit";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { computed, ref } from "vue";
import { RouterLink } from "vue-router";
import ConfirmDialog from "../members/confirm-dialog.vue";
import NewTokenDialog from "../new-token-dialog.vue";
import * as SettingsAtoms from "../settings-atoms.ts";
import * as SettingsRows from "../settings-rows.ts";

// Settings → Devices & connections: the sources with their guides (from `@stash/web-connect`),
// then the devices they registered, each with its mode (View only or Control browser, #196) and
// New token. A device that stopped reporting (#224) says since when, with Reconnect (the
// extension's guide) and Remove instead.
defineProps<{
  /** The guide open in place (`/settings/devices?guide=iphone`), if any. */
  guide?: ConnectStatus.Source | undefined;
}>();

const registry = injectRegistry();
const rows = useAtomValue(() => SettingsAtoms.rows);
// The skeleton only shows on a first load that takes a while (the rows stay cached between
// visits), and then for long enough not to flash. Its rows are the list's own rows.
const loading = useDelayedLoading(() => AsyncResult.isInitial(rows.value));
const retry = () => SettingsAtoms.refresh(registry);
const now = DateTime.nowUnsafe();
const count = computed(() =>
  AsyncResult.isSuccess(rows.value) ? { count: rows.value.value.devices.length } : {},
);
const deviceNames = computed(
  () =>
    new Map(
      AsyncResult.isSuccess(rows.value)
        ? rows.value.value.devices.map((row) => [row.device.id, row.device.name])
        : [],
    ),
);

// Issuing: the plaintext lives only in the `issueToken` result, which is reset on dismiss.
const [issued, issue] = useAtom(() => SettingsAtoms.issueToken);
const issuing = computed(() => issued.value.waiting);
const issueError = computed(() =>
  AsyncResult.isFailure(issued.value) ? "Couldn't create the token. Try again." : undefined,
);
const created = computed(() =>
  AsyncResult.isSuccess(issued.value) && !issued.value.waiting ? issued.value.value : undefined,
);
const newToken = (deviceId: Device.DeviceId) => issue({ _tag: "ExistingDevice", deviceId });

// The mode a device is being switched to shows at once; the api's answer then confirms it (the
// list is asked again), or the old mode comes back with a line that says it failed.
const changeMode = useAtomSet(() => SettingsAtoms.setMode, { mode: "promiseExit" });
const switching = ref<ReadonlyMap<Device.DeviceId, Device.DeviceMode>>(new Map());
const modeError = ref<Device.DeviceId | undefined>(undefined);
const modeOf = (device: Device.Device): Device.DeviceMode =>
  switching.value.get(device.id) ?? device.mode;
const setMode = async (device: Device.Device, mode: Device.DeviceMode) => {
  if (mode === modeOf(device)) return;
  modeError.value = undefined;
  switching.value = new Map(switching.value).set(device.id, mode);
  const exit = await changeMode({ deviceId: device.id, mode });
  const rest = new Map(switching.value);
  rest.delete(device.id);
  switching.value = rest;
  if (Exit.isFailure(exit)) modeError.value = device.id;
};

// Removing a device asks first: its tokens and open tabs go with it.
const remove = useAtomSet(() => SettingsAtoms.removeDevice, { mode: "promiseExit" });
const removing = ref<Device.Device | undefined>(undefined);
const removePending = ref(false);
const removeError = ref<string | undefined>(undefined);
const askToRemove = (device: Device.Device) => {
  removeError.value = undefined;
  removing.value = device;
};
const cancelRemove = () => {
  if (!removePending.value) removing.value = undefined;
};
const confirmRemove = async () => {
  const device = removing.value;
  if (device === undefined) return;
  removePending.value = true;
  const exit = await remove(device.id);
  removePending.value = false;
  if (Exit.isFailure(exit)) {
    removeError.value = "Couldn't remove the device. Try again.";
    return;
  }
  removing.value = undefined;
};

const copy = useAtomSet(() => SettingsAtoms.copyToken, { mode: "promiseExit" });
const copyState = ref<"idle" | "copied" | "failed">("idle");
const copyCreated = async () => {
  if (created.value === undefined) return;
  copyState.value = Exit.isSuccess(await copy(created.value.token)) ? "copied" : "failed";
};
const dismissCreated = () => {
  issue(Atom.Reset);
  copyState.value = "idle";
};
</script>

<template>
  <ConnectSection :guide="guide">
    <SectionHeader title="Devices" as="h3" v-bind="count" />

    <p v-if="issueError" role="alert" class="text-body text-destructive">
      {{ issueError }}
    </p>

    <!-- Before the skeleton shows (a fast load never shows it) the rows already hold their
         place. -->
    <ul
      v-if="loading || AsyncResult.isInitial(rows)"
      aria-busy="true"
      :data-state="loading ? 'loading' : undefined"
      :class="loading ? undefined : 'invisible'"
    >
      <ListRowSkeleton v-for="n in 2" :key="n" as="li" trailing>
        <!-- The mode's control and its hint, which wraps to two lines on a phone. -->
        <div class="flex flex-col items-start gap-2">
          <Skeleton shape="chip" class="w-56" />
          <div>
            <Skeleton class="w-64" />
            <Skeleton class="w-40 sm:hidden" />
          </div>
        </div>
      </ListRowSkeleton>
    </ul>
    <ErrorState
      v-else-if="AsyncResult.isFailure(rows)"
      title="Couldn't load devices"
      @retry="retry"
    />
    <ul v-else-if="rows.value.devices.length === 0">
      <ListRow as="li" data-test="no-devices">
        <template #title><ListRowTitle muted>No devices yet</ListRowTitle></template>
      </ListRow>
    </ul>
    <ul v-else>
      <ListRow v-for="row in rows.value.devices" :key="row.device.id" as="li" data-test="device">
        <template #title>
          <ListRowTitle v-bind="{ 'data-test': 'device-name' }">{{ row.device.name }}</ListRowTitle>
        </template>
        <template #meta>
          <span>{{ SettingsRows.kindLabels[row.device.kind] }}</span>
          <span
            v-if="row.silentSince !== null"
            class="text-signal"
            :title="SettingsRows.formatDate(row.silentSince)"
            data-test="device-silent"
            >{{ SettingsRows.notReporting(row.silentSince) }}</span
          >
          <span v-else :title="row.lastSeen ? SettingsRows.formatDate(row.lastSeen) : undefined">
            {{ SettingsRows.formatLastSeen(row.lastSeen, now) }}
          </span>
        </template>
        <div v-if="SettingsRows.hasMode(row.device.kind)" class="flex flex-col items-start gap-2">
          <SegmentedControl
            size="sm"
            :label="`What Stash may do in ${row.device.name}`"
            :options="SettingsRows.modeOptions"
            :model-value="modeOf(row.device)"
            data-test="device-mode"
            @update:model-value="(mode) => setMode(row.device, mode)"
          />
          <span
            v-if="modeError === row.device.id"
            role="alert"
            class="text-meta text-destructive"
            data-test="device-mode-error"
            >Couldn't change it. Try again.</span
          >
          <span v-else class="text-meta text-muted-foreground" data-test="device-mode-hint">{{
            SettingsRows.modeHints[modeOf(row.device)]
          }}</span>
        </div>
        <template v-if="row.silentSince !== null" #trailing>
          <Button as-child variant="ghost" size="sm">
            <RouterLink
              :to="{ name: 'settings-devices', query: { guide: 'extension' } }"
              data-test="reconnect"
              >Reconnect</RouterLink
            >
          </Button>
          <Button as-child variant="ghost" size="sm">
            <button type="button" data-test="remove-device" @click="askToRemove(row.device)">
              Remove
            </button>
          </Button>
        </template>
        <template v-else #trailing>
          <Button as-child variant="ghost" size="sm">
            <button
              type="button"
              data-test="new-token"
              :disabled="issuing"
              @click="newToken(row.device.id)"
            >
              New token
            </button>
          </Button>
        </template>
      </ListRow>
    </ul>

    <ConfirmDialog
      :open="removing !== undefined"
      :title="`Remove ${removing?.name ?? 'the device'}?`"
      description="Its tokens and open tabs are removed from Stash. The links it saved stay. To use it again, connect it anew."
      action="Remove"
      pending-action="Removing…"
      :pending="removePending"
      :error="removeError"
      @confirm="confirmRemove"
      @cancel="cancelRemove"
    />
    <NewTokenDialog
      :token="created"
      :device-name="
        created && created.deviceId !== null ? deviceNames.get(created.deviceId) : undefined
      "
      :copy="copyState"
      @copy="copyCreated"
      @dismiss="dismissCreated"
    />
  </ConnectSection>
</template>
