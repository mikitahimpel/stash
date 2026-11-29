import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { h } from "vue";
import SectionNav from "../src/section-nav/section-nav.vue";
import SectionNavItem from "../src/section-nav/section-nav-item.vue";

describe("SectionNav", () => {
  it("is a named nav with one link per section, the open one marked as the page", () => {
    const wrapper = mount(SectionNav, {
      props: { label: "Settings sections" },
      slots: {
        default: () => [
          h(SectionNavItem, { href: "/settings/account", active: true }, () => "Account"),
          h(SectionNavItem, { href: "/settings/devices" }, () => "Devices"),
        ],
      },
    });

    expect(wrapper.find("nav").attributes("aria-label")).toBe("Settings sections");
    const links = wrapper.findAll("li > a");
    expect(links.map((link) => link.attributes("href"))).toEqual([
      "/settings/account",
      "/settings/devices",
    ]);
    expect(links.map((link) => link.attributes("aria-current"))).toEqual(["page", undefined]);
    expect(links[0]?.text()).toBe("Account");
  });

  it("passes a click to the link, for a RouterLink's navigate", async () => {
    let clicked = 0;
    const wrapper = mount(SectionNavItem, {
      props: {
        href: "/settings/devices",
        onClick: () => {
          clicked += 1;
        },
      },
      slots: { default: () => "Devices" },
    });

    await wrapper.find("a").trigger("click");

    expect(clicked).toBe(1);
  });

  it("holds a place it may not keep, unseen and out of the tab order", () => {
    const wrapper = mount(SectionNavItem, {
      props: { href: "/settings/members", placeholder: true },
      slots: { default: () => "Members" },
    });

    expect(wrapper.find("li").attributes("aria-hidden")).toBe("true");
    expect(wrapper.find("li").classes()).toContain("invisible");
    expect(wrapper.find("a").attributes("tabindex")).toBe("-1");
  });
});
