<script setup lang="ts">
// A panel that hangs under a field, as wide as the field: suggestions for what to type (recent
// searches) or what to do with it (save a pasted link). The field goes in the default slot, the
// rows (<FieldPopupItem>) in `panel`, and a problem to report in `alert`. The rows are the options
// of a listbox with the id `id`: the field is its combobox (`role="combobox"`,
// `aria-controls="<id>"`, `aria-activedescendant` on the active row). The panel never takes the
// focus: a press on it leaves the field focused, so the field's own `focus` / `blur` can open and
// close it.
defineProps<{
  open: boolean;
  /** The accessible name of the list in the panel. */
  label: string;
  /** The id of the list, for the field's `aria-controls`. */
  id: string;
}>();

defineSlots<{ default?: () => unknown; panel?: () => unknown; alert?: () => unknown }>();
</script>

<template>
  <div data-slot="field-popup" class="relative">
    <slot />
    <div
      v-if="open"
      data-slot="field-popup-panel"
      class="absolute inset-x-0 top-full z-50 mt-1 flex flex-col rounded-surface border border-hairline bg-popover p-1 text-popover-foreground shadow-(--popover-shadow)"
      @mousedown.prevent
    >
      <ul :id="id" role="listbox" :aria-label="label" class="flex flex-col">
        <slot name="panel" />
      </ul>
      <p
        v-if="$slots.alert"
        role="alert"
        data-slot="field-popup-alert"
        class="px-2 py-1.5 text-meta text-destructive"
      >
        <slot name="alert" />
      </p>
    </div>
  </div>
</template>
