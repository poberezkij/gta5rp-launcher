#Requires -Version 7.3
[CmdletBinding()]
param([Parameter(Position=0)]
    [ValidateSet('setup','dev','build','check','test','lint','format','bench','audit','graph','doctor','release')]
    [string]$Task='doctor', [switch]$Nextest, [switch]$Portable, [string]$Before)
$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$true
Push-Location $PSScriptRoot
$prior=@{}
foreach($key in 'PATH','CARGO_HOME','CARGO_TARGET_DIR','RUSTUP_HOME'){
    $prior[$key]=[Environment]::GetEnvironmentVariable($key)
}
try {
    if ($Nextest -and $Task -ne 'test') { throw 'Use -Nextest with test' }
    if ($Before -and $Task -ne 'bench') { throw 'Use -Before with bench' }
    . ./scripts/Initialize-Rust.ps1
    if ($Portable) {
        # Only opt in for a trusted, locally provisioned toolchain. Never source ignored scripts.
        foreach($bin in 'local','mingw64/bin','rust/bin','graph-env/Scripts'){
            $path=Join-Path $PWD "obj/$bin"
            if(Test-Path -LiteralPath $path -PathType Container){ $env:PATH="$path;$env:PATH" }
        }
        if(Test-Path obj/rust/bin/cargo.exe){ $env:CARGO_HOME="$PWD\obj\registry" }
    }
    $manifest='src-tauri/Cargo.toml'
    $exe='out/check/GTA5RP-Launcher.exe'
    switch($Task){
        doctor {
            foreach($tool in 'git','node','npm.cmd','cargo','rustc','rustfmt','clippy-driver','gcc','windres','python','graphify','gitleaks','cargo-audit','cargo-nextest'){
                $found=Get-Command $tool -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
                $location=$found.Source ?? 'missing'
                if ($tool -eq 'python' -and $location -match '\\WindowsApps\\python.exe$'){ $location='WindowsApps alias, verify Python' }
                [pscustomobject]@{Tool=$tool;Path=$location}
            }
            foreach($pin in (Get-Content scripts/AITools.json -Raw | ConvertFrom-Json)){
                $toolPath=Join-Path $PWD "obj/ai-tools/$($pin.exe)"
                $status=if(!(Test-Path -LiteralPath $toolPath -PathType Leaf)){ 'missing' }
                    elseif((Get-FileHash -LiteralPath $toolPath).Hash -eq $pin.sha256){ $toolPath }
                    else { 'SHA256 mismatch' }
                [pscustomobject]@{Tool=$pin.exe;Path=$status}
            }
            if(Test-Path graphify-out/metrics.json){
                $revision=(Get-Content graphify-out/metrics.json -Raw | ConvertFrom-Json).commit
                if($revision -ne (git rev-parse HEAD)){ Write-Warning 'Stale graph. Run ./Dev.ps1 graph after committing changes.' }
            }
        }
        setup { npm.cmd ci --ignore-scripts; cargo fetch --locked --manifest-path $manifest --target x86_64-pc-windows-gnu }
        dev { npm.cmd run build; node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --strictPort }
        build { ./Build.ps1 -OutputDirectory out/check; node scripts/CheckBundle.mjs }
        check { ./Check.ps1 }
        test {
            npm.cmd test
            npm.cmd run test:ui
            npm.cmd run build
            npm.cmd run test:browser
            if ($Nextest) { cargo nextest run --locked --release --manifest-path $manifest --test-threads 2 }
            else { cargo test --locked --release --manifest-path $manifest }
        }
        lint { npm.cmd run check; cargo fmt --manifest-path $manifest --check; rustfmt --edition 2021 --check src-tauri/portable.rs; cargo clippy --manifest-path $manifest --locked --release --all-targets -- -D warnings }
        format { cargo fmt --manifest-path $manifest; rustfmt --edition 2021 src-tauri/portable.rs }
        bench {
            $run=./scripts/Measure-Launcher.ps1 -File $exe -Runs 3 -Tray
            $run
            if($Before){ ./scripts/Compare-Measurements.ps1 -Before $Before -After $run[0] }
            Copy-Item -LiteralPath $run[0] -Destination out/check/measurements.json
        }
        audit { gitleaks git --redact --no-banner .; npm.cmd audit; cargo audit --file src-tauri/Cargo.lock }
        graph {
            if(Get-Command graphify -ErrorAction SilentlyContinue){ python -I -X utf8 scripts/Map-Architecture.py HEAD }
            else { Write-Warning 'Graphify unavailable. Reporting working tree metrics only.'; node scripts/Architecture-Metrics.mjs }
        }
        release { ./Check.ps1 -Release }
    }
} finally {
    foreach($key in $prior.Keys){ [Environment]::SetEnvironmentVariable($key,$prior[$key],'Process') }
    Pop-Location
}
