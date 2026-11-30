<script setup lang="ts">
import Button from "@stash/web-ui/button";
import Dialog from "@stash/web-ui/dialog";
import DialogClose from "@stash/web-ui/dialog-close";
import DialogContent from "@stash/web-ui/dialog-content";
import DialogDescription from "@stash/web-ui/dialog-description";
import DialogFooter from "@stash/web-ui/dialog-footer";
import DialogHeader from "@stash/web-ui/dialog-header";
import DialogTitle from "@stash/web-ui/dialog-title";
import * as OpenTabsView from "./open-tabs-view.ts";

defineProps<{ open: boolean; count: number }>();
const emit = defineEmits<{ confirm: []; cancel: [] }>();
</script>

<template>
  <Dialog :open="open" @update:open="(next) => next || emit('cancel')">
    <DialogContent v-bind="{ role: 'alertdialog' }">
      <DialogHeader>
        <DialogTitle>Mark {{ count }} {{ count === 1 ? "tab" : "tabs" }} done?</DialogTitle>
        <DialogDescription>
          Open longer than {{ OpenTabsView.staleAfterDays }} days. Saved as done links, and closed
          on the devices that let Stash control their browser.
        </DialogDescription>
      </DialogHeader>
      <DialogFooter>
        <DialogClose as-child>
          <Button data-action="cancel-done-all">Cancel</Button>
        </DialogClose>
        <Button as-child variant="primary">
          <button type="button" data-action="confirm-done-all" @click="emit('confirm')">
            Mark {{ count }} done
          </button>
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
