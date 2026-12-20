import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    // The symmetry and content suites play hundreds of matches. On a 2-vCPU CI runner they pass the 5 s default.
    testTimeout: 15_000,
  },
});
