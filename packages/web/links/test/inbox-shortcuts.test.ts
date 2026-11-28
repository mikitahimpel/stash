import type * as Keyboard from "@stash/web-platform/keyboard";
import { describe, expect, it } from "vitest";
import * as InboxShortcuts from "../src/list/inbox-shortcuts.ts";

const press = (key: string, overrides: Partial<Keyboard.KeyPress> = {}): Keyboard.KeyPress => ({
  key,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  typing: false,
  control: false,
  handled: false,
  modal: false,
  ...overrides,
});

describe("command", () => {
  it("maps the Inbox keys: E is Done, D its alias, and seen has no key", () => {
    expect(
      ["ArrowUp", "ArrowDown", "Enter", "e", "E", "d", "s", "x"].map((key) =>
        InboxShortcuts.command(press(key)),
      ),
    ).toEqual(["previous", "next", "open", "done", "done", "done", undefined, undefined]);
  });

  it("ignores keys typed into a field, already handled or with a modifier", () => {
    expect(InboxShortcuts.command(press("e", { typing: true }))).toBeUndefined();
    expect(InboxShortcuts.command(press("ArrowDown", { handled: true }))).toBeUndefined();
    expect(InboxShortcuts.command(press("d", { metaKey: true }))).toBeUndefined();
    // The Delete confirmation is open: D and E wait.
    expect(InboxShortcuts.command(press("d", { modal: true }))).toBeUndefined();
    expect(InboxShortcuts.command(press("e", { modal: true }))).toBeUndefined();
    expect(InboxShortcuts.command(press("e", { ctrlKey: true }))).toBeUndefined();
  });

  it("leaves ↵ on a link or button to it, but takes the other keys there", () => {
    expect(InboxShortcuts.command(press("Enter", { control: true }))).toBeUndefined();
    expect(InboxShortcuts.command(press("ArrowDown", { control: true }))).toBe("next");
  });
});
