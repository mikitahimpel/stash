<script setup lang="ts">
import { useAtomValue } from "@effect/atom-vue";
import { ArrowLeft } from "@lucide/vue";
import Button from "@stash/web-ui/button";
import PageHeader from "@stash/web-ui/page-header";
import SectionLayout from "@stash/web-ui/section-layout";
import SectionNav from "@stash/web-ui/section-nav";
import SectionNavItem from "@stash/web-ui/section-nav-item";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { computed } from "vue";
import { RouterLink, RouterView, useRoute } from "vue-router";
import * as MembersAtoms from "./members/members-atoms.ts";
import * as SettingsSections from "./settings-sections.ts";

// Settings: the list of sections and the open one. From `sm` up the list is a column beside the
// section; on a phone `/settings` is the list alone, and a section has the page to itself with
// a way back to the list.
const route = useRoute();
const account = useAtomValue(() => MembersAtoms.profile);
const role = computed(() =>
  AsyncResult.isSuccess(account.value) ? account.value.value.role : undefined,
);

/** `/settings` itself: the list on a phone, the first section beside it from `sm` up. */
const atList = computed(() => route.name === "settings");
const current = computed(() => (atList.value ? SettingsSections.account.name : route.name));
// On a phone a section has the page to itself, so its name is the page's title there.
const sectionTitle = computed(() =>
  atList.value
    ? undefined
    : SettingsSections.all.find((section) => section.name === route.name)?.title,
);

// An owner-only section keeps its place in the list until the role is known, so the items under
// it don't move when it arrives; a member never sees it.
const shown = (section: SettingsSections.Section) => !section.ownerOnly || role.value !== "member";
const pending = (section: SettingsSections.Section) =>
  section.ownerOnly && role.value === undefined;
</script>

<template>
  <div class="flex flex-col gap-6">
    <Button v-if="!atList" variant="secondary" size="sm" class="self-start sm:hidden" as-child>
      <RouterLink :to="{ name: 'settings' }" data-action="back">
        <ArrowLeft aria-hidden="true" /> All settings
      </RouterLink>
    </Button>

    <PageHeader title="Settings" :phone-title="sectionTitle" />

    <SectionLayout :phone="atList ? 'nav' : 'section'">
      <template #nav>
        <SectionNav label="Settings sections">
          <template v-for="section in SettingsSections.all" :key="section.name">
            <RouterLink
              v-if="shown(section)"
              v-slot="{ href, navigate }"
              :to="{ name: section.name }"
              custom
            >
              <SectionNavItem
                :href="href"
                :active="current === section.name"
                :placeholder="pending(section)"
                v-bind="{ 'data-section': section.path }"
                @click="navigate"
              >
                {{ section.title }}
              </SectionNavItem>
            </RouterLink>
          </template>
        </SectionNav>
      </template>
      <RouterView />
    </SectionLayout>
  </div>
</template>
