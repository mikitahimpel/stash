<script setup lang="ts">
import { useAtomSet, useAtomValue } from "@effect/atom-vue";
import { Check, CloudOff, ExternalLink, MoreHorizontal, Plus } from "@lucide/vue";
import type { ControlSize } from "@stash/web-ui/control-variants";
import type * as Theme from "@stash/web-platform/theme";
import AppFrame from "@stash/web-ui/app-frame";
import AppMain from "@stash/web-ui/app-main";
import AvatarButton from "@stash/web-ui/avatar-button";
import Badge from "@stash/web-ui/badge";
import Button from "@stash/web-ui/button";
import Card from "@stash/web-ui/card";
import CardHeader from "@stash/web-ui/card-header";
import CardTitle from "@stash/web-ui/card-title";
import ColorSwatch from "@stash/web-ui/color-swatch";
import Dialog from "@stash/web-ui/dialog";
import DialogClose from "@stash/web-ui/dialog-close";
import DialogContent from "@stash/web-ui/dialog-content";
import DialogDescription from "@stash/web-ui/dialog-description";
import DialogFooter from "@stash/web-ui/dialog-footer";
import DialogHeader from "@stash/web-ui/dialog-header";
import DialogTitle from "@stash/web-ui/dialog-title";
import DialogTrigger from "@stash/web-ui/dialog-trigger";
import DropdownMenu from "@stash/web-ui/dropdown-menu";
import DropdownMenuContent from "@stash/web-ui/dropdown-menu-content";
import DropdownMenuItem from "@stash/web-ui/dropdown-menu-item";
import DropdownMenuLabel from "@stash/web-ui/dropdown-menu-label";
import DropdownMenuRadioGroup from "@stash/web-ui/dropdown-menu-radio-group";
import DropdownMenuRadioItem from "@stash/web-ui/dropdown-menu-radio-item";
import DropdownMenuSeparator from "@stash/web-ui/dropdown-menu-separator";
import DropdownMenuTrigger from "@stash/web-ui/dropdown-menu-trigger";
import EmptyState from "@stash/web-ui/empty-state";
import Notice from "@stash/web-ui/notice";
import ErrorState from "@stash/web-ui/error-state";
import Input from "@stash/web-ui/input";
import Kbd from "@stash/web-ui/kbd";
import ListRow from "@stash/web-ui/list-row";
import ListRowTitle from "@stash/web-ui/list-row-title";
import SearchField from "@stash/web-ui/search-field";
import PageHeader from "@stash/web-ui/page-header";
import SectionHeader from "@stash/web-ui/section-header";
import SectionNav from "@stash/web-ui/section-nav";
import SectionNavItem from "@stash/web-ui/section-nav-item";
import SegmentedControl from "@stash/web-ui/segmented-control";
import type { SegmentedControlOption } from "@stash/web-ui/segmented-control-option";
import FilterMenu from "@stash/web-ui/filter-menu";
import GroupHeader from "@stash/web-ui/group-header";
import MatchMark from "@stash/web-ui/match-mark";
import MediaRow from "@stash/web-ui/media-row";
import MediaRowTitle from "@stash/web-ui/media-row-title";
import MediaHero from "@stash/web-ui/media-hero";
import MediaThumb from "@stash/web-ui/media-thumb";
import MetaLine from "@stash/web-ui/meta-line";
import PostByline from "@stash/web-ui/post-byline";
import PostCard from "@stash/web-ui/post-card";
import PostMedia from "@stash/web-ui/post-media";
import type * as PostMediaItems from "@stash/web-ui/post-media-items";
import PostText from "@stash/web-ui/post-text";
import TagChip from "@stash/web-ui/tag-chip";
import TagLine from "@stash/web-ui/tag-line";
import CheckToggle from "@stash/web-ui/check-toggle";
import CompactRow from "@stash/web-ui/compact-row";
import CompactRowSkeleton from "@stash/web-ui/compact-row-skeleton";
import CompactRowThumb from "@stash/web-ui/compact-row-thumb";
import CompactRowTitle from "@stash/web-ui/compact-row-title";
import SiteIcon from "@stash/web-ui/site-icon";
import ListRowSkeleton from "@stash/web-ui/list-row-skeleton";
import MediaRowSkeleton from "@stash/web-ui/media-row-skeleton";
import Skeleton from "@stash/web-ui/skeleton";
import Tabs from "@stash/web-ui/tabs";
import TabsList from "@stash/web-ui/tabs-list";
import TabsTrigger from "@stash/web-ui/tabs-trigger";
import TextLink from "@stash/web-ui/text-link";
import type { ToastMessage } from "@stash/web-ui/toast-message";
import Toaster from "@stash/web-ui/toaster";
import ToggleChip from "@stash/web-ui/toggle-chip";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { computed, ref } from "vue";
import * as ThemeAtoms from "@stash/web-settings/theme-atoms";

// Dev-only: every primitive of @stash/web-ui in every size and state, with a theme switch. Mounted at /_ui
// in dev only (see `devRoutes` in app-router.ts). All data here is made up.

const kinds = [
  { value: "article", label: "Article" },
  { value: "video", label: "Video" },
] as const;
const kind = ref<(typeof kinds)[number]["value"] | "">("");

const theme = useAtomValue(() => ThemeAtoms.state);
const setPreference = useAtomSet(() => ThemeAtoms.setPreference);
const preference = computed({
  get: (): Theme.Preference =>
    AsyncResult.isSuccess(theme.value) ? theme.value.value.preference : "system",
  set: (value) => setPreference(value),
});
const scheme = computed(() =>
  AsyncResult.isSuccess(theme.value) ? theme.value.value.scheme : "…",
);
const themes: ReadonlyArray<SegmentedControlOption<Theme.Preference>> = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

const view = ref<"inbox" | "open-now" | "search" | "settings">("inbox");
const gallerySections = ["Account", "Devices & connections", "Developer"] as const;
const gallerySection = ref<string>("Account");
const compactOpen = ref(true);
const compactPicked = ref(true);
const compactRows = [
  {
    title: "How interest rates move housing prices",
    url: "https://example.com/a",
    open: "open 4 h",
    saved: true,
  },
  {
    title: "Pull request: compact rows for open tabs",
    url: "https://example.org/b",
    open: "open 28 min",
    saved: false,
  },
  { title: "Weekly planning board", url: "https://example.net/c", open: "open 3 d", saved: false },
];
const views: ReadonlyArray<SegmentedControlOption<typeof view.value>> = [
  { value: "inbox", label: "Inbox" },
  { value: "open-now", label: "Open now" },
  { value: "search", label: "Search" },
  { value: "settings", label: "Settings" },
];

const video = ref(true);
const article = ref(false);
const query = ref("");
const filled = ref("economics video");
const text = ref("Example device");

const rows = [
  {
    title: "How interest rates move markets",
    host: "example.com",
    device: "zen-laptop",
    age: "2d",
  },
  { title: "A field guide to small tools", host: "example.org", device: "iphone", age: "9d" },
  {
    title: "Notes on keyboard-first interfaces",
    host: "example.net",
    device: "zen-desk",
    age: "3w",
  },
] as const;
const selected = ref(1);

// A drawn preview, so the gallery loads nothing from the network.
const preview = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><rect width="320" height="180" fill="#12324a"/><polyline points="28,120 108,112 188,84 292,28" fill="none" stroke="#ffb347" stroke-width="6"/></svg>',
)}`;
const mediaRows = [
  {
    title: "How interest rates move housing prices, explained with one chart",
    host: "example.com",
    by: "Synthetic Channel",
    age: "2h",
    device: "iPhone",
    image: preview,
    video: true,
    unread: true,
    match: false,
    summary:
      "Walks through why mortgage costs react to the policy rate within weeks while prices take years.",
    tags: ["economics", "housing", "explainer"],
  },
  {
    title: "The economics of open source",
    host: "example.org",
    by: "",
    age: "3w",
    device: "Work laptop",
    image: undefined,
    video: false,
    unread: false,
    match: true,
    summary: "Who pays for maintenance, and why sponsorship follows usage so loosely.",
    tags: ["open-source"],
  },
  {
    title: "example.net/notes/reading-list",
    host: "example.net",
    by: "",
    age: "9h",
    device: "Home desktop",
    image: undefined,
    video: false,
    unread: true,
    match: false,
    summary: "",
    tags: [],
  },
] as const;
/** The page a row stands for: the cover of a row without an image comes from it. */
const siteUrl = (host: string) => `https://${host}/`;

// A synthetic post: its words with a link and a hashtag, and three "photos" (the drawn preview).
const postWords = "An example post about tiny parsers,\nsee example.com/parsers #parsing";
const postEntities = [
  { start: 40, end: 59, url: "https://example.com/parsers" },
  { start: 60, end: 68, url: "https://example.com/hashtag/parsing" },
];
const postPhotos: ReadonlyArray<PostMediaItems.Media> = [1, 2, 3].map(() => ({
  kind: "photo",
  url: preview,
  width: 320,
  height: 180,
}));
const selectedMedia = ref(1);
const sort = ref("recent");

const toasts = ref<ReadonlyArray<ToastMessage>>([]);
let toastCount = 0;
const toast = (variant: ToastMessage["variant"]) => {
  toastCount++;
  toasts.value = [
    ...toasts.value,
    variant === "destructive"
      ? { id: `t${toastCount}`, title: "Couldn't mark the tab done", variant }
      : { id: `t${toastCount}`, title: "Marked done", description: "example.com", action: "Undo" },
  ];
};
const dismiss = (id: string) => {
  toasts.value = toasts.value.filter((t) => t.id !== id);
};

// Every control in every size, side by side: rows are primitives, columns are sm 32 · md 36 · lg 44.
const sizes: ReadonlyArray<ControlSize> = ["sm", "md", "lg"];
const variants = ["raised", "primary", "ghost", "secondary", "destructive"] as const;
const iconSize = { sm: "icon-sm", md: "icon", lg: "icon-lg" } as const;
const tab = ref("inbox");

const swatches = [
  "background",
  "surface",
  "foreground",
  "muted-foreground",
  "hairline",
  "hairline-row",
  "signal",
  "destructive",
] as const;
</script>

<template>
  <AppFrame>
    <AppMain>
      <div class="flex flex-col gap-12">
        <PageHeader title="stash / ui" :subtitle="`Every primitive, every size · ${scheme}`">
          <template #actions>
            <SegmentedControl v-model="preference" :options="themes" label="Theme" size="sm" />
          </template>
        </PageHeader>

        <section class="flex flex-col gap-3">
          <SectionHeader title="Controls" count="sm 32 · md 36 · lg 44" />
          <div class="overflow-x-auto">
            <div
              data-slot="gallery-grid"
              class="grid min-w-[36rem] grid-cols-[7rem_repeat(3,minmax(0,1fr))] items-center gap-x-4 gap-y-3 text-meta text-muted-foreground"
            >
              <span />
              <span v-for="size in sizes" :key="size">{{ size }}</span>

              <template v-for="variant in variants" :key="variant">
                <span>Button {{ variant }}</span>
                <div v-for="size in sizes" :key="size" class="flex items-center gap-2">
                  <Button :variant="variant" :size="size">Save</Button>
                  <Button :variant="variant" :size="iconSize[size]" v-bind="{ 'aria-label': 'Add' }"
                    ><Plus
                  /></Button>
                </div>
              </template>

              <span>Input</span>
              <Input
                v-for="size in sizes"
                :key="size"
                :size="size"
                v-bind="{ placeholder: 'Device name', 'aria-label': `Input ${size}` }"
              />

              <span>SearchField</span>
              <SearchField
                v-for="size in sizes"
                :key="size"
                :size="size"
                shortcut="/"
                v-bind="{ placeholder: 'Search', 'aria-label': `Search ${size}` }"
              />

              <span>SegmentedControl</span>
              <div v-for="size in ['sm', 'md'] as const" :key="size" class="flex">
                <SegmentedControl
                  v-model="view"
                  :options="views.slice(0, 3)"
                  label="View"
                  :size="size"
                />
              </div>
              <span>—</span>

              <span>ToggleChip</span>
              <div v-for="size in sizes" :key="size" class="flex gap-2">
                <ToggleChip v-model:pressed="video" :size="size">Video</ToggleChip>
                <ToggleChip v-model:pressed="article" :size="size">Article</ToggleChip>
              </div>

              <span>FilterMenu</span>
              <div v-for="size in ['sm', 'md'] as const" :key="size" class="flex">
                <FilterMenu v-model="kind" label="Type" :options="kinds" :size="size" />
              </div>
              <span>—</span>

              <span>Tabs</span>
              <span>—</span>
              <Tabs :model-value="tab" @update:model-value="(value) => (tab = String(value))">
                <TabsList>
                  <TabsTrigger value="inbox">Inbox</TabsTrigger>
                  <TabsTrigger value="open-now">Open now</TabsTrigger>
                </TabsList>
              </Tabs>
              <span>—</span>

              <span>Avatar · Kbd · Badge</span>
              <div class="flex items-center gap-2">
                <AvatarButton initial="E" v-bind="{ 'aria-label': 'Account' }" />
                <AvatarButton initial="E" alert v-bind="{ 'aria-label': 'Account (offline)' }" />
              </div>
              <div class="flex items-center gap-1">
                <Kbd>⌘</Kbd><Kbd>K</Kbd><Kbd>↵</Kbd><Kbd>E</Kbd>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <Badge>default</Badge>
                <Badge variant="outline">#outline</Badge>
              </div>

              <span>Disabled</span>
              <div class="flex"><Button size="sm" v-bind="{ disabled: true }">Save</Button></div>
              <Input
                v-bind="{ placeholder: 'Disabled', 'aria-label': 'Disabled', disabled: true }"
              />
              <div class="flex"><ToggleChip disabled size="lg">Off</ToggleChip></div>
            </div>
          </div>
        </section>

        <section class="flex flex-col gap-3">
          <SectionHeader title="Section list" count="a column from sm, rows on phones" />
          <SectionNav label="Example sections" class="max-w-xs">
            <SectionNavItem
              v-for="section in gallerySections"
              :key="section"
              href="#"
              :active="section === gallerySection"
              @click.prevent="gallerySection = section"
            >
              {{ section }}
            </SectionNavItem>
          </SectionNav>
        </section>

        <section class="flex flex-col gap-3">
          <SectionHeader title="Rows" :count="rows.length">
            <template #actions>
              <Button variant="ghost" size="sm">Mark all seen</Button>
            </template>
          </SectionHeader>
          <ul>
            <template v-for="(row, index) in rows" :key="row.title">
              <ListRow
                as="li"
                :selected="index === selected"
                v-bind="{ onClick: () => (selected = index) }"
              >
                <template #title>
                  <ListRowTitle as-child>
                    <a href="https://row.com/" :title="row.title">{{ row.title }}</a>
                  </ListRowTitle>
                </template>
                <template #meta>
                  <span>{{ row.host }}</span>
                  <span>{{ row.device }}</span>
                  <span :class="row.age === '3w' && 'text-signal'">{{ row.age }}</span>
                </template>
                <template #default>
                  <p class="text-body text-muted-foreground">A one-line summary of the link.</p>
                </template>
                <template #actions>
                  <Button variant="ghost" size="sm"><ExternalLink />Open</Button>
                  <Button variant="ghost" size="sm"><Check />Done</Button>
                </template>
              </ListRow>
            </template>
            <ListRow as="li">
              <template #title><ListRowTitle>Work laptop</ListRowTitle></template>
              <template #meta><span>Zen</span><span>2m ago</span></template>
              <template #trailing><Button variant="ghost" size="sm">New token</Button></template>
            </ListRow>
            <ListRow as="li">
              <template #title><ListRowTitle muted>No tokens yet</ListRowTitle></template>
            </ListRow>
          </ul>
        </section>

        <section class="flex flex-col gap-2">
          <GroupHeader
            v-model:open="compactOpen"
            collapsible
            title="Compact rows"
            :count="`${compactRows.length} tabs`"
            meta="synced just now"
          >
            <template #actions>
              <Button variant="ghost" size="sm">Save all</Button>
            </template>
          </GroupHeader>
          <ul v-if="compactOpen" class="flex flex-col">
            <CompactRow
              v-for="(row, index) in compactRows"
              :key="row.url"
              as="li"
              :selected="index === 1"
            >
              <template #leading>
                <CheckToggle
                  v-if="index === 2"
                  v-model:checked="compactPicked"
                  :label="`Select ${row.title}`"
                />
                <SiteIcon v-else :url="row.url" />
              </template>
              <template #title>
                <CompactRowTitle as-child>
                  <a :href="row.url" :title="row.url">{{ row.title }}</a>
                </CompactRowTitle>
              </template>
              <template #meta>
                <span>example.com</span>
                <span>{{ row.open }}</span>
              </template>
              <template v-if="row.saved" #trailing>
                <CompactRowThumb src="https://example.com/previews/economics/rates.svg" />
                <Badge variant="outline">Saved</Badge>
              </template>
              <template #actions>
                <Button variant="ghost" size="sm">Save</Button>
                <Button variant="ghost" size="sm">Copy link</Button>
              </template>
            </CompactRow>
            <CompactRowSkeleton as="li" />
          </ul>
        </section>

        <section class="flex flex-col gap-2">
          <GroupHeader title="Media rows" :count="mediaRows.length">
            <template #actions>
              <Button variant="ghost" size="sm">Review</Button>
            </template>
          </GroupHeader>
          <ul class="flex flex-col">
            <MediaRow
              v-for="(row, index) in mediaRows"
              :key="row.title"
              as="li"
              :selected="index === selectedMedia"
              :unread="row.unread"
              v-bind="{ onClick: () => (selectedMedia = index) }"
            >
              <template #thumb>
                <MediaThumb :src="row.image" :url="siteUrl(row.host)" :video="row.video" />
              </template>
              <template #title>
                <MediaRowTitle as-child :stretch="false">
                  <a href="https://row.com/" :title="row.title">
                    <template v-if="row.match"
                      >The <MatchMark tone="signal">economics</MatchMark> of open source</template
                    >
                    <template v-else>{{ row.title }}</template>
                  </a>
                </MediaRowTitle>
              </template>
              <template #meta>
                <span>{{ row.host }}</span>
                <span v-if="row.by" data-shrink="">{{ row.by }}</span>
                <span>{{ row.age }}</span>
                <span class="max-sm:hidden">{{ row.device }}</span>
              </template>
              <template #summary>{{ row.summary }}</template>
              <template #tags><TagLine :tags="row.tags" /></template>
              <template #actions>
                <Button variant="ghost" size="sm"><ExternalLink />Open</Button>
                <Button variant="ghost" size="sm"><Check />Done</Button>
              </template>
            </MediaRow>
          </ul>
          <MediaRowSkeleton tags />
        </section>

        <section class="flex flex-col gap-3">
          <SectionHeader title="Post" />
          <ul class="flex flex-col">
            <MediaRow as="li" meta-first unread>
              <template #thumb>
                <MediaThumb
                  url="https://example.com/"
                  :avatar="{ src: null, name: 'Example Writer' }"
                />
              </template>
              <template #title>
                <MediaRowTitle as-child :stretch="false" :lines="2">
                  <a href="https://row.com/">{{ postWords }}</a>
                </MediaRowTitle>
              </template>
              <template #meta>
                <PostByline size="row" name="Example Writer" handle="example_writer" verified />
                <span>2h</span>
              </template>
              <template #tags><TagLine :tags="['parsing']" /></template>
            </MediaRow>
          </ul>
          <PostCard class="max-w-xl">
            <PostByline name="Example Writer" handle="example_writer" verified>
              <template #meta><span>Jan 2, 2026</span></template>
            </PostByline>
            <PostText :text="postWords" :entities="postEntities" />
            <PostMedia :media="postPhotos" />
            <PostCard nested>
              <PostByline size="quote" name="Example Quoted" handle="example_quoted" />
              <PostText size="body" text="The quoted example, in one line." />
            </PostCard>
            <MetaLine>
              <span>3:04 AM · Jan 2, 2026</span>
              <span>56 replies</span>
              <span>1.2K likes</span>
            </MetaLine>
          </PostCard>
        </section>

        <section class="flex flex-col gap-3">
          <SectionHeader title="Link page" />
          <div class="grid gap-6 sm:grid-cols-2">
            <MediaHero
              :src="preview"
              url="https://example.com/"
              embed="about:blank"
              title="a synthetic video"
            />
            <MediaHero url="https://example.org/" />
          </div>
          <MetaLine>
            <span>example.com</span>
            <span data-shrink="">Synthetic Channel</span>
            <span>saved 2h ago</span>
            <span>iPhone</span>
          </MetaLine>
          <p class="max-w-[65ch] text-prose">
            Reading text, 16/1.6: a link's summary on its own page, at most about 65 characters to a
            line.
          </p>
          <Skeleton shape="hero" class="sm:w-1/2" />
        </section>

        <section class="flex flex-col gap-3">
          <SectionHeader title="Card" />
          <Card>
            <CardHeader><CardTitle as="h2">Start saving</CardTitle></CardHeader>
            <ul>
              <ListRow as="li">
                <template #title><ListRowTitle>Zen extension</ListRowTitle></template>
                <template #meta><span>Save the current tab with a hotkey</span></template>
                <template #trailing><Button variant="secondary" size="sm">Set up</Button></template>
              </ListRow>
              <ListRow as="li">
                <template #title><ListRowTitle>iPhone</ListRowTitle></template>
                <template #meta><span>Save from the Share sheet</span></template>
                <template #trailing><Button variant="secondary" size="sm">Set up</Button></template>
              </ListRow>
            </ul>
          </Card>
        </section>

        <section class="flex flex-col gap-3">
          <SectionHeader title="Text" :count="swatches.length" />
          <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <ColorSwatch v-for="name in swatches" :key="name" :token="name" />
          </div>
          <div class="flex flex-col gap-1">
            <p class="text-label">Label 14/500: controls, row titles, section headers</p>
            <p class="text-body">Body 14/400</p>
            <p class="text-meta text-muted-foreground">
              Meta 13/400: example.com · Work laptop · 2d
            </p>
            <p class="text-body">
              A <TextLink v-bind="{ href: 'https://example.com/' }">text link</TextLink> inside
              prose. Row titles are never underlined.
            </p>
          </div>
        </section>

        <section class="flex flex-col gap-3">
          <SectionHeader title="Overlays" />
          <div class="flex flex-wrap gap-2">
            <Dialog>
              <DialogTrigger as-child>
                <Button>Open dialog</Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Revoke token?</DialogTitle>
                  <DialogDescription>Work laptop can no longer reach Stash.</DialogDescription>
                </DialogHeader>
                <DialogFooter>
                  <DialogClose as-child><Button>Cancel</Button></DialogClose>
                  <DialogClose as-child><Button variant="destructive">Revoke</Button></DialogClose>
                </DialogFooter>
              </DialogContent>
            </Dialog>

            <DropdownMenu>
              <DropdownMenuTrigger as-child>
                <Button size="icon" v-bind="{ 'aria-label': 'More' }"><MoreHorizontal /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuLabel>example.com</DropdownMenuLabel>
                <DropdownMenuItem>Open</DropdownMenuItem>
                <DropdownMenuItem>Done</DropdownMenuItem>
                <DropdownMenuItem disabled>Close on device</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive">Delete</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <DropdownMenu>
              <DropdownMenuTrigger as-child>
                <Button>Sort</Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuLabel>Sort</DropdownMenuLabel>
                <DropdownMenuRadioGroup
                  :model-value="sort"
                  @update:model-value="(value) => (sort = String(value))"
                >
                  <DropdownMenuRadioItem value="recent">Recent</DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="oldest">Oldest</DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>

            <Button v-bind="{ onClick: () => toast('default') }">Toast</Button>
            <Button v-bind="{ onClick: () => toast('destructive') }">Error toast</Button>
          </div>
        </section>

        <section class="flex flex-col gap-3">
          <SectionHeader title="Notice · Empty · Error · Loading" />
          <Notice>
            <template #icon><CloudOff /></template>
            Zen hasn't reported since 22 Nov. Its tabs may be out of date.
            <template #action>
              <Button variant="ghost" size="sm">Reconnect</Button>
            </template>
          </Notice>
          <EmptyState title="Nothing open" description="No device reported open tabs." />
          <ErrorState title="Couldn't load open tabs" @retry="toast('default')" />
          <div class="flex flex-col gap-2" aria-busy="true">
            <Skeleton shape="title" class="w-2/3" />
            <ListRowSkeleton trailing />
            <Skeleton shape="control" />
            <Skeleton shape="chip" />
          </div>
        </section>
      </div>
    </AppMain>
    <Toaster :toasts="toasts" @dismiss="dismiss" />
  </AppFrame>
</template>
