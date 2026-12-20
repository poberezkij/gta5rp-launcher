#requires -Version 7.0
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$paths = @(
    'Build.ps1', 'scripts/Initialize-Rust.ps1', 'release-notes.md', 'launcher.ico',
    'package.json', 'package-lock.json', 'tsconfig.json', 'vite.config.ts', 'src-tauri', 'src', 'ui'
)
$files = @(git -C $root -c core.quotepath=false ls-files -- $paths)
if ($LASTEXITCODE -or !$files.Count) { throw 'Cannot enumerate tracked build inputs' }
if ($files -match '(?i)^ui/fonts/(?!montserrat-(latin|cyrillic)-(500|700|900)\.woff2$)') {
    throw 'Unexpected font in the build tree'
}
foreach ($asset in 'logo','logo-light','letters','letters-light','star') {
    $file = "ui/$asset.svg"
    if ($file -notin $files -or !(Select-String -LiteralPath (Join-Path $root $file) -SimpleMatch '<title>5RP Launcher</title>' -Quiet)) {
        throw "Unexpected identity in $file"
    }
}
$stage = (New-Item -ItemType Directory -Path (Join-Path $root "obj/independent-$([guid]::NewGuid().ToString('N'))")).FullName
foreach ($file in $files) {
    $source = Get-Item -LiteralPath (Join-Path $root $file)
    if ($source.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Unexpected link at $file" }
    $target = Join-Path $stage $file
    [IO.Directory]::CreateDirectory((Split-Path $target)) | Out-Null
    Copy-Item -LiteralPath $source.FullName -Destination $target
}
$stage
