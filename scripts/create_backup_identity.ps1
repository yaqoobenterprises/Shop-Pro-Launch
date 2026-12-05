param([string]$IdentityPath = (Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Yaqoob-Enterprises-Recovery\shop-pro-backup.key'))
$ErrorActionPreference = 'Stop'
$resolvedIdentity = [IO.Path]::GetFullPath($IdentityPath)
$repositoryRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
if ($resolvedIdentity.StartsWith($repositoryRoot + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) { throw 'Keep the private recovery key outside the Git repository.' }
if ((Test-Path -LiteralPath $resolvedIdentity) -or (Test-Path -LiteralPath ($resolvedIdentity + '.pub'))) { throw 'A key already exists at this path. It will not be overwritten.' }
$parentDirectory = Split-Path -Parent $resolvedIdentity
New-Item -ItemType Directory -Path $parentDirectory -Force | Out-Null
$startInfo = [Diagnostics.ProcessStartInfo]::new((Get-Command ssh-keygen -ErrorAction Stop).Source)
$startInfo.UseShellExecute = $false
$startInfo.CreateNoWindow = $true
foreach ($argument in @('-q','-t','ed25519','-N','','-C','Yaqoob Enterprises backup decryption only','-f',$resolvedIdentity)) { $startInfo.ArgumentList.Add($argument) }
$keyProcess = [Diagnostics.Process]::Start($startInfo)
$keyProcess.WaitForExit()
if ($keyProcess.ExitCode -ne 0) { throw 'Recovery identity creation failed.' }
$ownerSid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
# icacls changes the DACL without requesting privileged SACL access.
& icacls.exe $resolvedIdentity /inheritance:r /grant:r "*${ownerSid}:(F)" '*S-1-5-18:(F)' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Could not restrict the recovery identity ACL.' }
foreach ($rule in (Get-Acl -LiteralPath $resolvedIdentity).GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])) {
  if ($rule.IdentityReference.Value -notin @($ownerSid,'S-1-5-18')) {
    & icacls.exe $resolvedIdentity /remove ('*' + $rule.IdentityReference.Value) | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Could not remove an additional identity ACL entry.' }
  }
}
$rules = (Get-Acl -LiteralPath $resolvedIdentity).GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])
if (@($rules | Where-Object { $_.IsInherited -or $_.IdentityReference.Value -notin @($ownerSid,'S-1-5-18') -or $_.AccessControlType -ne 'Allow' }).Count) { throw 'Recovery identity ACL verification failed.' }
Write-Output "Private recovery identity: $resolvedIdentity"
Write-Output 'Store it in independent private custody before enabling backups. Never put it in GitHub or the backup repository.'
Write-Output 'Public encryption recipient (safe for the GitHub variable BACKUP_AGE_RECIPIENT):'
Get-Content -LiteralPath ($resolvedIdentity + '.pub')
