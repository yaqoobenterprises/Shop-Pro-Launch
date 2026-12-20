import { defineConfig } from 'vitest/config';
// Each file boots a WASM Postgres instance; avoid competing startup/memory spikes.
export default defineConfig({ test: { include: ['tests/**/*.test.{ts,tsx}'], testTimeout: 60000, hookTimeout: 60000, fileParallelism: false } });
