// Checks the landing's own files: the links it promises, the App Store placeholder, its images, and
// that it loads nothing (no script, no other origin) beyond its own files.
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const appRoot = new URL("../", import.meta.url);
const html = readFileSync(new URL("index.html", appRoot), "utf8");
const css = readFileSync(new URL("src/landing.css", appRoot), "utf8");

const SIGN_IN = "https://app.seelater.link";

const attributes = (name: string): Array<string> =>
  [...html.matchAll(new RegExp(`\\s${name}="([^"]*)"`, "g"))].map((match) => match[1] ?? "");

describe("landing page", () => {
  it("names the product SeeLater and never Stash", () => {
    expect(html).toContain("SeeLater");
    expect(html).not.toMatch(/stash/i);
  });

  it("links every sign-in to the web app", () => {
    const signIns = [...html.matchAll(/<a[^>]*href="([^"]*)"[^>]*>\s*Sign in\s*</g)];
    expect(signIns.length).toBeGreaterThan(0);
    for (const [, href] of signIns) expect(href).toBe(SIGN_IN);
  });

  it("shows the App Store as coming, never as a link", () => {
    expect(html).toContain("Coming to the App Store");
    expect(html).not.toMatch(/apps\.apple\.com|itunes\.apple\.com/);
    const placeholders = [...html.matchAll(/<(\w+)[^>]*button-pending[^>]*>/g)];
    expect(placeholders.length).toBeGreaterThan(0);
    for (const [element, tagName] of placeholders) {
      expect(tagName).toBe("span");
      expect(element).not.toContain("href");
    }
  });

  it("ships no script and no tracking", () => {
    expect(html).not.toMatch(/<script/i);
    const trackers =
      /googletagmanager|google-analytics|plausible|umami|segment|cloudflareinsights/i;
    for (const value of [...attributes("src"), ...attributes("href")]) {
      expect(value).not.toMatch(trackers);
    }
  });

  it("loads files only from its own origin", () => {
    const loaded = [...attributes("src"), ...attributes("srcset")];
    const stylesheets = [...html.matchAll(/<link[^>]*rel="stylesheet"[^>]*href="([^"]*)"/g)].map(
      (match) => match[1] ?? "",
    );
    for (const path of [...loaded, ...stylesheets]) expect(path).toMatch(/^\/[^/]/);
    expect(css).not.toMatch(/url\(\s*["']?https?:/);
    expect(css).not.toMatch(/@import\s+["']?https?:/);
  });

  it("has every image it names", () => {
    const images = [...attributes("src"), ...attributes("srcset")].filter((path) =>
      path.startsWith("/screens/"),
    );
    expect(images.length).toBeGreaterThan(0);
    for (const path of images) expect(existsSync(new URL(`public${path}`, appRoot))).toBe(true);
  });

  it("describes every image", () => {
    const imgs = [...html.matchAll(/<img[^>]*>/g)].map(([tag]) => tag);
    for (const img of imgs) expect(img).toMatch(/\salt="[^"]+"/);
  });
});
