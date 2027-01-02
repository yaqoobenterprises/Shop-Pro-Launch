import { defineConfig } from "vitest/config";
/** Tests that need a real PostgreSQL server on this machine (PG_URL): the oracle and the speed of a busy shop. */
export default defineConfig({
  test: {
    include: ["tests/pg/**/*.pg.ts"],
    testTimeout: 900000,
    hookTimeout: 120000,
    fileParallelism: false,
  },
});
