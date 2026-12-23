param([switch]$PackageOnly, [string]$OutputDirectory)
$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
. ./scripts/Initialize-Rust.ps1
. ./scripts/Build-Checks.ps1
$version=(Get-Content src-tauri/tauri.conf.json -Raw|ConvertFrom-Json).version
$built=Join-Path $env:CARGO_TARGET_DIR 'x86_64-pc-windows-msvc/release/gta5rp-launcher.exe'
$receipt=Join-Path $env:CARGO_TARGET_DIR 'portable-inputs.json'
if(!$PackageOnly){
    npm.cmd run build
    if($LASTEXITCODE){throw 'Frontend build failed'}
    cargo build --locked --release --manifest-path src-tauri/Cargo.toml --target x86_64-pc-windows-msvc --bin gta5rp-launcher
    if($LASTEXITCODE){throw 'Cargo build failed'}
    if((Get-Item -LiteralPath $built).VersionInfo.ProductVersion -cne $version){throw 'Check launcher package version'}
    Get-PortableInputs $built $version | ConvertTo-Json | Set-Content -LiteralPath $receipt
}
$verified=Read-PortableInputs $built $version $receipt
if(!$OutputDirectory){ $OutputDirectory="out/v$version" }
$dir=New-Item -ItemType Directory -Force $OutputDirectory
$exe=Join-Path $dir.FullName 'GTA5RP-Launcher.exe'
Copy-Item -LiteralPath $built -Destination $exe
if((Get-FileHash -LiteralPath $exe).Hash -cne $verified.sha256){throw 'Packaged EXE changed'}
$info=Get-Item -LiteralPath $exe
if($info.VersionInfo.ProductVersion -cne $version){throw "Invalid version resource $($info.VersionInfo.ProductVersion)"}
$info | Select-Object FullName,Length
