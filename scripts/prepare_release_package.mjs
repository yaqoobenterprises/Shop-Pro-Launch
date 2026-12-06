import { spawnSync } from 'node:child_process';
import { mkdir, writeFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

const projectRef = 'xarbzazjzcaezcpstiga', expectedMain = '411b89e88fcbb5234376319af81eac1ad907b641';
const applied = ['20261016094952','20261016122204','20261020055612','20261020060229','20261116195744','20261116195839','20261128073445','20261128073506','20261128073648','20261128073704','20261128074259'];
const excluded = ['20261017062800','20261117054753'];
const pending = ['20261205073523_secure_internal_workspace.sql','20261206092159_standard_inventory.sql',
  '20261206155015_ledger_mate_server_access.sql','20261206155111_ledger_mate_server_snapshot.sql'];
function command(tool, args, binary = false) {
  const result = spawnSync(tool, args, { encoding: binary ? undefined : 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
  if (result.status !== 0) throw new Error(`${tool} could not verify the release source. No migration was applied.`);
  return binary ? result.stdout : result.stdout.trim();
}
try {
  if (command('git', ['status','--porcelain'])) throw new Error('Commit or separately preserve all working-tree changes before preparing an exact-commit package.');
  const commit = command('git', ['rev-parse','HEAD']);
  if (command('git', ['ls-remote','origin','refs/heads/main']).split(/\s/)[0] !== expectedMain) throw new Error('Main changed since the audit. Recheck the production baseline before preparing a package.');
  const checks = JSON.parse(command('gh', ['api',`repos/yaqoobenterprises/Shop-Pro-Launch/commits/${commit}/check-runs`])).check_runs;
  for (const name of ['Verify application','Verify isolated Auth and accounting']) {
    if (!checks.some(check => check.name === name && check.app?.id === 15368 && check.head_sha === commit && check.conclusion === 'success')) throw new Error(`The exact commit has not passed ${name}.`);
  }
  const files = (await readdir('supabase/migrations')).filter(name => name.endsWith('.sql') && (applied.includes(name.slice(0,14)) || pending.includes(name))).sort();
  if (files.filter(name => applied.includes(name.slice(0,14))).length !== applied.length || files.some(name => excluded.includes(name.slice(0,14)))) throw new Error('The staged migration history does not match the reviewed boundary.');
  if (pending.some(name => !files.includes(name))) throw new Error('The reviewed pending migration package is incomplete.');
  const directory = join('backups', `release-${commit.slice(0,12)}`), migrations = join(directory,'supabase','migrations');
  await mkdir('backups', { recursive: true }); await mkdir(directory); await mkdir(migrations, { recursive: true });
  const manifest = { format: 'shop-pro-review-package-v1', createdAt: new Date().toISOString(), commit, approvedProjectRef: projectRef,
    auditedProductionMain: expectedMain, recordedLiveHistoryAsOf: '2026-12-06', recordedAppliedVersions: applied, excludedHistoricalProposals: excluded,
    checks: checks.filter(check => check.app?.id === 15368).map(check => ({ name: check.name, conclusion: check.conclusion, url: check.html_url })), files: [],
    productionApproval: 'PENDING: this package performs no database, Auth, environment, merge or deployment changes.' };
  for (const name of files) {
    const bytes = command('git', ['show',`${commit}:supabase/migrations/${name}`], true);
    await writeFile(join(migrations,name), bytes);
    manifest.files.push({ name, sha256: createHash('sha256').update(bytes).digest('hex'), state: applied.includes(name.slice(0,14)) ? 'RECORDED_APPLIED' : 'REQUIRES_APPROVAL' });
  }
  await writeFile(join(directory,'supabase','config.toml'), command('git',['show',`${commit}:supabase/config.toml`],true));
  await writeFile(join(directory,'manifest.json'), JSON.stringify(manifest,null,2));
  await writeFile(join(directory,'REVIEW_FIRST.txt'), 'Review SHOP_PRO_RELEASE.md and SHOP_PRO_RECOVERY.md in the recorded source commit.\nThis package is unlinked and contains no credentials. Do not link/apply it until live history, backup recovery, the repository association, owner acceptance and exact release approval are verified.\n');
  console.log(`Prepared ${directory}. Migration hashes are recorded; nothing was applied or deployed.`);
} catch (error) { console.error(error instanceof Error ? error.message : 'Release package preparation failed.'); process.exitCode = 1; }
