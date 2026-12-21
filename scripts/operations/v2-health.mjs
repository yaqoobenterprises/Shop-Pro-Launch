// Read-only v2 health check (audit F-008). Each check reports on its own line, so one failure
// never hides another. Prints only pass/fail and short reasons: no data, no secrets.
const SITE = process.env.HEALTH_SITE || 'https://shop-pro-launch.vercel.app';
const REPO = process.env.GITHUB_REPOSITORY || 'yaqoobenterprises/Shop-Pro-Launch';
const MAX_BACKUP_AGE_HOURS = Number(process.env.MAX_BACKUP_AGE_HOURS || 36);

export async function page(path, mustContain) {
  const response = await fetch(new URL(path, SITE), { redirect: 'follow', headers: { 'cache-control': 'no-cache' } });
  if (response.status !== 200) return `HTTP ${response.status}`;
  const body = await response.text();
  return body.includes(mustContain) ? '' : `missing "${mustContain}"`;
}

/** The newest successful nightly snapshot must be younger than the limit. */
export function backupAge(runs, now = Date.now(), maxHours = MAX_BACKUP_AGE_HOURS) {
  const ok = runs.filter(r => r.conclusion === 'success').map(r => Date.parse(r.updated_at)).filter(Number.isFinite).sort((a, b) => b - a)[0];
  if (!ok) return 'no successful snapshot found';
  const hours = (now - ok) / 3.6e6;
  return hours <= maxHours ? '' : `latest successful snapshot is ${Math.round(hours)} hours old`;
}

async function backup() {
  const token = process.env.GITHUB_TOKEN;
  if (!token) return 'GITHUB_TOKEN not available';
  const response = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/daily-backup.yml/runs?per_page=10`,
    { headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' } });
  if (!response.ok) return `GitHub API ${response.status}`;
  return backupAge((await response.json()).workflow_runs ?? []);
}

async function main() {
  const checks = [
    ['App shell', () => page('/', 'Shop Pro')],
    ['Landing page', () => page('/welcome', 'Shop Pro')],
    ['Offline worker', () => page('/sw.js', 'shop-pro-v2-')],
    ['Nightly backup', backup],
  ];
  let failed = 0;
  for (const [name, run] of checks) {
    let problem;
    try { problem = await run(); } catch (error) { problem = error instanceof Error ? error.name : 'error'; }
    if (problem) failed++;
    console.log(`${problem ? 'FAIL' : 'ok  '}  ${name}${problem ? `: ${problem}` : ''}`);
  }
  if (failed) { console.error(`${failed} check(s) failed.`); process.exitCode = 1; }
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
