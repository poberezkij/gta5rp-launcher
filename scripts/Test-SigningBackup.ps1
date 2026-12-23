#Requires -Version 7.2
# Read public metadata only. Never open a key, certificate store or backup file.
[CmdletBinding(DefaultParameterSetName = 'Inspect')]
param(
    [Parameter(ParameterSetName = 'Inspect')]
    [ValidatePattern('\A[0-9a-fA-F]{64}\z')][string]$PublicKeySha256,
    [Parameter(ParameterSetName = 'Inspect')]
    [ValidateRange(0, 15)][int]$ExportPolicy,
    [Parameter(ParameterSetName = 'Test', Mandatory)][switch]$SelfTest
)
$ErrorActionPreference = 'Stop'
$source = Get-Content -LiteralPath "$PSScriptRoot/../src-tauri/src/updates.rs" -Raw -Encoding utf8
$pins = [regex]::Matches($source, '(?m)^const PUBLIC:\s*&str\s*=\s*"([A-Za-z0-9+/=]+)";\r?$')
if ($pins.Count -ne 1) { throw 'Ожидался один PUBLIC в updates.rs' }
$der = [Convert]::FromBase64String($pins[0].Groups[1].Value)
$pin = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($der))

if ($SelfTest) {
    $unknown = & $PSCommandPath
    $allowed = & $PSCommandPath -PublicKeySha256 $pin.ToLowerInvariant() -ExportPolicy 1
    $denied = & $PSCommandPath -PublicKeySha256 $pin -ExportPolicy 0
    $archive = & $PSCommandPath -PublicKeySha256 $pin -ExportPolicy 4
    $rejected = $false
    try { & $PSCommandPath -PublicKeySha256 ('0' * 64) | Out-Null }
    catch { $rejected = $_.Exception.Message -eq 'Отпечаток не совпадает с PUBLIC' }
    if (!$rejected -or $null -ne $unknown.PublicKeyMatches -or $null -ne $unknown.AllowExportFlag -or
        !$allowed.PublicKeyMatches -or !$allowed.AllowExportFlag -or $allowed.BackupVerified -or
        $false -ne $denied.AllowExportFlag -or $false -ne $archive.AllowExportFlag) {
        throw 'Ошибка проверки публичных метаданных'
    }
    return 'Проверка на тестовых данных пройдена. Восстановление ключа не проверялось.'
}

if ($PublicKeySha256 -and $pin -ine $PublicKeySha256) { throw 'Отпечаток не совпадает с PUBLIC' }
[pscustomobject]@{
    PinnedSpkiSha256 = $pin
    PublicKeyMatches = if ($PublicKeySha256) { $true }
    AllowExportFlag = if ($PSBoundParameters.ContainsKey('ExportPolicy')) {
        ($ExportPolicy -band [int][Security.Cryptography.CngExportPolicies]::AllowExport) -ne 0
    }
    BackupVerified = $false
}
