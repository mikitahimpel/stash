import vue from "@vitejs/plugin-vue";
import * as VitestBase from "@stash/config-vitest/vitest-base";
import { defineProject, mergeConfig } from "vitest/config";

export default mergeConfig(
  VitestBase.base,
  defineProject({
    // For `test/options-page.test.ts`, which mounts the options page.
    plugins: [vue()],
    test: {
      name: "ext-options",
      include: ["test/**/*.test.ts"],
    },
  }),
);
