param([switch]$PackageOnly)
$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
if(Test-Path obj/cargo/bin/cargo.exe){
    $env:RUSTUP_HOME="$PWD\obj\rustup"
    $env:CARGO_HOME="$PWD\obj\cargo"
    $env:PATH="$env:CARGO_HOME\bin;$PWD\obj\mingw\bin;$env:PATH"
}
$env:CARGO_TARGET_DIR="$PWD\obj\target"
$version=(Get-Content src-tauri/tauri.conf.json -Raw|ConvertFrom-Json).version
if(!$PackageOnly){
    cargo build --locked --release --manifest-path src-tauri/Cargo.toml
    if($LASTEXITCODE){throw 'Cargo build failed'}
}
$release="$env:CARGO_TARGET_DIR\release"
$env:CORE_DLL="$release\orbit_core.dll"
$env:LOADER_DLL="$release\WebView2Loader.dll"
$env:RUNTIME_ID=(Get-FileHash $env:CORE_DLL).Hash.Substring(0,24)+(Get-FileHash $env:LOADER_DLL).Hash.Substring(0,12)
$resources=Get-ChildItem "$release\build\gta5rp-launcher*\*\out\libresource.a","$release\build\gta5rp-launcher*\out\libresource.a" -ErrorAction SilentlyContinue|Sort-Object LastWriteTime -Descending|Select-Object -First 1
if(!$resources){throw 'Windows application resources not found'}
$dir=New-Item -ItemType Directory -Force "out/v$version"
$exe=Join-Path $dir.FullName 'GTA5RP-Launcher.exe'
# Tauri supplies the common-controls v6 manifest. Avoid a second MinGW manifest.
$linkOptions=@()
$specs=gcc -dumpspecs
$end=$specs[[array]::IndexOf($specs,'*endfile:')+1]
$manifest='%{!shared:%:if-exists(default-manifest.o%s)}'
if($end.Contains($manifest)){
    $file="$env:CARGO_TARGET_DIR\portable.specs"
    [IO.File]::WriteAllText($file,"*endfile:`n"+$end.Replace($manifest,'')+"`n`n")
    $linkOptions=@('-C',"link-arg=-specs=$file")
}
rustc --edition 2021 -C opt-level=s -C strip=symbols @linkOptions -C "link-arg=$($resources.FullName)" src-tauri/portable.rs -o $exe
if($LASTEXITCODE){throw 'Portable build failed'}
$info=Get-Item $exe
if($info.VersionInfo.ProductVersion -ne $version){throw "Invalid version resource $($info.VersionInfo.ProductVersion)"}
$info | Select-Object FullName,Length
