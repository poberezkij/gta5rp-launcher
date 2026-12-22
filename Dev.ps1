#Requires -Version 7.3
[CmdletBinding()]
param([Parameter(Position=0)]
    [ValidateSet('setup','dev','build','check','test','lint','format','bench','audit','graph','doctor','release')]
    [string]$Task='doctor')
$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$true
Push-Location $PSScriptRoot
$prior=@{}
foreach($key in 'PATH','CARGO_HOME','CARGO_TARGET_DIR','RUSTUP_HOME'){
    $prior[$key]=[Environment]::GetEnvironmentVariable($key)
}
try {
    . ./scripts/Initialize-Rust.ps1
    $manifest='src-tauri/Cargo.toml'
    $exe='out/check/GTA5RP-Launcher.exe'
    switch($Task){
        doctor {
            foreach($tool in 'git','node','npm.cmd','cargo','rustc','rustfmt','clippy-driver','gcc','windres','python','graphify','gitleaks'){
                $found=Get-Command $tool -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
                [pscustomobject]@{Tool=$tool;Path=$found.Source ?? 'missing'}
            }
        }
        setup { npm.cmd ci --ignore-scripts; cargo fetch --locked --manifest-path $manifest --target x86_64-pc-windows-gnu }
        dev { npm.cmd run build; node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --strictPort }
        build { ./Build.ps1 -OutputDirectory out/check; node scripts/CheckBundle.mjs }
        check { ./Check.ps1; node scripts/CheckBundle.mjs }
        test { npm.cmd test; npm.cmd run test:ui; npm.cmd run build; npm.cmd run test:browser; cargo test --locked --release --manifest-path $manifest }
        lint { npm.cmd run check; cargo fmt --manifest-path $manifest --check; rustfmt --edition 2021 --check src-tauri/portable.rs; cargo clippy --manifest-path $manifest --locked --release --all-targets -- -D warnings }
        format { cargo fmt --manifest-path $manifest; rustfmt --edition 2021 src-tauri/portable.rs }
        bench { ./scripts/Measure-Launcher.ps1 -File $exe -Runs 3 }
        audit { gitleaks git --redact --no-banner .; npm.cmd audit; cargo audit --file src-tauri/Cargo.lock }
        graph {
            if(Get-Command graphify -ErrorAction SilentlyContinue){ python scripts/Map-Architecture.py HEAD }
            else { Write-Warning 'Graphify unavailable. Reporting working tree metrics only.'; node scripts/Architecture-Metrics.mjs }
        }
        release { ./Check.ps1 -Release; node scripts/CheckBundle.mjs; ./scripts/New-ReleaseBody.ps1 -File $exe -Preview }
    }
} finally {
    foreach($key in $prior.Keys){ [Environment]::SetEnvironmentVariable($key,$prior[$key],'Process') }
    Pop-Location
}
