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
$currentIdentity = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$access = Get-Acl -LiteralPath $resolvedIdentity
$access.SetAccessRuleProtection($true, $false)
$access.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($currentIdentity, 'FullControl', 'Allow'))
$access.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new('NT AUTHORITY\SYSTEM', 'FullControl', 'Allow'))
Set-Acl -LiteralPath $resolvedIdentity -AclObject $access
Write-Output "Private recovery identity: $resolvedIdentity"
Write-Output 'Store it in independent private custody before enabling backups. Never put it in GitHub or the backup repository.'
Write-Output 'Public encryption recipient (safe for the GitHub variable BACKUP_AGE_RECIPIENT):'
Get-Content -LiteralPath ($resolvedIdentity + '.pub')
