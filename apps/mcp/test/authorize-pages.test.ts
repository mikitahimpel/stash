import { describe, expect, it } from "vitest";
import * as Pages from "../src/authorize-pages.ts";

const page = Pages.consent(
  {
    clientName: "Synthetic <Client>",
    clientDomain: "client.example.com",
    redirectHost: "client.example.com",
    redirectIsLoopback: false,
  } as Parameters<typeof Pages.consent>[0],
  "handle-1",
);

describe("the consent page", () => {
  it("escapes the client's name and offers the web sign-in only", () => {
    expect(page).toContain("Synthetic &#60;Client&#62;");
    expect(page).toContain("passkey or Google");
    expect(page).toContain('value="approve"');
    expect(page).not.toMatch(/github|approve-device/i);
  });

  it("shows the logo inline, without images or inline style attributes", () => {
    const mark = /<p class="mark">(<svg[\s\S]*?<\/svg>)<span>stash<\/span><\/p>/.exec(page)?.[1];
    expect(mark).toBeDefined();
    // Self-contained: no image, no <use> and no inline style attribute.
    expect(page).not.toMatch(/<img|<image|href="#|\sstyle="/);
    const ids = [...(mark ?? "").matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]);
    for (const [, ref] of (mark ?? "").matchAll(/url\(#([^)]+)\)/g)) expect(ids).toContain(ref);
    expect(page).toContain(".glow{mix-blend-mode:screen}");
  });
});
