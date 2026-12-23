param([switch]$Live, [switch]$Preview, [switch]$InstalledGames, [switch]$Release)
if ($InstalledGames -and !$Live) { throw 'InstalledGames requires Live for the Mirror server list' }
$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
$oldPath = $env:PATH
try {
    . ./scripts/Initialize-Rust.ps1
    . ./scripts/Build-Checks.ps1
    if ($Release) { $commit = Get-CleanReleaseCommit $PSScriptRoot }
    ./scripts/Test-BuildChecks.ps1
    node --experimental-strip-types --test "tests/*.test.*"
    if ($LASTEXITCODE) { throw 'UI tests failed' }
    npm.cmd run check
    if ($LASTEXITCODE) { throw 'Frontend type check failed' }
    npm.cmd run test:ui
    if ($LASTEXITCODE) { throw 'Frontend unit tests failed' }
    $manifest = 'src-tauri/Cargo.toml'
    cargo fmt --manifest-path $manifest --check
    if ($LASTEXITCODE) { throw 'Rust formatting failed' }
    rustfmt --edition 2021 --check src-tauri/portable.rs
    if ($LASTEXITCODE) { throw 'Portable formatting failed' }
    $dir = Join-Path $PWD 'out/check'
    ./Build.ps1 -OutputDirectory $dir
    $exe = Join-Path $dir 'GTA5RP-Launcher.exe'
    $digest = (Get-FileHash -LiteralPath $exe).Hash
    $bundle = node scripts/CheckBundle.mjs
    if ($LASTEXITCODE) { throw 'Unsafe web bundle' }
    Write-Host $bundle
    node scripts/Architecture-Metrics.mjs > "$dir/architecture.json"
    if ($LASTEXITCODE) { throw 'Cannot inspect frontend imports' }
    $metrics = Get-Content "$dir/architecture.json" -Raw | ConvertFrom-Json
    $signals = Get-ReviewSignals $metrics (Get-Item $exe).Length ($bundle | ConvertFrom-Json).bytes
    foreach($signal in $signals){ Write-Warning "Review vs scripts/ReviewBaseline.json - $signal" }
    npm.cmd run sbom
    if ($LASTEXITCODE) { throw 'Cannot generate frontend SBOM' }
    node scripts/RustSbom.mjs
    if ($LASTEXITCODE) { throw 'Cannot generate Windows Rust SBOM' }
    Copy-Item src-tauri/Cargo.lock "$dir/Cargo.lock"
    "$digest  GTA5RP-Launcher.exe" | Set-Content "$dir/SHA256SUMS" -Encoding ascii
    clippy-driver --edition 2021 --emit=metadata -D warnings --out-dir $env:CARGO_TARGET_DIR src-tauri/portable.rs
    if ($LASTEXITCODE) { throw 'Portable Clippy failed' }
    cargo clippy --manifest-path $manifest --locked --release --all-targets -- -D warnings
    if ($LASTEXITCODE) { throw 'Clippy failed' }
    $env:PATH = "$env:CARGO_TARGET_DIR\release;$env:PATH"
    $options = @()
    if ($Live) {
        $options += '--include-ignored'
        if (!$InstalledGames) { $options += '--skip','mirror_installations_read_only','--skip','installed_steam_and_rage_read_only' }
        if (!$env:GTA5RP_TEST_INDEX) {
            Write-Warning 'Skipped staged mirror check. Set GTA5RP_TEST_INDEX to the index next to the version folders.'
            $options += '--skip','verify_local_mirror_when_staged'
        }
        if (!$env:GTA5RP_TEST_RELEASES) {
            Write-Warning 'Skipped backup rotation. Set GTA5RP_TEST_RELEASES to a folder containing the signed 0.9.10 and 0.9.11 releases.'
            $options += '--skip','rotate_signed_backups_offline'
        }
        if (!$env:GTA5RP_TEST_PREVIOUS) {
            Write-Warning 'Skipped offline rollback check. Set GTA5RP_TEST_PREVIOUS to a previous signed EXE.'
            $options += '--skip','restore_real_backup_offline'
        }
    }
    cargo test --manifest-path $manifest --release --locked -- @options
    if ($LASTEXITCODE) { throw 'Rust tests failed' }
    if ($Preview) {
        $report = & ./scripts/Invoke-LauncherPreview.ps1 -File "$dir\GTA5RP-Launcher.exe"
        $result = Get-Content $report -Raw | ConvertFrom-Json
        if ($result.error) { throw "Preview failed. See $report" }
        if (!$result.windowIcons) { throw 'Preview window is missing a small or large Windows icon' }
        foreach ($page in 'home','servers','news','profile','updates','settings') {
            if (!$result.screens.$page) { throw "Empty preview for $page" }
        }
        Write-Host "Preview passed. See $report"
    }
    if ($Release) {
        npm.cmd run test:browser
        if ($LASTEXITCODE) { throw 'Browser tests failed' }
        ./scripts/Invoke-LauncherPreview.ps1 -File $exe -SafeMode
        ./scripts/New-ReleaseBody.ps1 -File $exe -Preview
        $version = (Get-Item -LiteralPath $exe).VersionInfo.ProductVersion
        $previous = Get-PreviousLauncherTag $version
        if (!$previous) { throw 'No previous release tag. Fetch release tags first.' }
        $previousCommit = git rev-parse --verify "refs/tags/$previous^{commit}"
        if ($LASTEXITCODE -or !$previousCommit) { throw 'Unable to resolve previous release tag' }
        $previousSha256 = ./scripts/Test-ReleaseUpgrade.ps1 -PreviousVersion $previous.Substring(1) -PassThru
        if ($previousSha256 -isnot [string] -or $previousSha256 -notmatch '^[a-f0-9]{64}$') { throw 'Missing verified predecessor digest' }
        if ($commit -cne (Get-CleanReleaseCommit $PSScriptRoot)) { throw 'Commit changed during checks' }
        $record = @{
            commit=$commit; sha256=$digest; tag="v$version"
            previous=$previous; previousCommit=$previousCommit; previousSha256=$previousSha256
        }
        Assert-VerifiedBuild $record $commit "v$version" $exe
        $record | ConvertTo-Json | Set-Content -LiteralPath "$dir/verified-build.json" -Encoding utf8NoBOM
        Write-Host "Verified release $commit, SHA-256 $digest"
    } else {
        Write-Host 'Release-only installer, restart and offline rollback checks run separately in CI or with -Release.'
    }
} finally {
    $env:PATH = $oldPath
    Pop-Location
}
