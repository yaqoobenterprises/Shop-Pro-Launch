import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import { FEATURES } from './src/config/features';
import { isServerSupabaseKey } from './src/lib/supabaseSecurity';

const projectDirectory = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const unsafeViteKey = Object.entries(env).some(
    ([name, value]) => name.startsWith('VITE_') && isServerSupabaseKey(value),
  );
  const supabaseKey = env.VITE_SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_ANON_KEY;
  const inventoryEnabled = env.VITE_ENABLE_INVENTORY ??
    (env.VERCEL_ENV === 'production' ? 'true' : 'false');

  if (unsafeViteKey) {
    throw new Error(
      'Refusing to start or build with a Supabase secret/service-role key in a VITE_ variable. Use a publishable key.',
    );
  }

  if (!env.VITE_SUPABASE_URL || !supabaseKey) {
    console.info(
      'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to enable cloud sign-in and sync.',
    );
  }

  return {
    define: {
      'import.meta.env.VITE_ENABLE_INVENTORY': JSON.stringify(inventoryEnabled),
    },
    plugins: [
      {
        name: 'version-offline-shell',
        apply: 'build',
        async writeBundle(options) {
          if (!options.dir) return;
          const output = path.resolve(options.dir);
          const worker = path.join(output, 'sw.js');
          const files = await Promise.all(['sw.js','index.html','manifest.json'].map(name => readFile(path.join(output, name))));
          const digest = createHash('sha256');
          for (const file of files) digest.update(file);
          await writeFile(worker, files[0].toString().replace('__SHOP_PRO_BUILD__', digest.digest('hex').slice(0, 20)));
        },
      },
      react(),
      tailwindcss(),
      {
        name: 'language-feature-prepaint',
        transformIndexHtml(html) {
          return html.replace(
            /data-language-ur="(?:true|false)"/,
            `data-language-ur="${FEATURES.languageUr}"`,
          );
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(projectDirectory, './src'),
      },
    },
    build: {
      chunkSizeWarningLimit: 1000,
      rollupOptions: {
        output: {
          manualChunks: {
            'react-vendor': ['react', 'react-dom'],
            'lucide-vendor': ['lucide-react'],
            'supabase-vendor': ['@supabase/supabase-js'],
          },
        },
      },
    },
    server: {
      host: 'localhost',
      port: 3000,
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
