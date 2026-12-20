param([Parameter(Mandatory)][string]$File, [switch]$Preview)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$exe = Get-Item -LiteralPath $File
$version = $exe.VersionInfo.ProductVersion.Split('+')[0]
$expected = (Get-Content -LiteralPath "$root/src-tauri/tauri.conf.json" -Raw | ConvertFrom-Json).version
$notes = (Get-Content -LiteralPath "$root/release-notes.md" -Raw -Encoding utf8).Trim()
if ($version -cne $expected -or !$notes.StartsWith("5RP Launcher $version · Неофициальный ")) {
    throw 'The launcher, configuration and release notes must use the same version'
}
$readme = (Get-Content -LiteralPath "$root/README.md" -Raw -Encoding utf8).Replace("`r",'')
$warning = [regex]::Match($readme, '(?m)^> \[!WARNING\]\n(?:>[^\n]*\n)+').Value.TrimEnd()
if (!$warning.Contains('https://gta5rp.com/download') -or !$warning.Contains('неофициальн')) {
    throw 'Missing release warning in README'
}
# Legacy clients stop rendering at the first HTML comment. GitHub renders the notice below it.
$digest = (Get-FileHash -LiteralPath $exe.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
$checksum = 'SHA-256 для `' + $exe.Name + '`' + [char]10 + [char]10 + '`' + $digest + '`'
$body = "$notes`n`n<!-- github-notice -->`n`n$warning`n`n$checksum"
if ($Preview) { return $body }
$signature = & "$root/Sign-Release.ps1" -File $exe.FullName
if ($signature -notmatch '^<!-- launcher-signature:[A-Za-z0-9+/=]+ -->$') { throw 'Missing release signature' }
"$body`n`n$signature"
