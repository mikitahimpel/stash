<script setup lang="ts">
import { useAtomSet, useAtomValue } from "@effect/atom-vue";
import type * as Theme from "@stash/web-platform/theme";
import * as ThemeAtoms from "@stash/web-settings/theme-atoms";
import UiGalleryPage from "@stash/web-ui/ui-gallery-page";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { computed } from "vue";

// The `/_ui` page: the kit's gallery, with its theme switch on the app's theme.
const theme = useAtomValue(() => ThemeAtoms.state);
const setPreference = useAtomSet(() => ThemeAtoms.setPreference);
const preference = computed({
  get: (): Theme.Preference =>
    AsyncResult.isSuccess(theme.value) ? theme.value.value.preference : "system",
  set: (value) => setPreference(value),
});
const scheme = computed(() =>
  AsyncResult.isSuccess(theme.value) ? theme.value.value.scheme : "…",
);
</script>

<template>
  <UiGalleryPage v-model:preference="preference" :scheme="scheme" />
</template>
