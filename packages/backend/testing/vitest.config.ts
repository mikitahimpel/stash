import * as VitestBase from "@stash/config-vitest/vitest-base";
import { defineProject, mergeConfig } from "vitest/config";

export default mergeConfig(
  VitestBase.base,
  defineProject({
    test: {
      name: "backend-testing",
      include: ["test/**/*.test.ts"],
      // The seed is test data with no tests of its own: the screenshot run exercises it.
      passWithNoTests: true,
    },
  }),
);
