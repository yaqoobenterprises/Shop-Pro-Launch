param([Parameter(Mandatory=$true)][string]$ConfigurationPath)
$ErrorActionPreference='Stop'
$stage='configuration'
$temporaryIdentity=$null
try {
  $configuration=Get-Content -LiteralPath $ConfigurationPath -Raw | ConvertFrom-Json
  $stage='reviewed checkout'
  $checkout=[IO.Path]::GetFullPath($configuration.CheckoutPath)
  $actualCommit=(& git -C $checkout rev-parse HEAD).Trim()
  if ($LASTEXITCODE -ne 0 -or $actualCommit -cne $configuration.ReviewedCommit) { throw 'Backup checkout differs from the reviewed commit.' }
  $changes=& git -C $checkout status --porcelain --untracked-files=no
  if ($LASTEXITCODE -ne 0 -or $changes) { throw 'Tracked backup code has local modifications; review before running.' }
  $stage='private input availability'
  foreach ($path in @($configuration.EnvironmentFile,$configuration.DatabaseCaFile,$configuration.RecipientFile)) {
    if (!(Test-Path -LiteralPath $path -PathType Leaf)) { throw 'A private recovery input is unavailable.' }
  }
  $identityPath=$configuration.IdentityFile
  if ($configuration.ProtectedIdentityFile) {
    $stage='local protected identity'
    Add-Type -AssemblyName System.Security
    $entropy=[Text.Encoding]::UTF8.GetBytes('Shop-Pro-Launch/zero-budget-recovery')
    $identityBytes=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($configuration.ProtectedIdentityFile),$entropy,[Security.Cryptography.DataProtectionScope]::CurrentUser)
    try {
      $privateDirectory=[IO.Path]::GetFullPath((Split-Path -Parent $ConfigurationPath))
      $userPrivateRoot=[Environment]::GetFolderPath('LocalApplicationData')
      if (!$privateDirectory.StartsWith($userPrivateRoot+'\',[StringComparison]::OrdinalIgnoreCase)) { throw 'Temporary identities require a user-private application directory.' }
      $temporaryIdentity=Join-Path $privateDirectory ('temporary-identity-'+[Guid]::NewGuid().ToString('N')+'.key')
      [IO.File]::WriteAllBytes($temporaryIdentity,$identityBytes)
      $identityPath=$temporaryIdentity
    } finally { [Array]::Clear($identityBytes,0,$identityBytes.Length) }
  }
  if (!(Test-Path -LiteralPath $identityPath -PathType Leaf)) { throw 'The private recovery identity is unavailable.' }
  $stage='tool environment'
  $env:PATH=$configuration.NodeDirectory+';'+$configuration.PgDirectory+';'+$configuration.AgeDirectory+';'+$env:PATH
  $env:BACKUP_ENV_FILE=$configuration.EnvironmentFile
  $env:BACKUP_DATABASE_CA_FILE=$configuration.DatabaseCaFile
  $env:BACKUP_REPOSITORY=$configuration.Repository
  $env:BACKUP_AGE_IDENTITY=$identityPath
  $env:BACKUP_AGE_RECIPIENT=(Get-Content -LiteralPath $configuration.RecipientFile -Raw).Trim()
  Push-Location -LiteralPath $checkout
  try {
    $stage='encrypted snapshot and restore'
    # The Node entrypoint logs phases only, never database/credential diagnostics.
    & node scripts/recovery/run-local-backup.mjs >> $configuration.LogFile 2>&1
    if ($LASTEXITCODE -ne 0) { throw 'Encrypted backup or isolated restore failed. Freshness was not advanced.' }
  } finally { Pop-Location }
} catch {
  if ($configuration.LogFile) { Add-Content -LiteralPath $configuration.LogFile -Value ("Scheduled recovery failed during "+$stage+"; exception type "+$_.Exception.GetType().Name+". No sensitive diagnostics logged.") }
  Write-Error 'Scheduled Shop Pro recovery failed. Inspect private configuration/task result; never publish keys, dumps or business data.'
  exit 1
} finally { if ($temporaryIdentity) { [IO.File]::Delete($temporaryIdentity) } }
