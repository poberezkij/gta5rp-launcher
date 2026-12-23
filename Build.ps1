param([switch]$PackageOnly, [string]$OutputDirectory)
$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
. ./scripts/Initialize-Rust.ps1
. ./scripts/Build-Checks.ps1
$version=(Get-Content src-tauri/tauri.conf.json -Raw|ConvertFrom-Json).version
$release="$env:CARGO_TARGET_DIR\release"
$receipt="$env:CARGO_TARGET_DIR\portable-inputs.json"
if(!$PackageOnly){
    npm.cmd run build
    if($LASTEXITCODE){throw 'Frontend build failed'}
    $metadata = cargo metadata --format-version 1 --no-deps --locked --manifest-path src-tauri/Cargo.toml | ConvertFrom-Json
    if ($LASTEXITCODE) { throw 'Cannot identify launcher package' }
    $package = $metadata.packages | Where-Object name -CEQ 'gta5rp-launcher'
    if (!$package.id -or $package.version -cne $version) { throw 'Check launcher package version' }
    $events = cargo build --locked --release --manifest-path src-tauri/Cargo.toml --message-format=json-render-diagnostics |
        Where-Object { $_.Contains('build-script-executed') } | ConvertFrom-Json
    if($LASTEXITCODE){throw 'Cargo build failed'}
    $resource = Get-LauncherResource $events $package.id
    $artifacts = Get-PortableInputs $release $version $resource
    $artifacts | ConvertTo-Json | Set-Content -LiteralPath $receipt
}else{
    $artifacts = Read-PortableInputs $release $version $receipt
}
$env:CORE_DLL="$release\orbit_core.dll"
Assert-StableLinkTime $env:CORE_DLL
$env:LOADER_DLL="$release\WebView2Loader.dll"
$env:RUNTIME_ID=$artifacts.coreHash.Substring(0,24)+$artifacts.loaderHash.Substring(0,12)
if(!$OutputDirectory){ $OutputDirectory="out/v$version" }
$dir=New-Item -ItemType Directory -Force $OutputDirectory
$exe=Join-Path $dir.FullName 'GTA5RP-Launcher.exe'
# Tauri supplies the common-controls v6 manifest. Avoid a second MinGW manifest.
$linkOptions=@('-C','link-arg=-Wl,--no-insert-timestamp')
$specs=gcc -dumpspecs
$end=$specs[[array]::IndexOf($specs,'*endfile:')+1]
$manifest='%{!shared:%:if-exists(default-manifest.o%s)}'
if($end.Contains($manifest)){
    $file="$env:CARGO_TARGET_DIR\portable.specs"
    [IO.File]::WriteAllText($file,"*endfile:`n"+$end.Replace($manifest,'')+"`n`n")
    $linkOptions+=@('-C',"link-arg=-specs=$file")
}
rustc --edition 2021 -C opt-level=s -C strip=symbols @linkOptions -C "link-arg=$($artifacts.resource)" src-tauri/portable.rs -o $exe
if($LASTEXITCODE){throw 'Portable build failed'}
Assert-StableLinkTime $exe
$info=Get-Item $exe
if($info.VersionInfo.ProductVersion -ne $version){throw "Invalid version resource $($info.VersionInfo.ProductVersion)"}
$info | Select-Object FullName,Length
