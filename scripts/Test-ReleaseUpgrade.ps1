#Requires -Version 7.2
param(
    [Parameter(Mandatory)][ValidatePattern('^\d+\.\d+\.\d+$')][string]$PreviousVersion,
    [switch]$Fetch,
    [switch]$PassThru
)
$ErrorActionPreference = 'Stop'
Push-Location (Split-Path $PSScriptRoot)
$oldPath = $env:PATH
$oldIndex = $env:GTA5RP_TEST_INDEX
$oldPrevious = $env:GTA5RP_TEST_PREVIOUS
$scratch = $indexLock = $exeLock = $null
try {
    . ./scripts/Initialize-Rust.ps1
    $env:PATH = "$env:CARGO_TARGET_DIR\release;$env:PATH"
    $tag = "v$PreviousVersion"
    $dir = Join-Path $PWD "out/$tag"
    if ($Fetch) {
        . ./scripts/Release-Download.ps1
        $scratch = New-Item -ItemType Directory -Path "obj/upgrade-$([guid]::NewGuid().ToString('N'))"
        $dir = $scratch.FullName
        Save-PreviousReleaseFiles $tag $dir
    }
    $env:GTA5RP_TEST_PREVIOUS = (Get-Item -LiteralPath "$dir/GTA5RP-Launcher.exe").FullName
    $env:GTA5RP_TEST_INDEX = (Get-Item -LiteralPath "$dir/index.json").FullName
    $indexLock = [IO.File]::OpenRead($env:GTA5RP_TEST_INDEX)
    $exeLock = [IO.File]::OpenRead($env:GTA5RP_TEST_PREVIOUS)
    if (!$indexLock.Length -or $indexLock.Length -gt 1MB) { throw 'Invalid previous signed index length' }
    if (!$exeLock.Length -or $exeLock.Length -gt 200000000) { throw 'Invalid previous EXE length' }
    # The Rust test checks the signed index and previous EXE before the isolated installer test.
    $output = cargo test --manifest-path src-tauri/Cargo.toml --release --locked restore_real_backup_offline -- --ignored --color never
    $output | Write-Host
    if ($LASTEXITCODE -or !($output -match '^test result: ok\. 1 passed;')) { throw 'Real offline rollback failed or skipped' }
    $exe = Get-Item -LiteralPath $env:GTA5RP_TEST_PREVIOUS
    if ($exe.VersionInfo.ProductVersion.Split('+')[0] -cne $PreviousVersion) { throw 'Previous installer version differs from requested tag' }
    Write-Host "Verified offline rollback to $tag"
    pwsh -NoProfile -File ./scripts/Test-Install.ps1 -PreviousVersion $PreviousVersion -PreviousFile $exe.FullName | Write-Host
    if ($LASTEXITCODE) { throw 'Real installer upgrade failed' }
    ./scripts/Test-UpdateHandshake.ps1 | Write-Host
    if ($PassThru) { (Get-FileHash -InputStream $exeLock -Algorithm SHA256).Hash }
} finally {
    if ($exeLock) { $exeLock.Dispose() }
    if ($indexLock) { $indexLock.Dispose() }
    $env:GTA5RP_TEST_PREVIOUS = $oldPrevious
    $env:GTA5RP_TEST_INDEX = $oldIndex
    $env:PATH = $oldPath
    Pop-Location
    if ($scratch) {
        foreach ($asset in 'index.json','GTA5RP-Launcher.exe') {
            $path = Join-Path $scratch.FullName $asset
            if (Test-Path -LiteralPath $path -PathType Leaf) { Remove-Item -LiteralPath $path }
        }
        [IO.Directory]::Delete($scratch.FullName, $false)
    }
}
