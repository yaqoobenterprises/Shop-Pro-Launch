param([Parameter(Mandatory=$true)][string]$ConfigurationPath)
$ErrorActionPreference='Stop'
$taskName='ShopPro-Verified-Encrypted-Backup'
if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) { throw 'This task already exists. Review its owner/configuration before replacing it.' }
$configuration=Get-Content -LiteralPath $ConfigurationPath -Raw | ConvertFrom-Json
$checkout=[IO.Path]::GetFullPath($configuration.CheckoutPath)
if ((& git -C $checkout rev-parse HEAD).Trim() -cne $configuration.ReviewedCommit) { throw 'Record the tested commit before installing the task.' }
if (& git -C $checkout status --porcelain --untracked-files=no) { throw 'Commit the reviewed implementation before installing the task.' }
$configurationFile=[IO.Path]::GetFullPath($ConfigurationPath)
if ($configurationFile.StartsWith($checkout+'\',[StringComparison]::OrdinalIgnoreCase)) { throw 'Keep private machine configuration outside the repository.' }
$launcher=Join-Path (Split-Path -Parent $configurationFile) 'run-backup-task.ps1'
if (Test-Path -LiteralPath $launcher) { throw 'An existing launcher will not be overwritten.' }
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'run-backup-task.ps1') -Destination $launcher
$shell=Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
if (!(Test-Path -LiteralPath $shell -PathType Leaf)) { throw 'The stable Windows PowerShell host is unavailable.' }
$arguments='-NoProfile -NonInteractive -WindowStyle Hidden -File "'+$launcher+'" -ConfigurationPath "'+$configurationFile+'"'
$action=New-ScheduledTaskAction -Execute $shell -Argument $arguments -WorkingDirectory $checkout
$trigger=New-ScheduledTaskTrigger -Daily -At '03:00'
$settings=New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 30) -RestartCount 2 -RestartInterval (New-TimeSpan -Minutes 15)
$principal=New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Description 'Read-only snapshot, age encryption, private upload/download and isolated restore. Requires this user, an available local identity, internet and AC power. No production writes.' | Out-Null
Write-Output 'Daily 03:00 local recovery task installed with catch-up/retries, no stored password and no elevated privileges. The laptop/user session must be available; independent freshness monitoring is still required.'
