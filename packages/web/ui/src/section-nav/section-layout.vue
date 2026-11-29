<script setup lang="ts">
defineSlots<{
  /** The `<SectionNav>`. */
  nav?: () => unknown;
  /** The open section. */
  default?: () => unknown;
}>();

defineProps<{
  /**
   * Which column a phone shows: `nav` (the list, at the page's own address) or `section` (a
   * section, which has the page to itself). From `sm` up both stand side by side.
   */
  phone: "nav" | "section";
}>();

// The section list in a 192px column and the open section beside it, 48px apart. Each column
// sits on its own edges (the layout audit measures them so).
</script>

<template>
  <div data-slot="section-layout" class="grid gap-6 sm:grid-cols-[12rem_minmax(0,1fr)] sm:gap-12">
    <div :class="['min-w-0', phone === 'nav' ? undefined : 'max-sm:hidden']">
      <slot name="nav" />
    </div>
    <div
      data-slot="section-layout-section"
      :class="['flex min-w-0 flex-col gap-6', phone === 'section' ? undefined : 'max-sm:hidden']"
    >
      <slot />
    </div>
  </div>
</template>
