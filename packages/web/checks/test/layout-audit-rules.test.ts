import { describe, expect, it } from "vitest";
import { audit, type Control, type Snapshot } from "../src/layout-audit/layout-audit-rules.ts";

const content = { left: 264, right: 1176 };
const page = (patch: Partial<Snapshot>): Snapshot => ({
  content,
  controls: [],
  blocks: [],
  gaps: [],
  groups: [],
  rows: [],
  viewport: { height: 900, header: 56 },
  heroes: [],
  mono: [],
  ...patch,
});
const control = (patch: Partial<Control>): Control => ({
  label: "button",
  block: 0,
  top: 100,
  height: 36,
  hit: 44,
  row: false,
  ...patch,
});
const rules = (snapshot: Snapshot, phone = false) =>
  audit(snapshot, { phone }).map((violation) => violation.rule);

describe("layout audit rules", () => {
  it("passes a page built from the tokens", () => {
    const snapshot = page({
      controls: [control({}), control({ label: "input", top: 100 })],
      blocks: [{ label: "row", left: 264, right: 1176, rightIsBox: true, centered: false }],
      gaps: [{ label: "header → list", px: 48 }],
      groups: [{ kind: "card", label: "card", edges: [{ label: "title", left: 280 }] }],
    });
    expect(audit(snapshot, { phone: true })).toEqual([]);
  });

  it("flags a control height off 32 / 36 / 44", () => {
    expect(rules(page({ controls: [control({ height: 40 })] }))).toEqual(["height"]);
    expect(rules(page({ controls: [control({ height: 32.4 })] }))).toEqual([]);
  });

  it("needs a 44px hit area on phones only", () => {
    const small = page({ controls: [control({ height: 32, hit: 32 })] });
    expect(rules(small)).toEqual([]);
    expect(rules(small, true)).toEqual(["hit area"]);
  });

  it("flags controls on one row with different heights or centres", () => {
    const mixed = page({
      controls: [control({ height: 36 }), control({ height: 32, top: 102, label: "chip" })],
    });
    expect(rules(mixed)).toEqual(["row"]);
    // Stacked controls, or controls in different blocks, aren't on one row.
    const stacked = page({ controls: [control({}), control({ height: 32, top: 140 })] });
    expect(rules(stacked)).toEqual([]);
    const apart = page({ controls: [control({}), control({ height: 32, block: 1 })] });
    expect(rules(apart)).toEqual([]);
    // A row's title link is not compared with the actions beside it.
    const titled = page({ controls: [control({ row: true }), control({ height: 32 })] });
    expect(rules(titled)).toEqual([]);
  });

  it("asks a media row's title for a phone hit area, not for a control height", () => {
    // The title's target is the whole row: 92px tall on a desktop, never 32 / 36 / 44.
    const title = control({
      label: "a[media-row-title]",
      height: 20,
      hit: 92,
      row: true,
      unsized: true,
    });
    expect(rules(page({ controls: [title, control({ height: 32 })] }), true)).toEqual([]);
    expect(rules(page({ controls: [{ ...title, hit: 20 }] }), true)).toEqual(["hit area"]);
    expect(rules(page({ controls: [control({ height: 20, hit: 92 })] }))).toEqual(["height"]);
  });

  it("flags a block that starts off the content edge, like an x+12 row", () => {
    const inset = page({
      blocks: [{ label: "row", left: 276, right: 1000, rightIsBox: false, centered: false }],
    });
    expect(rules(inset)).toEqual(["left edge"]);
    const centred = page({
      blocks: [{ label: "empty", left: 600, right: 800, rightIsBox: false, centered: true }],
    });
    expect(rules(centred)).toEqual([]);
  });

  it("measures a block of a SectionLayout column against that column's edges", () => {
    // The section beside a 192px list: it starts 240px in from the content edge.
    const edges = { left: 504, right: 1176 };
    const block = { label: "row", right: 1176, rightIsBox: true, centered: false, edges } as const;
    expect(rules(page({ blocks: [{ ...block, left: 504 }] }))).toEqual([]);
    expect(rules(page({ blocks: [{ ...block, left: 516 }] }))).toEqual(["left edge"]);
    expect(rules(page({ blocks: [{ ...block, left: 264 }] }))).toEqual(["left edge"]);
  });

  it("flags a trailing control inset from the right edge, and anything past it", () => {
    const block = { label: "row", left: 264, centered: false } as const;
    expect(rules(page({ blocks: [{ ...block, right: 1164, rightIsBox: true }] }))).toEqual([
      "right edge",
    ]);
    // Text that wraps short of the edge is fine; a box far from it is a left-aligned control.
    expect(rules(page({ blocks: [{ ...block, right: 1164, rightIsBox: false }] }))).toEqual([]);
    expect(rules(page({ blocks: [{ ...block, right: 600, rightIsBox: true }] }))).toEqual([]);
    expect(rules(page({ blocks: [{ ...block, right: 1243, rightIsBox: false }] }))).toEqual([
      "right edge",
    ]);
  });

  it("flags card rows and row lines that don't share one edge", () => {
    const card = page({
      groups: [
        {
          kind: "card",
          label: "card",
          edges: [
            { label: "title", left: 280 },
            { label: "row", left: 292 },
          ],
        },
        {
          kind: "row",
          label: "row",
          edges: [
            { label: "title", left: 264 },
            { label: "summary", left: 276 },
          ],
        },
      ],
    });
    expect(rules(card)).toEqual(["card", "row lines"]);
  });

  it("flags gaps off the spacing scale", () => {
    const gaps = page({
      gaps: [
        { label: "a → b", px: 20 },
        { label: "rows", px: 0 },
        { label: "c → d", px: 24 },
      ],
    });
    expect(rules(gaps)).toEqual(["gap"]);
  });

  it("flags mono text outside the allowlist", () => {
    expect(rules(page({ mono: ['span "example.com"'] }))).toEqual(["mono"]);
  });

  it("flags a media row that is not as tall as the others", () => {
    const row = (label: string, height: number) => ({ label, height });
    expect(rules(page({ rows: [row("a", 114), row("b", 114.4), row("c", 113)] }))).toEqual([]);
    const ragged = audit(
      page({ rows: [row("short", 92), row("a", 114), row("b", 114), row("tall", 136)] }),
      { phone: false },
    );
    expect(ragged.map((violation) => [violation.rule, violation.element])).toEqual([
      ["row height", "short"],
      ["row height", "tall"],
    ]);
    expect(rules(page({ rows: [row("only", 120)] }))).toEqual([]);
  });

  it("flags a hero taller than the window under the header", () => {
    const hero = (height: number) => page({ heroes: [{ label: "div[media-hero]", height }] });
    expect(rules(hero(432))).toEqual([]);
    expect(rules(hero(844))).toEqual([]);
    expect(rules(hero(845))).toEqual(["hero height"]);
    // A phone's window is shorter, and so is what fits.
    const phone = page({
      viewport: { height: 844, header: 104 },
      heroes: [{ label: "div[post-media]", height: 760 }],
    });
    expect(rules(phone, true)).toEqual(["hero height"]);
  });
});
