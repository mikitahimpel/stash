<script setup lang="ts">
import { Primitive, type PrimitiveProps } from "reka-ui";

// A link's space (a Zen workspace, a tab group), as quiet as a tag: the same 24px chip with the
// name, and a 6px dot in the space's color when it has one (`--space-<color>`). `as` makes it a
// link (a `RouterLink` with its `to`) to the list narrowed to the space; it sits above the row's
// own target.
const props = withDefaults(
  defineProps<
    Pick<PrimitiveProps, "as"> & {
      name: string;
      /** A tab group color (`grey`, `blue`, …); no dot without one. */
      color?: string | undefined;
    }
  >(),
  { as: "span", color: undefined },
);
</script>

<template>
  <Primitive
    data-slot="space-chip"
    :as="props.as"
    v-bind="{ title: `Space: ${props.name}` }"
    class="relative inline-flex h-6 max-w-40 min-w-0 shrink-0 items-center gap-1.5 rounded-control bg-secondary px-2 text-meta whitespace-nowrap text-muted-foreground transition-colors [a&]:hover:text-foreground"
  >
    <span
      v-if="props.color !== undefined"
      aria-hidden="true"
      data-slot="space-dot"
      class="size-1.5 shrink-0 rounded-full"
      :style="{ background: `var(--space-${props.color})` }"
    />
    <span class="truncate"
      ><slot>{{ props.name }}</slot></span
    >
  </Primitive>
</template>
