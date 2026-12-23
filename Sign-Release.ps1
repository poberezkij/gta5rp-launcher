param([Parameter(Mandatory)][string]$File)
$ErrorActionPreference = 'Stop'
$exe = Get-Item -LiteralPath $File
if ($exe.Name -cne 'GTA5RP-Launcher.exe') { throw 'Unexpected asset name' }
$version = $exe.VersionInfo.ProductVersion.Split('+')[0]
if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'Expected a stable version' }
$hash = (Get-FileHash -LiteralPath $exe.FullName).Hash.ToLowerInvariant()
$data = "poberezkij/gta5rp-launcher|v$version|GTA5RP-Launcher.exe|sha256:$hash"
if ([version]$version -lt [version]'0.9.20') { throw 'Refusing to sign a legacy version with the current key' }
$key = [Security.Cryptography.CngKey]::Open('poberezkij.gta5rp-launcher.releases.v2')
$signer = [Security.Cryptography.ECDsaCng]::new($key)
try {
    $signature = $signer.SignData([Text.Encoding]::UTF8.GetBytes($data), [Security.Cryptography.HashAlgorithmName]::SHA256)
    "<!-- launcher-signature:$([Convert]::ToBase64String($signature)) -->"
} finally { $signer.Dispose(); $key.Dispose() }
