<script setup lang="ts">
import type { HTMLAttributes } from "vue";
import { cn } from "../cn";

const props = defineProps<{
  /** The name of the list, for screen readers (`Settings sections`). */
  label: string;
  class?: HTMLAttributes["class"];
}>();

defineSlots<{ default?: () => unknown }>();
</script>

<template>
  <!-- The sections of a page that has several, each its own address. From `sm` up a quiet column
       beside the section; on phones a list of rows to drill into. Holds `<SectionNavItem>`s. -->
  <nav data-slot="section-nav" :aria-label="label" :class="cn('min-w-0', props.class)">
    <ul class="flex flex-col sm:gap-1">
      <slot />
    </ul>
  </nav>
</template>
