<script setup lang="ts">
import * as AtomVue from "@effect/atom-vue";
import * as Link from "@stash/contracts-domain/link";
import type * as Space from "@stash/contracts-domain/space";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { computed } from "vue";
import FilterMenu from "@stash/web-ui/filter-menu";
import SegmentedControl from "@stash/web-ui/segmented-control";
import type { SegmentedControlOption } from "@stash/web-ui/segmented-control-option";
import ToggleChip from "@stash/web-ui/toggle-chip";
import * as LinkDisplay from "../link-display.ts";
import * as LinksAtoms from "../links-atoms.ts";

const props = defineProps<{ filters: LinksAtoms.Filters }>();
const emit = defineEmits<{ change: [filters: LinksAtoms.Filters] }>();

const update = (patch: Partial<LinksAtoms.Filters>) =>
  emit("change", { ...props.filters, ...patch });

const feeds: ReadonlyArray<SegmentedControlOption<LinksAtoms.Feed>> = [
  { value: "inbox", label: "Inbox" },
  { value: "new", label: "New" },
  { value: "seen", label: "Seen" },
  { value: "done", label: "Done" },
];

const types = Link.LinkType.literals.map((value) => ({
  value,
  label: LinkDisplay.typeLabels[value],
}));

// The user's spaces (Zen workspaces, tab groups) as the Space menu's choices. The menu appears
// once there is one, at the end of the line, so nothing before it moves. A space in the address
// that the answer lacks (its last link was just deleted, or another case) is still a choice.
const spacesResult = AtomVue.useAtomValue(() => LinksAtoms.spaces);
const spaces = computed(() => {
  const known = AsyncResult.isSuccess(spacesResult.value)
    ? spacesResult.value.value.spaces.map((space) => space.name)
    : [];
  const chosen = props.filters.space;
  const listed = known.find((name) => name.toLowerCase() === chosen?.toLowerCase());
  const names = chosen === undefined || listed !== undefined ? known : [...known, chosen];
  return { names, chosen: listed ?? chosen ?? "" };
});
const spaceOptions = computed(() =>
  spaces.value.names.map((name) => ({ value: name, label: name })),
);
</script>

<template>
  <div class="flex flex-wrap items-center gap-2">
    <SegmentedControl
      label="Feed"
      size="sm"
      :options="feeds"
      :model-value="filters.feed"
      @update:model-value="(feed) => update({ feed })"
    />
    <!-- On phones the filters take their own line: beside the four feeds they fit or wrap by a
         few pixels of text width, so they would jump when the font loads. -->
    <div class="flex flex-wrap items-center gap-2 max-sm:w-full" role="group" aria-label="Filters">
      <FilterMenu
        label="Type"
        :options="types"
        :model-value="filters.type ?? ''"
        @update:model-value="(type) => update({ type: type === '' ? undefined : type })"
      />
      <FilterMenu
        v-if="spaceOptions.length > 0"
        label="Space"
        data-filter-menu="space"
        :options="spaceOptions"
        :model-value="spaces.chosen"
        @update:model-value="
          (space) => update({ space: space === '' ? undefined : (space as Space.SpaceName) })
        "
      />
      <ToggleChip
        v-if="filters.tag !== undefined"
        pressed
        data-clear="tag"
        @update:pressed="update({ tag: undefined })"
      >
        #{{ filters.tag }}
        <span class="sr-only">(clear tag filter)</span>
      </ToggleChip>
    </div>
  </div>
</template>
