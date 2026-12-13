import { defineConfig, normalizePath } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { readFileSync, copyFileSync, mkdirSync, cpSync, existsSync, lstatSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const databaseVersion=JSON.parse(readFileSync(resolve(root,'node_modules/@electric-sql/pglite/package.json'),'utf8')).version;
const output=resolve(root,'backups/interactive-preview/static');
// Only the known generated directory may be emptied, never a linked directory or other backup.
for(const part of ['backups','backups/interactive-preview','backups/interactive-preview/static']) if(existsSync(resolve(root,part))&&lstatSync(resolve(root,part)).isSymbolicLink())throw new Error('Preview output must not use a linked directory.');
const replacements = new Map([
  ['src/context/AuthContext', 'preview/context.jsx'],
  ['src/lib/supabase', 'preview/client.mjs'],
  ['src/services/ledgerReadPolicy', 'preview/read-policy.mjs'],
].map(([from,to]) => [normalizePath(resolve(root,from)), resolve(root,to)]));
export default defineConfig({
  root: resolve(root,'preview'), envDir: false, envPrefix: 'NO_PREVIEW_ENV_', publicDir: false,
  resolve: { alias: { '@': resolve(root,'src') } },
  plugins: [react(), tailwindcss(), {
    name: 'isolated-sample-preview', enforce: 'pre',
    resolveId(source, importer) {
      if (source === 'virtual:preview-bootstrap') return '\0preview-bootstrap';
      if (importer && source.startsWith('.')) return replacements.get(normalizePath(resolve(dirname(importer),source)).replace(/\.(tsx?|jsx?|mjs)$/, ''));
    },
    load(id) {
      if (id !== '\0preview-bootstrap') return;
      const baseline=readFileSync(resolve(root,'supabase/migrations/20261016094952_shop_pro_launch_baseline.sql'),'utf8');
      const schema=readFileSync(resolve(root,'tests/fixtures/inventory_bootstrap.sql'),'utf8')+`
        ALTER TABLE organizations ADD COLUMN timezone TEXT NOT NULL DEFAULT 'Asia/Karachi';
        CREATE TABLE payment_accounts(id UUID PRIMARY KEY,organization_id UUID REFERENCES organizations(id),name TEXT,
          balance_paisa BIGINT NOT NULL DEFAULT 0,current_balance NUMERIC NOT NULL DEFAULT 0,is_active BOOLEAN NOT NULL DEFAULT true,
          is_default BOOLEAN NOT NULL DEFAULT false,UNIQUE(id,organization_id));
        CREATE TABLE transactions(id UUID PRIMARY KEY); CREATE TABLE account_transfers(id UUID PRIMARY KEY);
      `+baseline.match(/CREATE TABLE IF NOT EXISTS public.account_ledger_entries \([\s\S]*?\n\);/)[0];
      const ids={SHOP:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',OWNER:'11111111-1111-1111-1111-111111111111',SESSION:'44444444-4444-4444-4444-444444444444'};
      return 'export const ids='+JSON.stringify(ids)+';export const schema='+JSON.stringify(schema)+';export const databaseVersion='+JSON.stringify(databaseVersion)+';';
    },
    generateBundle(_, bundle) {
      for (const chunk of Object.values(bundle)) if (chunk.type === 'chunk' && /xarbzazjzcaezcpstiga|ienwbrrzsutbispaiymi|sb_secret_/.test(chunk.code)) throw new Error('A live-project reference entered the isolated preview.');
    },
    writeBundle() {
      const destination = resolve(root,'backups/interactive-preview/static/db',databaseVersion); mkdirSync(destination,{recursive:true});
      for (const file of ['pglite.wasm','initdb.wasm','pglite.data']) copyFileSync(resolve(root,'node_modules/@electric-sql/pglite/dist',file),resolve(destination,file));
      copyFileSync(resolve(root,'public/theme.css'),resolve(root,'backups/interactive-preview/static/theme.css'));
      cpSync(resolve(root,'public/fonts'),resolve(root,'backups/interactive-preview/static/fonts'),{recursive:true});
      cpSync(resolve(root,'public/assets'),resolve(root,'backups/interactive-preview/static/assets'),{recursive:true});
    },
  }],
  optimizeDeps: { exclude: ['@electric-sql/pglite'] },
  build: { outDir: output, emptyOutDir: true, target:'esnext', chunkSizeWarningLimit:1200 },
});
