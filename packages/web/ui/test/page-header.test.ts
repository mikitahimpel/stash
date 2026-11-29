import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import PageHeader from "../src/page-header/page-header.vue";

describe("PageHeader", () => {
  it("renders the title as the page's h1, without a subtitle until it has one", () => {
    const wrapper = mount(PageHeader, { props: { title: "Open now" } });

    expect(wrapper.find("h1").text()).toBe("Open now");
    expect(wrapper.find("[data-slot=page-header-subtitle]").exists()).toBe(false);
    expect(wrapper.find("[data-slot=page-header-actions]").exists()).toBe(false);
  });

  it("keeps the subtitle's line for a page whose line comes with its data", () => {
    const wrapper = mount(PageHeader, { props: { title: "Open now", subtitle: "" } });

    const line = wrapper.find("[data-slot=page-header-subtitle]");
    expect(line.exists()).toBe(true);
    expect(line.text()).toBe("");
    expect(line.classes()).toContain("min-h-5");
  });

  it("renders the subtitle and actions when given", () => {
    const wrapper = mount(PageHeader, {
      props: { title: "Open now", subtitle: "17 tabs · 3 devices" },
      slots: { actions: "<button>Archive</button>" },
    });

    expect(wrapper.find("[data-slot=page-header-subtitle]").text()).toBe("17 tabs · 3 devices");
    expect(wrapper.find("[data-slot=page-header-actions] button").text()).toBe("Archive");
  });

  it("names the open section on a phone and the page from sm up", () => {
    const wrapper = mount(PageHeader, { props: { title: "Settings", phoneTitle: "Members" } });

    expect(wrapper.findAll("h1")).toHaveLength(1);
    const phone = wrapper.find("[data-slot=page-header-phone-title]");
    const wide = wrapper.find("[data-slot=page-header-title]");
    expect(phone.text()).toBe("Members");
    expect(phone.classes()).toContain("sm:hidden");
    expect(wide.text()).toBe("Settings");
    expect(wide.classes()).toContain("max-sm:hidden");
  });
});
