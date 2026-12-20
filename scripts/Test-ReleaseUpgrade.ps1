#Requires -Version 7.2
param(
    [Parameter(Mandatory)][ValidatePattern('^\d+\.\d+\.\d+$')][string]$PreviousVersion,
    [switch]$Fetch
)
$ErrorActionPreference = 'Stop'
Push-Location (Split-Path $PSScriptRoot)
$oldPath = $env:PATH
$oldIndex = $env:GTA5RP_TEST_INDEX
$oldPrevious = $env:GTA5RP_TEST_PREVIOUS
try {
    . ./scripts/Initialize-Rust.ps1
    $env:PATH = "$env:CARGO_TARGET_DIR\release;$env:PATH"
    $tag = "v$PreviousVersion"
    $dir = Join-Path $PWD "out/$tag"
    if ($Fetch) {
        if (Test-Path -LiteralPath $dir) { throw "Refusing to overwrite an existing $tag directory" }
        $null = New-Item -ItemType Directory -Path $dir
        foreach ($asset in 'index.json','GTA5RP-Launcher.exe') {
            $url = "https://github.com/poberezkij/gta5rp-launcher/releases/download/$tag/$asset"
            Invoke-WebRequest -Uri $url -OutFile "$dir/$asset" -TimeoutSec 120
        }
    }
    $env:GTA5RP_TEST_PREVIOUS = (Get-Item -LiteralPath "$dir/GTA5RP-Launcher.exe").FullName
    $env:GTA5RP_TEST_INDEX = (Get-Item -LiteralPath "$dir/index.json").FullName
    # The Rust test checks the signed index and previous EXE before the isolated installer test.
    $output = cargo test --manifest-path src-tauri/Cargo.toml --release --locked restore_real_backup_offline -- --ignored --color never
    $output | Write-Host
    if ($LASTEXITCODE -or !($output -match '^test result: ok\. 1 passed;')) { throw 'Real offline rollback failed or skipped' }
    $exe = Get-Item -LiteralPath $env:GTA5RP_TEST_PREVIOUS
    if ($exe.VersionInfo.ProductVersion.Split('+')[0] -cne $PreviousVersion) { throw 'Previous installer version differs from requested tag' }
    Write-Host "Verified offline rollback to $tag"
    pwsh -NoProfile -File ./scripts/Test-Install.ps1 -PreviousVersion $PreviousVersion
    if ($LASTEXITCODE) { throw 'Real installer upgrade failed' }
    ./scripts/Test-UpdateHandshake.ps1
} finally {
    $env:GTA5RP_TEST_PREVIOUS = $oldPrevious
    $env:GTA5RP_TEST_INDEX = $oldIndex
    $env:PATH = $oldPath
    Pop-Location
}
