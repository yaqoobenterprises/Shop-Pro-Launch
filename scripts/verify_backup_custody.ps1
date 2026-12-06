param(
  [Parameter(Mandatory = $true)][string]$AgePath,
  [string]$IdentityPath = (Join-Path $env:LOCALAPPDATA 'Yaqoob-Enterprises-Recovery\shop-pro-backup-v2.key'),
  [string]$EncryptedCopyPath = 'D:\Yaqoob-Enterprises-Recovery\shop-pro-backup-v2.key.age'
)
$ErrorActionPreference = 'Stop'
$identity = (Resolve-Path -LiteralPath $IdentityPath).Path
$age = (Resolve-Path -LiteralPath $AgePath).Path
$publicKey = $identity + '.pub'
if (!(Test-Path -LiteralPath $publicKey -PathType Leaf)) { throw 'The matching public recipient is missing.' }
$workspace = Join-Path (Split-Path -Parent $identity) ('verify-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $workspace | Out-Null
$ownerSid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
& icacls.exe $workspace /inheritance:r /grant:r "*${ownerSid}:(OI)(CI)(F)" '*S-1-5-18:(OI)(CI)(F)' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Could not protect the temporary verification folder.' }
foreach ($rule in (Get-Acl -LiteralPath $workspace).GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])) {
  if ($rule.IdentityReference.Value -notin @($ownerSid, 'S-1-5-18')) {
    & icacls.exe $workspace /remove ('*' + $rule.IdentityReference.Value) | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Could not restrict verification-folder permissions.' }
  }
}
$rules = (Get-Acl -LiteralPath $workspace).GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])
if (@($rules | Where-Object { $_.IsInherited -or $_.IdentityReference.Value -notin @($ownerSid, 'S-1-5-18') -or $_.AccessControlType -ne 'Allow' }).Count) { throw 'Verification folder is not private.' }
$recovered = Join-Path $workspace 'recovered.key'
$challenge = Join-Path $workspace 'challenge.txt'
$ciphertext = Join-Path $workspace 'challenge.age'
$result = Join-Path $workspace 'challenge-restored.txt'
try {
  Write-Host 'SHOP PRO - PRIVATE RECOVERY KEY CHECK'
  Write-Host 'Do not share your phrase or key in chat. No production data is read here.'
  Write-Host '1 = Test the existing encrypted copy and its phrase.'
  Write-Host '2 = Create a separate encrypted copy with a new phrase; preserve the old copy.'
  $choice = Read-Host 'Choose 1 or 2 (anything else cancels)'
  if ($choice -eq '2') {
    $EncryptedCopyPath = Join-Path (Split-Path -Parent $EncryptedCopyPath) ('shop-pro-backup-v2-retained-' + [Guid]::NewGuid().ToString('N') + '.key.age')
    if (Test-Path -LiteralPath $EncryptedCopyPath) { throw 'The new destination already exists.' }
    Write-Host 'Choose a strong phrase and record it on paper or in your independent password manager.'
    Write-Host 'age will ask for the phrase and confirmation. The original key/copy will not change.'
    & $age --passphrase --output $EncryptedCopyPath $identity
    if ($LASTEXITCODE -ne 0) { throw 'Encrypted-copy creation did not complete.' }
  } elseif ($choice -ne '1') { throw 'Cancelled. Existing keys and copies were preserved.' }
  $EncryptedCopyPath = (Resolve-Path -LiteralPath $EncryptedCopyPath).Path
  Write-Host 'Now enter the saved phrase again to test the retained copy.'
  & $age --decrypt --output $recovered $EncryptedCopyPath
  if ($LASTEXITCODE -ne 0) { throw 'The retained copy could not be decrypted.' }
  if ((Get-FileHash -LiteralPath $identity).Hash -ne (Get-FileHash -LiteralPath $recovered).Hash) { throw 'The retained copy is not the expected recovery key.' }
  [IO.File]::WriteAllText($challenge, [Guid]::NewGuid().ToString('N'))
  & $age --recipients-file $publicKey --output $ciphertext $challenge
  if ($LASTEXITCODE -ne 0) { throw 'Public-recipient challenge failed.' }
  & $age --decrypt --identity $recovered --output $result $ciphertext
  if ($LASTEXITCODE -ne 0 -or (Get-FileHash -LiteralPath $challenge).Hash -ne (Get-FileHash -LiteralPath $result).Hash) { throw 'The recovered key did not decrypt its public-recipient challenge.' }
  $phraseSaved = (Read-Host 'Have you saved the phrase independently of this PC and encrypted copy? Type YES if done') -ceq 'YES'
  $independentCopy = (Read-Host 'Have you opened this encrypted copy from another device or independent storage? Type YES if verified') -ceq 'YES'
  $metadata = $identity + '.custody.json'
  if (Test-Path -LiteralPath $metadata) { Copy-Item -LiteralPath $metadata -Destination ($metadata + '.prior-' + [Guid]::NewGuid().ToString('N')) }
  @{
    state = 'LOCAL_KEY_RECOVERY_VERIFIED'; identity = $identity; encryptedCopy = $EncryptedCopyPath
    checkedAt = [DateTime]::UtcNow.ToString('o'); retainedCopyDecryptionVerified = $true
    publicRecipientChallengeVerified = $true; passphraseRecordedByOwner = $phraseSaved
    independentCopyAccessAttestedByOwner = $independentCopy; productionArchiveRestoreVerified = $false
  } | ConvertTo-Json | Set-Content -LiteralPath $metadata -Encoding utf8
  Write-Host 'PASS: the retained key decrypted correctly and matches its public encryption recipient.'
  Write-Host ('Encrypted copy: ' + $EncryptedCopyPath)
  Write-Host 'Production archive recovery is a separate test and remains pending.'
} catch {
  Write-Host ('NOT VERIFIED: ' + $_.Exception.Message)
} finally {
  foreach ($temporaryFile in @($recovered, $challenge, $ciphertext, $result)) {
    if (Test-Path -LiteralPath $temporaryFile) { Remove-Item -LiteralPath $temporaryFile -Force }
  }
  Remove-Item -LiteralPath $workspace
}
Read-Host 'Press Enter to close this private check'
