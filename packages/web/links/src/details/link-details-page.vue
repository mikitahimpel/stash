<script setup lang="ts">
import * as AtomVue from "@effect/atom-vue";
import { ArrowLeft, ExternalLink, MessageSquareOff } from "@lucide/vue";
import type * as Link from "@stash/contracts-domain/link";
import Badge from "@stash/web-ui/badge";
import Button from "@stash/web-ui/button";
import Disclosure from "@stash/web-ui/disclosure";
import EmptyState from "@stash/web-ui/empty-state";
import ErrorState from "@stash/web-ui/error-state";
import MediaHero from "@stash/web-ui/media-hero";
import MetaLine from "@stash/web-ui/meta-line";
import PostByline from "@stash/web-ui/post-byline";
import PostCard from "@stash/web-ui/post-card";
import PostMedia from "@stash/web-ui/post-media";
import PostText from "@stash/web-ui/post-text";
import Skeleton from "@stash/web-ui/skeleton";
import SpaceChip from "@stash/web-ui/space-chip";
import TagChip from "@stash/web-ui/tag-chip";
import Toaster from "@stash/web-ui/toaster";
import { useDelayedLoading } from "@stash/web-ui/use-delayed-loading";
import * as DateTime from "effect/DateTime";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { computed, ref, watch } from "vue";
import { RouterLink, useRoute, useRouter } from "vue-router";
import LinkDeleteButton from "../link-delete-button.vue";
import * as LinkDisplay from "../link-display.ts";
import * as LinksAtoms from "../links-atoms.ts";
import * as PostDisplay from "../post-display.ts";
import CopyButton from "./copy-button.vue";
import * as LinkBack from "./link-back.ts";
import LinkDetailsActions from "./link-details-actions.vue";
import * as YoutubeEmbed from "./youtube-embed.ts";

// One link on its own page: the preview (a YouTube link plays in place), the title, one meta line
// with the primary Open, the summary as reading text, the tags, Done, and the rest
// (dates, language, URLs) folded away under Details. Delete stands apart at the end.
//
// A link to a post on X shows the post itself in the preview's place (#170), as X shows it: the
// author, the words with their links, the photos (a press opens them large) or the video (it
// plays in place), the quoted post inside, and the counts on a quiet line. Its primary action is
// "Open on X", with "Copy text" beside it. The link's title repeats the post, so it is there for
// screen readers only, and the summary shows only when it is not the post's own words (a long
// post). A post that could not be read says so, and keeps its URL and every action.
const registry = AtomVue.injectRegistry();
const route = useRoute();
const router = useRouter();

// `/links/:id` only matches a non-empty id.
const details = () => LinksAtoms.details(String(route.params.id) as Link.LinkId);
const result = AtomVue.useAtomValue(details);

const view = computed(() =>
  AsyncResult.match(result.value, {
    onInitial: () => ({ state: "loading" as const }),
    onFailure: (failure) =>
      failure.cause.reasons.some(
        (reason) => reason._tag === "Fail" && reason.error._tag === "NotFound",
      )
        ? { state: "missing" as const }
        : { state: "error" as const },
    onSuccess: ({ value }) => ({ state: "link" as const, link: value, now: DateTime.nowUnsafe() }),
  }),
);

// The skeleton only shows on a first load that takes a while (the link stays cached), and then
// for long enough not to flash. It has the article's own blocks: the preview, the kind, the title,
// the meta line with Open, and the summary.
const loading = useDelayedLoading(() => view.value.state === "loading");
const retry = () => registry.refresh(details());

// Where the page was opened from, read once: going back there keeps its filters and scroll.
const back = LinkBack.from(router);

const devices = AtomVue.useAtomValue(() => LinksAtoms.devices);
const deviceName = (link: Link.Link) =>
  link.sourceDeviceId === null || !AsyncResult.isSuccess(devices.value)
    ? undefined
    : devices.value.value.find((device) => device.id === link.sourceDeviceId)?.name;

const saved = (link: Link.Link, now: DateTime.Utc) => {
  const age = LinkDisplay.age(link.createdAt, now);
  return age === "now" ? "saved just now" : `saved ${age} ago`;
};

/** Type and status as one quiet label: `Video · New`. A link to X is a `Post`. */
const kind = (link: Link.Link) =>
  [
    link.post !== undefined
      ? "Post"
      : link.type === null
        ? undefined
        : LinkDisplay.typeLabels[link.type],
    statusLabels[link.status],
  ]
    .filter((part) => part !== undefined)
    .join(" · ");
const statusLabels: Readonly<Record<Link.LinkStatus, string>> = {
  new: "New",
  seen: "Seen",
  done: "Done",
};

/** The summary, unless it only repeats the post shown above it. */
const summary = (link: Link.Link) =>
  link.summary !== null && link.summary.trim() === PostDisplay.available(link)?.text.trim()
    ? null
    : link.summary;

const formatDate = (date: DateTime.Utc) =>
  DateTime.format(DateTime.setZone(date, DateTime.zoneMakeLocal()), {
    dateStyle: "medium",
    timeStyle: "short",
    locale: "en",
  });

// Opening the page is opening the link: a new link becomes seen by itself, with no button for it
// (#193). Open counts too.
const markOpened = AtomVue.useAtomSet(() => LinksAtoms.markOpened);
// Once per link while the page is open: a refresh that still says `new` (the request is on its
// way, or failed) must not send it again and again.
const markedOpened = new Set<Link.LinkId>();
const open = (link: Link.Link) => {
  if (markedOpened.has(link.id)) return;
  markedOpened.add(link.id);
  markOpened(link);
};
watch(
  () => (view.value.state === "link" ? view.value.link : undefined),
  (link) => {
    if (link !== undefined && link.status === "new") open(link);
  },
  { immediate: true },
);

const toasts = AtomVue.useAtomValue(() => LinksAtoms.toasts);
const dismiss = (id: string) => LinksAtoms.dismissToast(registry, id);
const undoDone = AtomVue.useAtomSet(() => LinksAtoms.undoDone);
const undo = (toastId: string) => {
  const id = LinksAtoms.undoTarget(toastId);
  if (id !== undefined) undoDone(id);
};

const deleteFailed = ref(false);
// After a delete the page has nothing to show: back to the Inbox it was opened from, with its
// filters or search, else to the Inbox.
const leave = () => (back.history ? router.back() : void router.replace({ name: "links" }));
</script>

<template>
  <section class="flex flex-col gap-6">
    <Button variant="secondary" size="sm" class="self-start" as-child>
      <button v-if="back.history" type="button" data-action="back" @click="router.back()">
        <ArrowLeft aria-hidden="true" /> {{ back.label }}
      </button>
      <RouterLink v-else :to="{ name: 'links' }" data-action="back">
        <ArrowLeft aria-hidden="true" /> {{ back.label }}
      </RouterLink>
    </Button>

    <div v-if="loading" class="flex max-w-3xl flex-col gap-6" aria-busy="true" data-state="loading">
      <Skeleton shape="hero" />
      <div class="flex flex-col gap-3">
        <Skeleton shape="badge" />
        <Skeleton shape="title" class="w-2/3" />
        <div class="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
          <Skeleton class="w-1/3" />
          <Skeleton shape="control" class="w-[86px] max-sm:w-full" />
        </div>
      </div>
      <div class="flex max-w-[65ch] flex-col">
        <Skeleton v-for="n in 3" :key="n" shape="prose" :class="n === 3 ? 'w-2/3' : 'w-full'" />
      </div>
    </div>
    <div v-else-if="view.state === 'loading'" aria-busy="true" />
    <EmptyState
      v-else-if="view.state === 'missing'"
      title="Link not found"
      description="It may have been deleted."
    />
    <ErrorState v-else-if="view.state === 'error'" title="Couldn't load the link" @retry="retry" />
    <article v-else class="flex max-w-3xl flex-col gap-6" data-slot="link-details">
      <template v-for="post in [PostDisplay.available(view.link)]" :key="view.link.id">
        <PostCard v-if="post !== undefined" class="max-w-xl" data-slot="post">
          <PostByline
            :name="post.author.name"
            :handle="post.author.handle"
            :avatar="PostDisplay.avatar(post.author)"
            :verified="post.author.verified"
            :href="PostDisplay.profileUrl(post.author.handle)"
          >
            <template v-if="post.createdAt !== null" #meta>
              <span data-slot="post-day">{{ PostDisplay.day(post.createdAt) }}</span>
            </template>
          </PostByline>
          <p
            v-if="post.replyTo !== null"
            data-slot="post-reply-to"
            class="text-meta text-muted-foreground"
          >
            Replying to @{{ post.replyTo }}
          </p>
          <PostText v-if="post.text !== ''" :text="post.text" :entities="post.entities" />
          <p v-if="post.long" data-slot="post-long" class="text-meta text-muted-foreground">
            A long post: this is its beginning. Open it on X to read the rest.
          </p>
          <PostMedia :media="PostDisplay.media(post)" />
          <PostCard v-if="post.quoted !== null" nested data-slot="post-quoted">
            <PostByline
              size="quote"
              :name="post.quoted.author.name"
              :handle="post.quoted.author.handle"
              :avatar="PostDisplay.avatar(post.quoted.author)"
              :verified="post.quoted.author.verified"
              :href="post.quoted.url"
            >
              <template v-if="post.quoted.createdAt !== null" #meta>
                <span>{{ PostDisplay.day(post.quoted.createdAt) }}</span>
              </template>
            </PostByline>
            <PostText
              v-if="post.quoted.text !== ''"
              size="body"
              :text="post.quoted.text"
              :entities="post.quoted.entities"
            />
            <PostMedia compact :media="PostDisplay.media(post.quoted)" />
          </PostCard>
          <MetaLine
            v-if="post.createdAt !== null || PostDisplay.counts(post).length > 0"
            data-slot="post-facts"
          >
            <span v-if="post.createdAt !== null">{{ PostDisplay.moment(post.createdAt) }}</span>
            <span v-for="fact in PostDisplay.counts(post)" :key="fact">{{ fact }}</span>
          </MetaLine>
        </PostCard>
        <PostCard
          v-else-if="PostDisplay.isUnavailable(view.link)"
          class="max-w-xl"
          data-slot="post-unavailable"
        >
          <EmptyState
            :title="PostDisplay.unavailableTitle"
            :description="PostDisplay.unavailableDescription"
          >
            <template #icon><MessageSquareOff aria-hidden="true" /></template>
          </EmptyState>
        </PostCard>
        <MediaHero
          v-else
          :src="LinkDisplay.image(view.link)"
          :url="view.link.url"
          :initial="LinkDisplay.domain(view.link)"
          :embed="YoutubeEmbed.player(view.link.url)"
          :aspect="YoutubeEmbed.aspect(view.link.url)"
          :title="LinkDisplay.title(view.link)"
        />
      </template>

      <!-- A post's lines and actions end where its card does. -->
      <header :class="['flex flex-col gap-3', view.link.post !== undefined && 'max-w-xl']">
        <Badge variant="outline" data-slot="link-kind">{{ kind(view.link) }}</Badge>
        <h1
          :class="view.link.post === undefined ? 'line-clamp-3 text-title break-words' : 'sr-only'"
        >
          {{ LinkDisplay.title(view.link) }}
        </h1>
        <div class="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
          <MetaLine>
            <a
              :href="view.link.url"
              target="_blank"
              rel="noopener noreferrer"
              data-slot="link-host"
              class="hover:text-foreground"
              >{{ LinkDisplay.domain(view.link) }}</a
            >
            <span
              v-if="view.link.author !== null && PostDisplay.available(view.link) === undefined"
              data-slot="link-author"
              data-shrink=""
              >{{ view.link.author }}</span
            >
            <span data-slot="link-saved">{{ saved(view.link, view.now) }}</span>
            <span v-if="deviceName(view.link) !== undefined" data-slot="link-device">{{
              deviceName(view.link)
            }}</span>
          </MetaLine>
          <div class="flex flex-wrap items-center gap-2 max-sm:w-full">
            <CopyButton
              v-if="PostDisplay.available(view.link)?.text"
              label="post text"
              text="Copy text"
              :value="PostDisplay.available(view.link)?.text ?? ''"
              class="max-sm:flex-1"
            />
            <Button variant="primary" class="max-sm:flex-1" as-child>
              <a
                :href="view.link.post?.url ?? view.link.url"
                target="_blank"
                rel="noopener noreferrer"
                data-action="open"
                @click="open(view.link)"
              >
                {{ view.link.post === undefined ? "Open" : "Open on X" }}
                <ExternalLink aria-hidden="true" />
              </a>
            </Button>
          </div>
        </div>
      </header>

      <p v-if="summary(view.link)" data-slot="link-summary" class="max-w-[65ch] text-prose">
        {{ summary(view.link) }}
      </p>
      <p v-else-if="view.link.enrichedAt === null" class="text-meta text-muted-foreground">
        summarizing…
      </p>

      <div
        v-if="view.link.tags.length > 0 || view.link.space != null"
        class="flex flex-wrap items-center gap-2"
      >
        <SpaceChip
          v-if="view.link.space != null"
          :as="RouterLink"
          :name="view.link.space.name"
          :color="view.link.space.color"
          v-bind="{
            to: {
              name: 'links',
              query: LinksAtoms.toQuery({
                ...LinksAtoms.defaultFilters,
                space: view.link.space.name,
              }),
            },
          }"
          data-filter="space"
        />
        <TagChip v-for="tag in view.link.tags" :key="tag" as-child>
          <RouterLink
            data-filter="tag"
            :to="{
              name: 'links',
              query: LinksAtoms.toQuery({ ...LinksAtoms.defaultFilters, tag }),
            }"
            >#{{ tag }}</RouterLink
          >
        </TagChip>
      </div>

      <LinkDetailsActions :link="view.link" />

      <Disclosure summary="Details">
        <dl class="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-1 text-meta">
          <dt class="text-muted-foreground">Saved</dt>
          <dd>{{ formatDate(view.link.createdAt) }}</dd>
          <template v-if="view.link.language !== null">
            <dt class="text-muted-foreground">Language</dt>
            <dd>{{ view.link.language }}</dd>
          </template>
          <dt class="text-muted-foreground">URL</dt>
          <dd class="flex min-w-0 items-center gap-2" data-slot="link-url">
            <span class="truncate">{{ view.link.url }}</span>
            <CopyButton label="URL" :value="view.link.url" />
          </dd>
          <template
            v-if="view.link.canonicalUrl !== null && view.link.canonicalUrl !== view.link.url"
          >
            <dt class="text-muted-foreground">Canonical URL</dt>
            <dd class="flex min-w-0 items-center gap-2" data-slot="link-canonical-url">
              <span class="truncate">{{ view.link.canonicalUrl }}</span>
              <CopyButton label="Canonical URL" :value="view.link.canonicalUrl" />
            </dd>
          </template>
        </dl>
      </Disclosure>

      <div class="flex flex-wrap items-center gap-3">
        <LinkDeleteButton
          v-model:failed="deleteFailed"
          :link="view.link"
          variant="destructive"
          :after-remove="leave"
        />
        <span v-if="deleteFailed" role="alert" class="text-meta text-destructive">
          That didn't work. Try again.
        </span>
      </div>
    </article>
    <Toaster :toasts="toasts" @dismiss="dismiss" @action="undo" />
  </section>
</template>
