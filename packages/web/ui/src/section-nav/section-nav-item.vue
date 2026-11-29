<script setup lang="ts">
import { ChevronRight } from "@lucide/vue";

withDefaults(
  defineProps<{
    href: string;
    /** The section that is open: marked from `sm` up (a phone shows the list or the section). */
    active?: boolean;
    /**
     * Holds the item's place, unseen and out of reach, while it isn't known yet whether it
     * belongs (an owner-only section before the role has loaded): the items under it stay put.
     */
    placeholder?: boolean;
  }>(),
  { active: false, placeholder: false },
);

const emit = defineEmits<{ click: [event: MouseEvent] }>();

defineSlots<{ default?: () => unknown }>();

// One `<a>`, which takes a RouterLink's `href` and `navigate` (`custom`). On a phone, like a
// ListRow, its box reaches 12px past the content edges, so its text starts on them, with a
// divider between rows; from `sm` up the column's items sit inside it, the open one on a surface.
</script>

<template>
  <li
    data-slot="section-nav-item"
    :aria-hidden="placeholder ? 'true' : undefined"
    :class="[
      'relative before:absolute before:inset-x-0 before:-bottom-px before:h-px',
      'before:bg-hairline-row last:before:hidden sm:before:hidden',
      placeholder && 'invisible',
    ]"
  >
    <a
      :href="href"
      :tabindex="placeholder ? -1 : undefined"
      :aria-current="active ? 'page' : undefined"
      :data-state="active ? 'active' : undefined"
      :class="[
        '-mx-3 flex h-control-lg items-center justify-between gap-3 rounded-control px-3',
        'text-body text-foreground transition-colors hover:bg-surface',
        'sm:mx-0 sm:h-control-md sm:text-label',
        active
          ? 'sm:bg-surface sm:text-foreground'
          : 'sm:text-muted-foreground sm:hover:text-foreground',
      ]"
      @click="emit('click', $event)"
    >
      <span class="truncate"><slot /></span>
      <ChevronRight aria-hidden="true" class="size-4 shrink-0 text-muted-foreground sm:hidden" />
    </a>
  </li>
</template>
