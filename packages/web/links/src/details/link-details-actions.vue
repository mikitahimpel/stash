<script setup lang="ts">
import * as AtomVue from "@effect/atom-vue";
import type * as Link from "@stash/contracts-domain/link";
import ActionBar from "@stash/web-ui/action-bar";
import Button from "@stash/web-ui/button";
import Kbd from "@stash/web-ui/kbd";
import * as Exit from "effect/Exit";
import { computed, onMounted, ref } from "vue";
import * as LinkStatusActions from "../link-status-actions.ts";
import * as LinksAtoms from "../links-atoms.ts";
import * as InboxShortcuts from "../list/inbox-shortcuts.ts";

// The one status action of a link on its own page: Done (Not done on a done link) as a secondary
// button, with the Inbox's keys (E, and D as an alias). Seen needs no button: opening the page
// marks the link seen. On phones it is the bar at the bottom of the screen.
const props = defineProps<{ link: Link.Link }>();

const toggleDone = AtomVue.useAtomSet(() => LinksAtoms.toggleDone, { mode: "promiseExit" });

const busy = ref(false);
const failed = ref(false);

const done = computed(() => LinkStatusActions.done(props.link));

const toggle = async () => {
  if (busy.value) return;
  busy.value = true;
  failed.value = false;
  const exit = await toggleDone(props.link);
  busy.value = false;
  failed.value = Exit.isFailure(exit);
};

const listen = AtomVue.useAtomSet(() => InboxShortcuts.listen);
// Runs until the component unmounts, which disposes the atom and stops listening.
onMounted(() =>
  listen({
    run: (command) => {
      if (command === "done") void toggle();
    },
  }),
);
</script>

<template>
  <!-- On phones the bar is fixed, so the wrapper steps aside and leaves no gap of its own. -->
  <div class="flex flex-col gap-2 max-sm:contents">
    <ActionBar label="Link actions">
      <Button as-child variant="secondary" size="sm">
        <button
          type="button"
          :disabled="busy"
          data-action="done"
          :aria-keyshortcuts="LinkStatusActions.keyshortcuts"
          @click="toggle"
        >
          <component :is="done.icon" aria-hidden="true" class="max-sm:hidden" />
          {{ done.label }}
          <Kbd class="hidden sm:inline-flex">{{ LinkStatusActions.doneKeys[0] }}</Kbd>
        </button>
      </Button>
    </ActionBar>
    <p v-if="failed" role="alert" class="text-meta text-destructive">
      That didn't work. Try again.
    </p>
  </div>
</template>
