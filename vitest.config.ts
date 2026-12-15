import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    // The CLI's tests read the parser from source, so they need no build first.
    alias: {
      "@traca/qms": fileURLToPath(
        new URL("./packages/qms/src/index.ts", import.meta.url),
      ),
    },
  },
  test: {
    include: ["packages/*/src/**/*.test.ts"],
  },
});
