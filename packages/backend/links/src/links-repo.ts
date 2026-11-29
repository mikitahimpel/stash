import * as D1Database from "@stash/backend-platform/d1-database";
import * as Security from "@stash/contracts-api/security";
import type * as Device from "@stash/contracts-domain/device";
import * as Link from "@stash/contracts-domain/link";
import * as Space from "@stash/contracts-domain/space";
import * as Tag from "@stash/contracts-domain/tag";
import type * as User from "@stash/contracts-domain/user";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SchemaTransformation from "effect/SchemaTransformation";

// The `links`, `tags` and `link_tags` tables. Lists of values travel as one JSON parameter read
// with `json_each`, so a statement never runs into D1's limit on bound parameters, and a batch of
// any size is a fixed number of statements.

/** A link to insert. */
export interface NewLink {
  readonly id: Link.LinkId;
  readonly url: Link.Url;
  readonly canonicalUrl: Link.Url;
  readonly title: string | null;
  readonly tags: ReadonlyArray<Tag.TagName>;
  readonly sourceDeviceId: Device.DeviceId | null;
  readonly createdAt: DateTime.Utc;
  /** The space it was saved from: it moves there, also when it was stored already. */
  readonly space?: Space.Space | null;
}

/** What makes two spaces one (see `Space.Space`): the name, ignoring case. */
export const spaceKey = (name: string): string => name.trim().toLowerCase();

/** Where a page of the newest-first list starts: strictly after this link. */
export interface ListPosition {
  readonly createdAt: string;
  readonly seq: number;
}

/**
 * Filters that combine with AND. `seen: false` means status `new`, `seen: true` any other.
 * `done: false` means the Inbox (`new` or `seen`), `done: true` status `done`.
 */
export interface ListFilter {
  readonly status?: Link.LinkStatus;
  readonly type?: Link.LinkType;
  readonly tag?: Tag.TagName;
  /** Only links in the space with this name, ignoring case. */
  readonly space?: string;
  readonly seen?: boolean;
  readonly done?: boolean;
  /** Only the link stored under this canonical URL. */
  readonly canonicalUrl?: Link.Url;
  /** Only links that changed at or after this moment (UTC ISO 8601, as `updated_at` holds it). */
  readonly updatedSince?: string;
  /** Only links with these ids. */
  readonly ids?: ReadonlyArray<Link.LinkId>;
  readonly after?: ListPosition;
  readonly limit: number;
}

/** A listed link with its position, for the next cursor. */
export interface ListedLink {
  readonly link: Link.Link;
  readonly position: ListPosition;
}

/** The fields a patch may set. Tags replace the link's tags. */
export interface LinkChanges {
  readonly title?: string;
  readonly status?: Link.LinkStatus;
  readonly type?: Link.LinkType;
  readonly tags?: ReadonlyArray<Tag.TagName>;
}

/**
 * The links tables. Every method reads and writes only the current user's links (`CurrentUser`):
 * each statement names `user_id`, so another user's link is simply not there.
 */
export class LinksRepo extends Context.Service<
  LinksRepo,
  {
    readonly findById: (
      id: Link.LinkId,
    ) => Effect.Effect<Option.Option<Link.Link>, D1Database.DatabaseError, Security.CurrentUser>;
    /** The stored links with these canonical URLs, in no particular order. */
    readonly findByCanonicalUrls: (
      urls: ReadonlyArray<Link.Url>,
    ) => Effect.Effect<ReadonlyArray<Link.Link>, D1Database.DatabaseError, Security.CurrentUser>;
    /**
     * Inserts the links in order, in one transaction, skipping any whose canonical URL is already
     * stored (including by an earlier link of the same call). Returns the stored link for each
     * input: the new one, or the one that was already there.
     */
    readonly insertAll: (
      links: ReadonlyArray<NewLink>,
    ) => Effect.Effect<ReadonlyArray<Link.Link>, D1Database.DatabaseError, Security.CurrentUser>;
    /** Newest first: by `createdAt`, then by insertion order. At most `limit` links. */
    readonly list: (
      filter: ListFilter,
    ) => Effect.Effect<ReadonlyArray<ListedLink>, D1Database.DatabaseError, Security.CurrentUser>;
    /** `None` if there is no such link. */
    readonly update: (
      id: Link.LinkId,
      changes: LinkChanges,
    ) => Effect.Effect<Option.Option<Link.Link>, D1Database.DatabaseError, Security.CurrentUser>;
    /** The spaces that hold links, the most links first, each named as its latest link has it. */
    readonly spaces: Effect.Effect<
      ReadonlyArray<Space.SpaceSummary>,
      D1Database.DatabaseError,
      Security.CurrentUser
    >;
    /** `false` if there is no such link. */
    readonly remove: (
      id: Link.LinkId,
    ) => Effect.Effect<boolean, D1Database.DatabaseError, Security.CurrentUser>;
  }
>()("@stash/backend-links/LinksRepo") {}

const decodePost = Schema.decodeUnknownOption(Schema.fromJsonString(Link.LinkPost));
const encodePost = Schema.encodeSync(Link.LinkPost);
/**
 * `links.post`: the JSON of a `Link.LinkPost`, or NULL. JSON this version cannot read (a shape
 * from another version) is no post, never a failed query.
 */
const PostColumn = Schema.NullOr(Schema.String).pipe(
  Schema.decodeTo(
    Schema.NullOr(Schema.toType(Link.LinkPost)),
    SchemaTransformation.transform({
      decode: (json) => (json === null ? null : Option.getOrNull(decodePost(json))),
      encode: (post) => (post === null ? null : JSON.stringify(encodePost(post))),
    }),
  ),
);

const isSpaceName = Schema.is(Space.SpaceName);
const isSpaceColor = Schema.is(Space.SpaceColor);

/** The stored space, or none: a value another version wrote that this one can't read is none. */
const toSpace = (name: string | null, color: string | null): Space.Space | null => {
  if (name === null || !isSpaceName(name)) return null;
  return isSpaceColor(color) ? { name, color } : { name };
};

/** A link row as selected below: tags arrive as a JSON array, the space as two columns. */
const LinkRow = Schema.Struct({
  ...Link.Link.fields,
  tags: Schema.fromJsonString(Schema.Array(Tag.TagName)),
  post: PostColumn,
  // Always selected (`COALESCE(l.updated_at, l.created_at)`), so a row always has it.
  updatedAt: Schema.DateTimeUtcFromString,
  spaceName: Schema.NullOr(Schema.String),
  spaceColor: Schema.NullOr(Schema.String),
});

type LinkRow = typeof LinkRow.Type;

/** The row as a `Link`: a link that is no post has no `post` key, and `space` is always there. */
const toLink = <R extends LinkRow>({
  post,
  spaceName,
  spaceColor,
  ...row
}: R): Omit<R, "post" | "spaceName" | "spaceColor"> & Link.Link => {
  const link = { ...row, space: toSpace(spaceName, spaceColor) };
  return post === null ? link : { ...link, post };
};

const SpaceRow = Schema.Struct({
  name: Schema.String,
  color: Schema.NullOr(Schema.String),
  linkCount: Schema.Int,
});

const ListedRow = Schema.Struct({
  ...LinkRow.fields,
  seq: Schema.Int,
  createdAtText: Schema.String,
});

const linkColumns = `l.id, l.url, l.canonical_url AS canonicalUrl, l.title, l.status, l.type,
  l.summary, l.language, l.image_url AS imageUrl, l.author, l.post,
  (SELECT json_group_array(name) FROM (
    SELECT t.name FROM link_tags lt JOIN tags t ON t.id = lt.tag_id
    WHERE lt.link_id = l.id ORDER BY t.name
  )) AS tags,
  l.source_device_id AS sourceDeviceId, l.created_at AS createdAt, l.enriched_at AS enrichedAt,
  COALESCE(l.updated_at, l.created_at) AS updatedAt, l.space AS spaceName,
  l.space_color AS spaceColor`;

/**
 * `[{ id, tags }]` as JSON: the tag rows and link-tag rows for these links, if they exist and are
 * the user's.
 */
const tagStatements = (userId: User.UserId, json: string): ReadonlyArray<D1Database.Statement> => [
  D1Database.statement(
    `INSERT OR IGNORE INTO tags (name)
      SELECT DISTINCT t.value FROM json_each(?) AS l, json_each(l.value, '$.tags') AS t
      WHERE EXISTS (SELECT 1 FROM links
        WHERE links.id = json_extract(l.value, '$.id') AND links.user_id = ?)`,
    json,
    userId,
  ),
  D1Database.statement(
    `INSERT OR IGNORE INTO link_tags (link_id, tag_id, user_id)
      SELECT json_extract(l.value, '$.id'), tags.id, ?
      FROM json_each(?) AS l, json_each(l.value, '$.tags') AS t JOIN tags ON tags.name = t.value
      WHERE EXISTS (SELECT 1 FROM links
        WHERE links.id = json_extract(l.value, '$.id') AND links.user_id = ?)`,
    userId,
    json,
    userId,
  ),
];

/**
 * Records each device's latest save on `devices` (for the Connect page), a repeat save of a stored
 * URL included: the last link of the call per device, pointing at the stored link. An unknown
 * device matches no row.
 */
const lastSaveStatements = (
  userId: User.UserId,
  links: ReadonlyArray<NewLink>,
): ReadonlyArray<D1Database.Statement> => {
  const lastByDevice = new Map<string, NewLink>();
  for (const link of links) {
    if (link.sourceDeviceId !== null) lastByDevice.set(link.sourceDeviceId, link);
  }
  return [...lastByDevice].map(([deviceId, link]) =>
    D1Database.statement(
      `UPDATE devices SET last_save_at = ?,
        last_save_link_id = (SELECT id FROM links WHERE user_id = ? AND canonical_url = ?)
        WHERE id = ? AND user_id = ?`,
      DateTime.formatIso(link.createdAt),
      userId,
      link.canonicalUrl,
      deviceId,
      userId,
    ),
  );
};

/**
 * Moves each link saved with a space to it: the last save of a URL wins, in the call and against
 * the stored link. A link already there is left alone, so its `updated_at` stays.
 */
const spaceStatement = (
  userId: User.UserId,
  links: ReadonlyArray<NewLink>,
): ReadonlyArray<D1Database.Statement> => {
  const lastByUrl = new Map<string, Space.Space>();
  for (const link of links) {
    if (link.space != null) lastByUrl.set(link.canonicalUrl, link.space);
  }
  if (lastByUrl.size === 0) return [];
  const moves = JSON.stringify(
    [...lastByUrl].map(([canonicalUrl, space]) => ({
      canonicalUrl,
      name: space.name,
      key: spaceKey(space.name),
      color: space.color ?? null,
    })),
  );
  const move = (field: string) =>
    `(SELECT json_extract(m.value, '$.${field}') FROM json_each(?2) AS m
      WHERE json_extract(m.value, '$.canonicalUrl') = links.canonical_url)`;
  return [
    D1Database.statement(
      `UPDATE links SET space = ${move("name")}, space_key = ${move("key")},
          space_color = ${move("color")}
        WHERE user_id = ?1 AND EXISTS (SELECT 1 FROM json_each(?2) AS m
          WHERE json_extract(m.value, '$.canonicalUrl') = links.canonical_url
            AND (json_extract(m.value, '$.name') IS NOT links.space
              OR json_extract(m.value, '$.color') IS NOT links.space_color))`,
      userId,
      moves,
    ),
  ];
};

export const make = Effect.gen(function* () {
  const db = yield* D1Database.Database;
  const provide = Effect.provideService(D1Database.Database, db);
  const query = <S extends Schema.Constraint>(schema: S, s: D1Database.Statement) =>
    D1Database.query(schema)(s).pipe(provide);

  const currentUser = Effect.service(Security.CurrentUser);

  const findById = (id: Link.LinkId) =>
    Effect.flatMap(currentUser, (user) =>
      D1Database.queryFirst(LinkRow)(
        D1Database.statement(
          `SELECT ${linkColumns} FROM links l WHERE l.id = ? AND l.user_id = ?`,
          id,
          user.id,
        ),
      ).pipe(Effect.map(Option.map(toLink)), provide),
    );

  const findByCanonicalUrls = (urls: ReadonlyArray<Link.Url>) =>
    urls.length === 0
      ? Effect.as(currentUser, [])
      : Effect.flatMap(currentUser, (user) =>
          query(
            LinkRow,
            D1Database.statement(
              `SELECT ${linkColumns} FROM links l
                WHERE l.user_id = ? AND l.canonical_url IN (SELECT value FROM json_each(?))`,
              user.id,
              JSON.stringify(urls),
            ),
          ).pipe(Effect.map((rows) => rows.map(toLink))),
        );

  return LinksRepo.of({
    findById,
    findByCanonicalUrls,
    insertAll: Effect.fn("LinksRepo.insertAll")(function* (links) {
      if (links.length === 0) return [];
      const user = yield* currentUser;
      const rows = JSON.stringify(
        links.map((link) => ({
          id: link.id,
          url: link.url,
          canonicalUrl: link.canonicalUrl,
          title: link.title,
          tags: link.tags,
          sourceDeviceId: link.sourceDeviceId,
          createdAt: DateTime.formatIso(link.createdAt),
        })),
      );
      // `WHERE true` keeps SQLite from reading `ON CONFLICT` as a join constraint.
      yield* db.batch([
        D1Database.statement(
          `INSERT INTO links (id, user_id, url, canonical_url, title, source_device_id, created_at)
            SELECT json_extract(value, '$.id'), ?1, json_extract(value, '$.url'),
              json_extract(value, '$.canonicalUrl'), json_extract(value, '$.title'),
              (SELECT d.id FROM devices d
                WHERE d.id = json_extract(value, '$.sourceDeviceId') AND d.user_id = ?1),
              json_extract(value, '$.createdAt')
            FROM json_each(?2) WHERE true ORDER BY key
            ON CONFLICT (user_id, canonical_url) DO NOTHING`,
          user.id,
          rows,
        ),
        ...tagStatements(user.id, rows),
        ...spaceStatement(user.id, links),
        ...lastSaveStatements(user.id, links),
      ]);
      const stored = yield* findByCanonicalUrls(links.map((link) => link.canonicalUrl));
      const byCanonicalUrl = new Map(stored.map((link) => [link.canonicalUrl, link]));
      return yield* Effect.forEach(links, (link) => {
        const found = byCanonicalUrl.get(link.canonicalUrl);
        return found === undefined
          ? Effect.die(new Error(`link ${link.id} is missing after insert`))
          : Effect.succeed(found);
      });
    }),
    list: Effect.fnUntraced(function* (filter) {
      const user = yield* currentUser;
      const conditions: Array<string> = ["l.user_id = ?"];
      const params: Array<D1Database.Value> = [user.id];
      if (filter.status !== undefined) {
        conditions.push("l.status = ?");
        params.push(filter.status);
      }
      if (filter.type !== undefined) {
        conditions.push("l.type = ?");
        params.push(filter.type);
      }
      if (filter.seen !== undefined) {
        conditions.push(filter.seen ? "l.status <> 'new'" : "l.status = 'new'");
      }
      if (filter.done !== undefined) {
        conditions.push(filter.done ? "l.status = 'done'" : "l.status <> 'done'");
      }
      if (filter.canonicalUrl !== undefined) {
        conditions.push("l.canonical_url = ?");
        params.push(filter.canonicalUrl);
      }
      if (filter.updatedSince !== undefined) {
        conditions.push("l.updated_at >= ?");
        params.push(filter.updatedSince);
      }
      if (filter.ids !== undefined) {
        conditions.push("l.id IN (SELECT value FROM json_each(?))");
        params.push(JSON.stringify(filter.ids));
      }
      if (filter.space !== undefined) {
        conditions.push("l.space_key = ?");
        params.push(spaceKey(filter.space));
      }
      if (filter.tag !== undefined) {
        conditions.push(`EXISTS (SELECT 1 FROM link_tags lt JOIN tags t ON t.id = lt.tag_id
          WHERE lt.link_id = l.id AND t.name = ?)`);
        params.push(filter.tag);
      }
      if (filter.after !== undefined) {
        conditions.push("(l.created_at < ? OR (l.created_at = ? AND l.seq < ?))");
        params.push(filter.after.createdAt, filter.after.createdAt, filter.after.seq);
      }
      const where = `WHERE ${conditions.join(" AND ")}`;
      return yield* query(
        ListedRow,
        D1Database.statement(
          `SELECT ${linkColumns}, l.seq, l.created_at AS createdAtText FROM links l ${where}
            ORDER BY l.created_at DESC, l.seq DESC LIMIT ?`,
          ...params,
          filter.limit,
        ),
      ).pipe(
        Effect.map((rows) =>
          rows.map(({ seq, createdAtText, ...link }) => ({
            link: toLink(link),
            position: { createdAt: createdAtText, seq },
          })),
        ),
      );
    }),
    update: Effect.fn("LinksRepo.update")(function* (id, changes) {
      const user = yield* currentUser;
      if (Option.isNone(yield* findById(id))) return Option.none();
      const sets: Array<string> = [];
      const params: Array<D1Database.Value> = [];
      for (const [column, value] of [
        ["title", changes.title],
        ["status", changes.status],
        ["type", changes.type],
      ] as const) {
        if (value !== undefined) {
          sets.push(`${column} = ?`);
          params.push(value);
        }
      }
      const statements: Array<D1Database.Statement> = [];
      if (sets.length > 0) {
        statements.push(
          D1Database.statement(
            `UPDATE links SET ${sets.join(", ")} WHERE id = ? AND user_id = ?`,
            ...params,
            id,
            user.id,
          ),
        );
      }
      if (changes.tags !== undefined) {
        statements.push(
          D1Database.sql`DELETE FROM link_tags WHERE link_id = ${id} AND user_id = ${user.id}`,
          ...tagStatements(user.id, JSON.stringify([{ id, tags: changes.tags }])),
        );
      }
      yield* db.batch(statements);
      return yield* findById(id);
    }),
    // The bare columns of an aggregate with MAX() come from the row with the maximum: SQLite
    // names each space as its latest link has it.
    spaces: Effect.flatMap(currentUser, (user) =>
      query(
        SpaceRow,
        D1Database.statement(
          `SELECT space AS name, space_color AS color, COUNT(*) AS linkCount,
              MAX(COALESCE(updated_at, created_at)) AS latest
            FROM links WHERE user_id = ? AND space_key IS NOT NULL
            GROUP BY space_key ORDER BY linkCount DESC, space_key`,
          user.id,
        ),
      ).pipe(
        Effect.map((rows) =>
          rows.flatMap(({ name, color, linkCount }) => {
            const space = toSpace(name, color);
            return space === null ? [] : [{ ...space, linkCount }];
          }),
        ),
      ),
    ),
    remove: (id) =>
      Effect.flatMap(currentUser, (user) =>
        db
          .run(D1Database.sql`DELETE FROM links WHERE id = ${id} AND user_id = ${user.id}`)
          .pipe(Effect.map((result) => result.changes > 0)),
      ),
  });
});

/** The repo over the D1 `Database`. */
export const layer: Layer.Layer<LinksRepo, never, D1Database.Database> =
  Layer.effect(LinksRepo)(make);
