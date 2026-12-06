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
  ['src/context/AppContext', 'preview/context.jsx'],
  ['src/lib/supabase', 'preview/client.mjs'],
  ['src/services/ledgerReadPolicy', 'preview/read-policy.mjs'],
  ['src/services/financeStaffService', 'preview/staff.mjs'],
  ['src/components/layout/WorkspaceSearch', 'preview/search.jsx'],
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
      const fixture = readFileSync(resolve(root,'tests/fixtures/financeDatabase.ts'),'utf8');
      const ids = Object.fromEntries([...fixture.matchAll(/(?:export )?const ([A-Z_]+) = '([^']+)';/g)].map(match => [match[1],match[2]]));
      let schema = fixture.match(/await db\.exec\(`([\s\S]*?)`\);/)[1];
      schema = schema.replace(/\$\{([A-Z_]+)\}/g, (_,name) => { if (!ids[name]) throw new Error('Unknown synthetic fixture identifier.'); return ids[name]; });
      if (schema.includes('${')) throw new Error('Unresolved synthetic fixture expression.');
      return `export const ids=${JSON.stringify(ids)};export const schema=${JSON.stringify(schema)};export const databaseVersion=${JSON.stringify(databaseVersion)};`;
    },
    generateBundle(_, bundle) {
      for (const chunk of Object.values(bundle)) if (chunk.type === 'chunk' && /xarbzazjzcaezcpstiga|ienwbrrzsutbispaiymi|sb_secret_/.test(chunk.code)) throw new Error('A live-project reference entered the isolated preview.');
    },
    writeBundle() {
      const destination = resolve(root,'backups/interactive-preview/static/db',databaseVersion); mkdirSync(destination,{recursive:true});
      for (const file of ['pglite.wasm','initdb.wasm','pglite.data']) copyFileSync(resolve(root,'node_modules/@electric-sql/pglite/dist',file),resolve(destination,file));
      cpSync(resolve(root,'public/fonts'),resolve(root,'backups/interactive-preview/static/fonts'),{recursive:true});
    },
  }],
  optimizeDeps: { exclude: ['@electric-sql/pglite'] },
  build: { outDir: output, emptyOutDir: true, target:'esnext', chunkSizeWarningLimit:1200 },
});
