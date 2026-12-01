import type * as HttpClientRequest from "effect/http/HttpClientRequest";

// Synthetic devices and tokens in their wire (JSON) form.

export const device = (id: string, name = `Device ${id}`, kind = "zen", mode = "view") => ({
  id,
  name,
  kind,
  mode,
  createdAt: "2026-01-01T00:00:00.000Z",
});

export const token = (
  id: string,
  deviceId: string | null,
  options: {
    readonly name?: string | null;
    readonly createdAt?: string;
    readonly revokedAt?: string | null;
  } = {},
) => ({
  id,
  deviceId,
  name: options.name ?? null,
  createdAt: options.createdAt ?? "2026-01-02T00:00:00.000Z",
  revokedAt: options.revokedAt ?? null,
});

/** A made-up plaintext, the kind of value only `POST /tokens` ever returns. */
export const plaintext = (id: string) => `stash_example_${id}`;

export const created = (id: string, deviceId: string) => ({
  ...token(id, deviceId),
  token: plaintext(id),
});

/** The JSON body of a stubbed request. */
export const body = (request: HttpClientRequest.HttpClientRequest): unknown =>
  request.body._tag === "Uint8Array" ? JSON.parse(new TextDecoder().decode(request.body.body)) : {};

/** The body of `GET /tabs`: each device with its latest snapshot taken at `takenAt`, or none. */
export const reports = (entries: ReadonlyArray<readonly [id: string, takenAt: string | null]>) => ({
  devices: entries.map(([id, takenAt]) => ({
    device: device(id),
    snapshot: takenAt === null ? null : { deviceId: id, takenAt, tabs: [] },
  })),
});
