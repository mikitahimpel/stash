<script setup lang="ts">
import { injectRegistry, useAtomSet, useAtomValue } from "@effect/atom-vue";
import { Check, Clock, Plus, X } from "@lucide/vue";
import type * as Link from "@stash/contracts-domain/link";
import Button from "@stash/web-ui/button";
import FieldPopup from "@stash/web-ui/field-popup";
import FieldPopupItem from "@stash/web-ui/field-popup-item";
import Kbd from "@stash/web-ui/kbd";
import SearchField from "@stash/web-ui/search-field";
import * as Effect from "effect/Effect";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { computed, onBeforeUnmount, ref, useId, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import * as LinkQuery from "./link-query.ts";
import * as SearchAtoms from "./search-atoms.ts";
import * as SearchRoute from "./search-route.ts";

// The one field of the app, for the app header: it searches, or saves a link. What is typed goes
// to the URL of the Inbox (`/links?q=…`) once typing pauses, and the Inbox shows the results in
// place; from any other page the first query opens the Inbox. Clearing the field gives the Inbox
// its feed back. While the field is focused and empty, the searches made on this device hang
// under it.
//
// One URL alone (`LinkQuery.url`) is a link: once typing pauses it is looked up. A saved one is
// what the Inbox shows, and ↵ opens its page; one not saved yet hangs under the field as "Save
// <site/path>", and ↵ saves it with `save`, then the field clears. ↵ before the lookup answers
// waits for it.

const props = defineProps<{
  /**
   * Saves a link that is not saved yet, as the Inbox shows a save (a pending row that turns into
   * the link). Answers whether it was saved.
   */
  save: (url: Link.Url) => Promise<boolean>;
}>();

const registry = injectRegistry();
const route = useRoute();
const router = useRouter();

/** The name of the route that shows the results. */
const resultsRoute = "links";
const onResults = computed(() => route.name === resultsRoute);
const urlQ = computed(() => (onResults.value ? SearchRoute.fromQuery(route.query).q : ""));

const text = ref(urlQ.value);
let timer: ReturnType<typeof setTimeout> | undefined;
// Navigations of our own that are still running. The URL follows the field then, not the reverse.
let writing = 0;
const stopTimer = () => {
  if (timer !== undefined) clearTimeout(timer);
  timer = undefined;
};
onBeforeUnmount(stopTimer);

// Back, forward, a link with a query or leaving the Inbox: the field shows what the URL says.
// `sync`, so it sees our own navigations while they still count as running.
watch(
  urlQ,
  (q) => {
    if (writing === 0 && timer === undefined && q !== text.value) text.value = q;
  },
  { flush: "sync" },
);

/** Puts the query in the URL now. A blank one clears the search. */
const write = (q: string) => {
  stopTimer();
  const blank = q.trim() === "";
  // Nothing to clear on a page without results, and nothing to change when the URL has it.
  if (blank ? urlQ.value === "" : onResults.value && urlQ.value === q) return;
  const location = {
    name: resultsRoute,
    query: SearchRoute.withQ(onResults.value ? route.query : {}, blank ? "" : q),
  };
  // A search is one history entry: starting it adds the entry, refining or clearing replaces it.
  writing++;
  void (urlQ.value === "" ? router.push(location) : router.replace(location)).finally(
    () => writing--,
  );
};

const flush = () => {
  if (timer !== undefined) write(text.value);
};

/** A save that failed, said under the field until the text changes. */
const problem = ref<string>();

const onInput = (value: string) => {
  text.value = value;
  problem.value = undefined;
  stopTimer();
  timer = setTimeout(() => write(text.value), SearchAtoms.debounceMillis);
};

const recent = useAtomValue(() => SearchAtoms.recent);
const remember = useAtomSet(() => SearchAtoms.remember);
const forget = useAtomSet(() => SearchAtoms.forget);

/** How many recent searches hang under the field. */
const maxSuggestions = 6;
const suggestions = computed(() =>
  (AsyncResult.isSuccess(recent.value) ? recent.value.value : []).slice(0, maxSuggestions),
);

/** The link the field holds: what is typed, when it is one URL alone. */
const typedLink = computed(() => LinkQuery.url(text.value));
// The lookup follows the URL of the Inbox, as the Inbox's own does, so both read one request, and
// only once typing pauses.
const lookedUp = computed(() => LinkQuery.url(urlQ.value));
const lookup = useAtomValue(() => SearchAtoms.lookup(lookedUp.value));

/**
 * What the field offers for its link, once the lookup has answered for what is typed: open the
 * saved link, or save it. Nothing while the lookup runs, so nothing jumps; nothing when it failed,
 * since ↵ then saves anyway (a save of a saved link answers that link).
 */
const linkSuggestion = computed(() => {
  const url = typedLink.value;
  const answer = lookup.value;
  if (url === undefined || url !== lookedUp.value || answer === null) return undefined;
  if (!AsyncResult.isSuccess(answer)) return undefined;
  const link = answer.value;
  return link === null
    ? { kind: "save" as const, url, label: LinkQuery.label(url) }
    : { kind: "saved" as const, link, label: link.title ?? LinkQuery.label(url) };
});

const focused = ref(false);
const showsRecent = computed(() => text.value === "" && suggestions.value.length > 0);
const open = computed(
  () =>
    problem.value !== undefined ||
    (focused.value && (showsRecent.value || linkSuggestion.value !== undefined)),
);
/** The suggestion the arrow keys are on, or -1 for the field itself. */
const active = ref(-1);
watch(open, () => (active.value = -1));

const listId = useId();
const optionId = (index: number) => `${listId}-option-${index}`;
const activeOption = computed(() => {
  if (!open.value) return undefined;
  if (linkSuggestion.value !== undefined) return optionId(0);
  return active.value === -1 ? undefined : optionId(active.value);
});

const pick = (query: string) => {
  text.value = query;
  remember(query);
  write(query);
};

const blur = (event?: Event) => (event?.target as HTMLElement | null)?.blur?.();

/** The answer of the lookup for `url`, waiting for it. A failed lookup counts as not saved. */
const answerFor = (url: Link.Url): Promise<Link.Link | null> =>
  Effect.runPromise(
    AtomRegistry.getResult(registry, SearchAtoms.saved(url), { suspendOnWaiting: true }).pipe(
      Effect.orElseSucceed(() => null),
    ),
  );

// ↵ on a link waits for the lookup and then for the save: one at a time, so a second ↵ meanwhile
// does nothing. The api keeps one link per page anyway, so even a second save would not make two.
let acting = false;

/** ↵ on a link: opens it when it is saved, saves it otherwise. */
const actOnLink = async (url: Link.Url, event?: Event) => {
  if (acting) return;
  acting = true;
  try {
    flush();
    problem.value = undefined;
    const link = await answerFor(url);
    if (link !== null) {
      blur(event);
      await router.push({ name: "link-details", params: { id: link.id } });
      return;
    }
    // The field clears at once: the Inbox shows the pending row, and then the link, selected.
    text.value = "";
    write("");
    blur(event);
    const ok = await props.save(url);
    if (ok) return;
    if (text.value === "") text.value = url;
    problem.value = "Couldn't save that link. Try again.";
  } finally {
    acting = false;
  }
};

const onKeydown = (event: KeyboardEvent) => {
  if (event.isComposing || event.altKey || event.metaKey || event.ctrlKey) return;
  if (event.key === "Escape") {
    // Clears and leaves the field. The key stays here, so nothing behind the field hears it.
    event.preventDefault();
    text.value = "";
    problem.value = undefined;
    write("");
    blur(event);
  } else if (event.key === "Enter") {
    event.preventDefault();
    const link = typedLink.value;
    if (link !== undefined) return void actOnLink(link, event);
    const suggestion =
      open.value && showsRecent.value ? suggestions.value[active.value] : undefined;
    if (suggestion !== undefined) return pick(suggestion.query);
    flush();
    if (text.value.trim() !== "") remember(text.value);
    // The results take the keys from here: ↑/↓ select a row, ↵ opens it.
    blur(event);
  } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    if (open.value && showsRecent.value) {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      active.value = Math.max(-1, Math.min(suggestions.value.length - 1, active.value + step));
    } else if (event.key === "ArrowDown" && text.value.trim() !== "") {
      event.preventDefault();
      flush();
      blur(event);
    }
  }
};

const onFocus = () => (focused.value = true);
const onBlur = () => {
  focused.value = false;
  flush();
};
</script>

<template>
  <form role="search" data-slot="search-box" @submit.prevent>
    <FieldPopup
      :id="listId"
      :open="open"
      :label="linkSuggestion === undefined ? 'Recent searches' : 'Link'"
    >
      <!-- Kit components declare only their props, so strictTemplates rejects plain attributes
           on them. Attributes that fall through to the input go in a `v-bind` object. -->
      <SearchField
        :model-value="text"
        shortcut="⌘K"
        size="sm"
        v-bind="{
          role: 'combobox',
          'aria-label': 'Search or save a link',
          'aria-keyshortcuts': 'Meta+K Control+K /',
          'aria-autocomplete': 'list',
          'aria-expanded': open,
          'aria-controls': listId,
          'aria-activedescendant': activeOption,
          placeholder: 'Search or paste a link',
          autocomplete: 'off',
          enterkeyhint: linkSuggestion?.kind === 'save' ? 'done' : 'search',
          onKeydown,
          onFocus,
          onBlur,
        }"
        @update:model-value="onInput"
      />
      <template #panel>
        <FieldPopupItem
          v-if="linkSuggestion?.kind === 'save'"
          :id="optionId(0)"
          active
          :label="`Save link ${linkSuggestion.label}`"
          v-bind="{ 'data-link': 'save' }"
          @pick="actOnLink(linkSuggestion.url)"
        >
          <template #icon><Plus aria-hidden="true" /></template>
          Save {{ linkSuggestion.label }}
          <template #note><Kbd>↵</Kbd></template>
        </FieldPopupItem>
        <FieldPopupItem
          v-else-if="linkSuggestion?.kind === 'saved'"
          :id="optionId(0)"
          active
          :label="`Already saved: ${linkSuggestion.label}`"
          v-bind="{ 'data-link': 'saved' }"
          @pick="actOnLink(linkSuggestion.link.url)"
        >
          <template #icon><Check aria-hidden="true" /></template>
          {{ linkSuggestion.label }}
          <template #note>Already saved</template>
        </FieldPopupItem>
        <template v-else-if="showsRecent && focused">
          <FieldPopupItem
            v-for="(item, index) in suggestions"
            :id="optionId(index)"
            :key="item.query"
            :active="index === active"
            v-bind="{ 'data-recent': item.query }"
            @pick="pick(item.query)"
          >
            <template #icon><Clock aria-hidden="true" /></template>
            {{ item.query }}
            <template #trailing>
              <Button as-child variant="ghost" size="sm">
                <button
                  type="button"
                  tabindex="-1"
                  data-action="forget"
                  :aria-label="`Remove ${item.query} from recent searches`"
                  title="Remove"
                  @click="forget(item.query)"
                >
                  <X aria-hidden="true" />
                </button>
              </Button>
            </template>
          </FieldPopupItem>
        </template>
      </template>
      <template v-if="problem !== undefined" #alert>{{ problem }}</template>
    </FieldPopup>
  </form>
</template>
