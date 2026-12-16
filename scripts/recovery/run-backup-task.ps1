param([Parameter(Mandatory=$true)][string]$ConfigurationPath)
$ErrorActionPreference='Stop'
try {
  $configuration=Get-Content -LiteralPath $ConfigurationPath -Raw | ConvertFrom-Json
  $checkout=[IO.Path]::GetFullPath($configuration.CheckoutPath)
  $actualCommit=(& git -C $checkout rev-parse HEAD).Trim()
  if ($LASTEXITCODE -ne 0 -or $actualCommit -cne $configuration.ReviewedCommit) { throw 'Backup checkout differs from the reviewed commit.' }
  $changes=& git -C $checkout status --porcelain --untracked-files=no
  if ($LASTEXITCODE -ne 0 -or $changes) { throw 'Tracked backup code has local modifications; review before running.' }
  foreach ($path in @($configuration.EnvironmentFile,$configuration.DatabaseCaFile,$configuration.IdentityFile,$configuration.RecipientFile)) {
    if (!(Test-Path -LiteralPath $path -PathType Leaf)) { throw 'A private recovery input is unavailable.' }
  }
  $env:PATH=$configuration.NodeDirectory+';'+$configuration.PgDirectory+';'+$configuration.AgeDirectory+';'+$env:PATH
  $env:BACKUP_ENV_FILE=$configuration.EnvironmentFile
  $env:BACKUP_DATABASE_CA_FILE=$configuration.DatabaseCaFile
  $env:BACKUP_REPOSITORY=$configuration.Repository
  $env:BACKUP_AGE_IDENTITY=$configuration.IdentityFile
  $env:BACKUP_AGE_RECIPIENT=(Get-Content -LiteralPath $configuration.RecipientFile -Raw).Trim()
  Push-Location -LiteralPath $checkout
  try {
    # The Node entrypoint logs phases only, never database/credential diagnostics.
    & node scripts/recovery/run-local-backup.mjs >> $configuration.LogFile 2>&1
    if ($LASTEXITCODE -ne 0) { throw 'Encrypted backup or isolated restore failed. Freshness was not advanced.' }
  } finally { Pop-Location }
} catch {
  Write-Error 'Scheduled Shop Pro recovery failed. Inspect private configuration/task result; never publish keys, dumps or business data.'
  exit 1
}
