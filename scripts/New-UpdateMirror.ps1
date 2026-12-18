#Requires -Version 7.2
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidatePattern('^v\d+\.\d+\.\d+$')][string]$Tag,
    [ValidateRange(1,30)][int]$Keep = 3,
    [switch]$IndexOnly
)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$repo = 'poberezkij/gta5rp-launcher'
$file = 'GTA5RP-Launcher.exe'
$out = Join-Path $root 'out'
$versions = @(Get-ChildItem -LiteralPath $out -Directory |
    Where-Object { $_.Name -cmatch '^v\d+\.\d+\.\d+$' -and [version]$_.Name.Substring(1) -le [version]$Tag.Substring(1) -and
        (Test-Path -LiteralPath (Join-Path $_.FullName 'release-notes.md')) -and (Test-Path -LiteralPath (Join-Path $_.FullName $file)) } |
    Sort-Object { [version]$_.Name.Substring(1) } -Descending | Select-Object -First 30)
if (!$versions.Count -or $versions[0].Name -cne $Tag) {throw "Missing signed release $Tag"}
$stage = Join-Path $root ('obj/mirror-' + [guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($stage)
$utf8 = [Text.UTF8Encoding]::new($false)
$algorithm = [Security.Cryptography.HashAlgorithmName]::SHA256
$source = Get-Content -LiteralPath (Join-Path $root 'src-tauri/src/updates.rs') -Raw
if ($source -cnotmatch 'const PUBLIC:\s*&str\s*=\s*"([^"]+)"') { throw 'Missing launcher verification key' }
$public = [Security.Cryptography.ECDsa]::Create()
try {
    $read = 0
    $public.ImportSubjectPublicKeyInfo([Convert]::FromBase64String($Matches[1]), [ref]$read)
    $items = @(foreach ($v in $versions) {
        $name = $v.Name
        $exe = Get-Item -LiteralPath (Join-Path $v.FullName $file)
        $notes = Get-Content -LiteralPath (Join-Path $v.FullName 'release-notes.md') -Raw -Encoding utf8
        $mirrored = [array]::IndexOf($versions,$v) -lt $Keep
        if (!$mirrored -and !$notes.Contains('<!-- launcher-signature:')) {continue}
        if ('v' + $exe.VersionInfo.ProductVersion.Split('+')[0] -cne $name -or
            $notes -cnotmatch '<!-- launcher-signature:([A-Za-z0-9+/=]+) -->') {throw "Invalid release $name"}
        $signature = [Convert]::FromBase64String($Matches[1])
        $hash = (Get-FileHash -LiteralPath $exe.FullName).Hash.ToLowerInvariant()
        $message = $utf8.GetBytes("$repo|$name|$file|sha256:$hash")
        if (!$public.VerifyData($message, $signature, $algorithm)) {throw "Invalid signature for $name"}
        $time = git -C $root log -1 --format=%cI "refs/tags/$name"
        if ($LASTEXITCODE -or !$time) {throw "Missing Git tag $name"}
        if ($mirrored -and !$IndexOnly) {
            $dest = [IO.Directory]::CreateDirectory((Join-Path $stage $name))
            $copy = Join-Path $dest.FullName $file
            [IO.File]::Copy($exe.FullName, $copy)
            if ((Get-FileHash -LiteralPath $copy).Hash -ne $hash) {throw "Copy failed for $name"}
        }
        [ordered]@{
            tag_name=$name; draft=$false; prerelease=$false; mirrored=$mirrored
            published_at=([DateTimeOffset]::Parse($time)).UtcDateTime.ToString('yyyy-MM-ddTHH:mm:ssZ')
            body=$notes
            assets=@([ordered]@{digest="sha256:$hash"; browser_download_url="https://github.com/$repo/releases/download/$name/$file"; size=$exe.Length})
        }
    })
    $bytes = $utf8.GetBytes((ConvertTo-Json -InputObject $items -Depth 6 -Compress))
    $payload = [Convert]::ToBase64String($bytes)
    $signed = $utf8.GetBytes("$repo|index-v1|$payload")
    $key = [Security.Cryptography.CngKey]::Open('poberezkij.gta5rp-launcher.releases.v1')
    $signer = [Security.Cryptography.ECDsaCng]::new($key)
    try { $indexSignature = $signer.SignData($signed, $algorithm) }
    finally { $signer.Dispose(); $key.Dispose() }
    if (!$public.VerifyData($signed, $indexSignature, $algorithm)) {throw 'Signing key mismatch'}
    $envelope = @{ payload=$payload; signature=[Convert]::ToBase64String($indexSignature) } | ConvertTo-Json -Compress
    if ($utf8.GetByteCount($envelope) -gt 1MB) {throw 'Release index exceeds 1 MiB'}
    [IO.File]::WriteAllText((Join-Path $stage 'index.json'), $envelope, $utf8)
    Write-Output $stage
} finally { $public.Dispose() }
