#Requires -Version 7.2
# Default: create and verify a draft. -Publish makes the verified release public.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidatePattern('^v[0-9]+\.[0-9]+\.[0-9]+$')][string]$Tag,
    [switch]$Publish
)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$repo = 'poberezkij/gta5rp-launcher'
$api = "https://api.github.com/repos/$repo"
$dir = Join-Path $root "out/$Tag"
$exe = 'GTA5RP-Launcher.exe'
$version = $Tag.Substring(1)
. "$PSScriptRoot/Build-Checks.ps1"
$commit = git -C $root rev-parse --verify "refs/tags/$Tag^{commit}"
if ($LASTEXITCODE -or !$commit -or
    $commit -cne (Get-Content -LiteralPath "$dir/commit" -Raw).Trim()) {throw 'Check the tag and the build commit'}
# A publisher-only fix must not require changing an already pushed release tag.
git -C $root diff --quiet $commit HEAD -- . ':(exclude)scripts/New-UpdateMirror.ps1' ':(exclude)scripts/Publish-Release.ps1'
if ($LASTEXITCODE) { throw 'Release sources differ from the tagged commit' }
$null = Get-CleanReleaseCommit $root
$verified = Get-Content -LiteralPath "$dir/verified-build.json" -Raw | ConvertFrom-Json
Assert-VerifiedBuild $verified $commit $Tag "$dir/$exe"
$notes = (Get-Content -LiteralPath "$dir/release-notes.md" -Raw -Encoding utf8).TrimEnd()
$preview = & "$PSScriptRoot/New-ReleaseBody.ps1" -File "$dir/$exe" -Preview
if (!$notes.Replace("`r",'').StartsWith($preview.Replace("`r",'') + "`n`n<!-- launcher-signature:")) {
    throw 'Recreate the signed release notes for this build'
}

# Reuse the exact signed envelope in a resumed draft. ECDSA signatures can differ for equal payloads.
$stage = & "$PSScriptRoot/New-UpdateMirror.ps1" -Tag $Tag -IndexOnly
$index = Join-Path $dir index.json
if (Test-Path -LiteralPath $index) {
    $expected = Get-Content -LiteralPath "$stage/index.json" -Raw | ConvertFrom-Json
    $saved = Get-Content -LiteralPath $index -Raw | ConvertFrom-Json
    $source = Get-Content -LiteralPath "$root/src-tauri/src/updates.rs" -Raw
    if ($saved.payload -cne $expected.payload -or $source -cnotmatch 'const PUBLIC:\s*&str\s*=\s*"([^"]+)"') {
        throw 'Staged index differs from current release data'
    }
    $verifier = [Security.Cryptography.ECDsa]::Create()
    try {
        $n = 0
        $verifier.ImportSubjectPublicKeyInfo([Convert]::FromBase64String($Matches[1]), [ref]$n)
        $data = [Text.Encoding]::UTF8.GetBytes("$repo|index-v1|$($saved.payload)")
        if (!$verifier.VerifyData($data, [Convert]::FromBase64String($saved.signature), [Security.Cryptography.HashAlgorithmName]::SHA256)) {
            throw 'Saved index signature rejected'
        }
    } finally { $verifier.Dispose() }
} else {
    Copy-Item -LiteralPath "$stage/index.json" -Destination $index
}

function Get-ReleaseHeaders {
    $token = $env:GH_TOKEN
    if (!$token) { $token = $env:GITHUB_TOKEN }
    if (!$token) {
        $credential = "protocol=https`nhost=github.com`npath=$repo.git`n`n" | git credential fill
        $password = $credential | Where-Object { $_.StartsWith('password=') } | Select-Object -First 1
        if (!$password) { throw 'GitHub credentials not available' }
        $token = $password.Substring(9)
    }
    @{Authorization="Bearer $token"; Accept='application/vnd.github+json'; 'User-Agent'='launcher-release'}
}
$headers = Get-ReleaseHeaders
function Invoke-ReleaseApi([string]$Path, [string]$Method='Get', [hashtable]$Data) {
    $options = @{ Uri="$api/$Path"; Method=$Method; Headers=$headers; MaximumRedirection=0; TimeoutSec=40 }
    if ($Data) {
        $options.Body = [Text.Encoding]::UTF8.GetBytes(($Data | ConvertTo-Json))
        $options.ContentType = 'application/json; charset=utf-8'
    }
    Invoke-RestMethod @options
}
function Assert-ReleaseAsset($Release,[string]$Name) {
    $assets = @($Release.assets | Where-Object name -CEQ $Name)
    $local = Get-Item -LiteralPath "$dir/$Name"
    $sha = (Get-FileHash -LiteralPath $local.FullName).Hash.ToLowerInvariant()
    $prefix = "https://github.com/$repo/releases/download/"
    $url = $assets[0].browser_download_url
    # GitHub gives drafts temporary URLs until the release becomes public.
    $draftUrl = $Release.draft -and $url -cmatch ('^' + [regex]::Escape($prefix) + 'untagged-[a-f0-9]+/' + [regex]::Escape($Name) + '$')
    if ($assets.Count -ne 1 -or $assets[0].state -cne 'uploaded' -or $assets[0].size -ne $local.Length -or
        $assets[0].digest -cne "sha256:$sha" -or (!$draftUrl -and $url -cne "$prefix$Tag/$Name")) {
        throw "GitHub asset verification failed for $Name"
    }
    Write-Host "$Name verified $sha"
}
function Assert-Release($Release) {
    if ($Release.tag_name -cne $Tag -or $Release.prerelease -or
        $Release.body.Replace("`r",'').TrimEnd() -cne $notes.Replace("`r",'') -or $Release.assets.Count -ne 2) {
        throw 'Release metadata mismatch'
    }
    foreach ($name in $exe,'index.json') { Assert-ReleaseAsset $Release $name }
}
function Assert-ReleaseBase($Latest) {
    $previous = Invoke-ReleaseApi "commits/$($verified.previous)"
    Assert-PublishedPredecessor $verified $Latest $previous.sha
}
if ((Invoke-ReleaseApi "commits/$Tag").sha -cne $commit) { throw 'Push the matching tag first' }
$latest = Invoke-ReleaseApi 'releases/latest'
if ([version]$latest.tag_name.Substring(1) -gt [version]$version) { throw 'Refusing to publish an older version' }
$release = Invoke-ReleaseApi 'releases?per_page=30' | ForEach-Object { $_ } | Where-Object tag_name -CEQ $Tag | Select-Object -First 1
if (!$release -or $release.draft) { Assert-ReleaseBase $latest }
if (!$release) {
    $release = Invoke-ReleaseApi 'releases' Post @{
        tag_name=$Tag; target_commitish=$commit; name="5RP Launcher $version · Неофициальный"; body=$notes; draft=$true; prerelease=$false
    }
}
$id = [long]$release.id
if ($release.draft) {
    if ($release.body.Replace("`r",'').TrimEnd() -cne $notes.Replace("`r",'') -or $release.prerelease) { throw 'Unexpected draft' }
    foreach ($name in $exe,'index.json') {
        if ($release.assets.name -ccontains $name) { Assert-ReleaseAsset $release $name; continue }
        $upload = "https://uploads.github.com/repos/$repo/releases/$id/assets?name=$name"
        $type = if ($name -eq $exe) {'application/octet-stream'} else {'application/json'}
        $null = Invoke-RestMethod $upload -Method Post -InFile "$dir/$name" -Headers $headers -ContentType $type -MaximumRedirection 0 -TimeoutSec 360
    }
    $release = Invoke-ReleaseApi "releases/$id"
    if (!$release.draft) { throw 'Draft changed externally' }
    Assert-Release $release
    if (!$Publish) { Write-Host "Verified GitHub draft $id"; return }
    $path = "actions/workflows/windows.yml/runs?branch=main&event=push&head_sha=$commit&per_page=1"
    try { $runs = Invoke-ReleaseApi $path }
    catch {
        if ([int]$_.Exception.Response.StatusCode -notin 403,404) { throw }
        # A fine-grained publisher credential may have only contents:write.
        $runs = Invoke-RestMethod "$api/$path" -MaximumRedirection 0 -TimeoutSec 40
    }
    Assert-WindowsRun ($runs.workflow_runs | Select-Object -First 1) $commit
    # A different version may have been published while CI was running.
    Assert-ReleaseBase (Invoke-ReleaseApi 'releases/latest')
    $release = Invoke-ReleaseApi "releases/$id" Patch @{draft=$false; prerelease=$false; make_latest='true'}
}
if ($release.draft -or (Invoke-ReleaseApi 'releases/latest').tag_name -cne $Tag) {throw 'Check the current GitHub release'}
Assert-Release $release
Write-Host "Published $($release.html_url)"
# The VPS reads public releases. It never receives GitHub credentials.
$mirror = 'https://5rphub.ru/launcher/v1'
$expectedIndex = (Get-FileHash -LiteralPath $index).Hash
$deadline = [DateTime]::UtcNow.AddMinutes(6)
do {
    try {
        $url = "$mirror/index.json"
        $check = Join-Path $stage 'public-index.json'
        Invoke-WebRequest $url -OutFile $check -MaximumRedirection 0 -TimeoutSec 12
        if ((Get-FileHash -LiteralPath $check).Hash -eq $expectedIndex) {
            $sha = (Get-FileHash -LiteralPath "$dir/$exe").Hash
            foreach ($path in "$Tag/$exe",$exe) {
                $download = Join-Path $stage 'mirror-check.tmp'
                Invoke-WebRequest "$mirror/$path" -OutFile $download -MaximumRedirection 0 -TimeoutSec 150
                if ((Get-FileHash -LiteralPath $download).Hash -ne $sha) { throw "Mirror EXE mismatch for $path" }
                Remove-Item -LiteralPath $download
            }
            Write-Host "Mirror verified for $Tag including homepage download"
            return
        }
    } catch { Write-Warning $_.Exception.Message }
    Start-Sleep -Seconds 10
} while ([DateTime]::UtcNow -lt $deadline)
throw "GitHub published $Tag. Mirror not confirmed. Check launcher-mirror.service before repeating."
