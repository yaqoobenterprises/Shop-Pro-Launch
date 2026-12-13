import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  // Unit/regression tests must never inherit a developer's live project.
  envDir: false,
  plugins: [react() as any],
  test: {
    env: {
      VITE_SUPABASE_URL: 'https://supabase-ci.invalid',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_ci_test',
      VITE_SUPABASE_ANON_KEY: '',
      VITE_PERIOD_ANALYTICS_RPC: 'false',
    },
    include: ['tests/**/*.test.{ts,tsx,js,mjs}'],
    environment: 'jsdom',
    globals: true,
    // Database regression fixtures run independent Postgres engines; bound peak memory in CI.
    maxWorkers: 2,
    setupFiles: ['./tests/setup.ts'],
    testTimeout: 30000,
    hookTimeout: 30000,
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
});
