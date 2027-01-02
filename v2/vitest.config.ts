import { defineConfig } from "vitest/config";
// Screen tests run on the sample shop's day, not on today's (tests/clock.ts).
// Each file boots a WASM Postgres instance; avoid competing startup/memory spikes.
export default defineConfig({
  test: {
    setupFiles: ["tests/clock.ts"],
    include: ["tests/**/*.test.{ts,tsx}"],
    testTimeout: 60000,
    hookTimeout: 60000,
    fileParallelism: false,
  },
});
