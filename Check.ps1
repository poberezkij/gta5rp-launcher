param([switch]$Live, [switch]$Preview)
$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
$oldPath = $env:PATH
try {
    . ./scripts/Initialize-Rust.ps1
    node --test "tests/*.test.*"
    if ($LASTEXITCODE) { throw 'UI tests failed' }
    $manifest = 'src-tauri/Cargo.toml'
    cargo fmt --manifest-path $manifest --check
    if ($LASTEXITCODE) { throw 'Rust formatting failed' }
    cargo clippy --manifest-path $manifest --locked --release --all-targets -- -D warnings
    if ($LASTEXITCODE) { throw 'Clippy failed' }
    $dir = Join-Path $PWD 'out/check'
    ./Build.ps1 -OutputDirectory $dir
    $env:PATH = "$env:CARGO_TARGET_DIR\release;$env:PATH"
    $options = @()
    if ($Live) {
        $options += '--include-ignored'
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
        $report = Join-Path $dir 'rust-preview.json'
        if (Test-Path $report) { Remove-Item -LiteralPath $report }
        $process = Start-Process -FilePath "$dir\GTA5RP-Launcher.exe" -WorkingDirectory $dir -ArgumentList '--preview' -WindowStyle Hidden -PassThru
        if (!$process.WaitForExit(85000)) { throw 'Preview timed out' }
        $result = Get-Content $report -Raw | ConvertFrom-Json
        if ($process.ExitCode -ne 0 -or $result.error) { throw "Preview failed. See $report" }
        foreach ($page in 'home','servers','news','profile','updates','settings') {
            if (!$result.screens.$page) { throw "Empty preview for $page" }
        }
        Write-Host "Preview passed. See $report"
    }
} finally {
    $env:PATH = $oldPath
    Pop-Location
}
