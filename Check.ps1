param([switch]$Live, [switch]$Preview, [switch]$InstalledGames)
if ($InstalledGames -and !$Live) { throw 'InstalledGames requires Live for the Mirror server list' }
$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
$oldPath = $env:PATH
try {
    . ./scripts/Initialize-Rust.ps1
    node --experimental-strip-types --test "tests/*.test.*"
    if ($LASTEXITCODE) { throw 'UI tests failed' }
    npm.cmd run check
    if ($LASTEXITCODE) { throw 'Frontend type check failed' }
    npm.cmd run test:ui
    if ($LASTEXITCODE) { throw 'Frontend unit tests failed' }
    $manifest = 'src-tauri/Cargo.toml'
    cargo fmt --manifest-path $manifest --check
    if ($LASTEXITCODE) { throw 'Rust formatting failed' }
    $dir = Join-Path $PWD 'out/check'
    ./Build.ps1 -OutputDirectory $dir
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
} finally {
    $env:PATH = $oldPath
    Pop-Location
}
