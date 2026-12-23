#Requires -Version 7.2
# Extend the exact catalog used by Test-ReleaseUpgrade without re-signing old packages.
[CmdletBinding()]
param([Parameter(Mandatory)][ValidatePattern('^v\d+\.\d+\.\d+$')][string]$Tag)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$repo = 'poberezkij/gta5rp-launcher'
$file = 'GTA5RP-Launcher.exe'
$dir = Join-Path $root "out/$Tag"
. "$PSScriptRoot/Build-Checks.ps1"
$record = Get-Content "$dir/verified-build.json" -Raw | ConvertFrom-Json
$commit = git -C $root rev-parse --verify "refs/tags/$Tag^{commit}"
if ($LASTEXITCODE -or [version]$Tag.Substring(1) -lt [version]'0.9.20') { throw 'Expected a tagged release using the current key' }
Assert-VerifiedBuild $record $commit $Tag "$dir/$file"
$source = Get-Content "$root/src-tauri/src/updates.rs" -Raw
$utf8 = [Text.UTF8Encoding]::new($false, $true)
$algorithm = [Security.Cryptography.HashAlgorithmName]::SHA256
function Assert-Signature([string]$VersionTag, [string]$Message, [string]$Signature) {
    $constant = if ([version]$VersionTag.Substring(1) -lt [version]'0.9.20') { 'LEGACY_PUBLIC' } else { 'PUBLIC' }
    if ($source -cnotmatch "const $($constant):\s*&str\s*=\s*""([^""]+)""") { throw "Missing $constant" }
    $verifier = [Security.Cryptography.ECDsa]::Create()
    try {
        $n = 0
        $verifier.ImportSubjectPublicKeyInfo([Convert]::FromBase64String($Matches[1]), [ref]$n)
        if (!$verifier.VerifyData($utf8.GetBytes($Message), [Convert]::FromBase64String($Signature), $algorithm)) {
            throw "Invalid signature for $VersionTag"
        }
    } finally { $verifier.Dispose() }
}

$previous = $record.previous
$old = Read-ReleaseIndex "$root/out/$previous/index.json"
Assert-Signature $previous "$repo|index-v1|$($old.payload)" $old.signature
$history = $utf8.GetString([Convert]::FromBase64String($old.payload)) | ConvertFrom-Json -AsHashtable -NoEnumerate
if ($history[0].tag_name -cne $previous -or $history[0].assets[0].digest -cne "sha256:$($record.previousSha256.ToLowerInvariant())") {
    throw 'Previous signed catalog does not match the verified upgrade test'
}
$exe = Get-Item "$dir/$file"
$notes = Get-Content "$dir/release-notes.md" -Raw -Encoding utf8
$time = git -C $root log -1 --format=%cI "refs/tags/$Tag"
if ($LASTEXITCODE -or !$time -or 'v' + $exe.VersionInfo.ProductVersion.Split('+')[0] -cne $Tag) { throw "Invalid release $Tag" }
$current = [ordered]@{
    tag_name=$Tag; draft=$false; prerelease=$false
    published_at=([DateTimeOffset]::Parse($time)).UtcDateTime.ToString('yyyy-MM-ddTHH:mm:ssZ')
    body=$notes
    assets=@([ordered]@{digest="sha256:$($record.sha256.ToLowerInvariant())"; browser_download_url="https://github.com/$repo/releases/download/$Tag/$file"; size=$exe.Length})
}
$items = @($current) + @($history | Select-Object -First 29)
$last = $null
foreach ($item in $items) {
    $v = $item.tag_name
    $asset = $item.assets[0]
    if ($v -cnotmatch '^v\d+\.\d+\.\d+$' -or ($last -and [version]$v.Substring(1) -ge $last) -or
        $item.draft -ne $false -or $item.prerelease -ne $false -or $item.assets.Count -ne 1 -or
        $asset.browser_download_url -cne "https://github.com/$repo/releases/download/$v/$file" -or
        $asset.digest -cnotmatch '^sha256:[0-9a-f]{64}$' -or $asset.size -lt 1 -or $asset.size -gt 200000000 -or
        $item.body -cnotmatch '<!-- launcher-signature:([A-Za-z0-9+/=]+) -->') { throw "Invalid entry $v" }
    Assert-Signature $v "$repo|$v|$file|$($asset.digest)" $Matches[1]
    $last = [version]$v.Substring(1)
    if ($v -cne $Tag) { [void]$item.Remove('mirrored') }
}
$payload = [Convert]::ToBase64String($utf8.GetBytes((ConvertTo-Json -InputObject $items -Depth 6 -Compress)))
$message = "$repo|index-v1|$payload"
$key = [Security.Cryptography.CngKey]::Open('poberezkij.gta5rp-launcher.releases.v2')
$signer = [Security.Cryptography.ECDsaCng]::new($key)
try { $signature = [Convert]::ToBase64String($signer.SignData($utf8.GetBytes($message), $algorithm)) }
finally { $signer.Dispose(); $key.Dispose() }
Assert-Signature $Tag $message $signature
$envelope = @{ payload=$payload; signature=$signature } | ConvertTo-Json -Compress
if ($utf8.GetByteCount($envelope) -gt 1MB) { throw 'Release index exceeds 1 MiB' }
$stage = [IO.Directory]::CreateDirectory((Join-Path $root ('obj/catalog-' + [guid]::NewGuid().ToString('N'))))
[IO.File]::WriteAllText((Join-Path $stage.FullName 'index.json'), $envelope, $utf8)
$stage.FullName
