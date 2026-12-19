# Exercise the named event used by the previous version, without touching an installation.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$token = [Guid]::NewGuid().ToString('N')
$target = New-Item -ItemType Directory -Path "$root\out\check\restart-$token"
$exe = Join-Path $target.FullName 'GTA5RP-Launcher.exe'
Copy-Item -LiteralPath "$root\out\check\GTA5RP-Launcher.exe" -Destination $exe
$ready = [Threading.EventWaitHandle]::new($false,[Threading.EventResetMode]::ManualReset,"GTA5RP-$token")
try {
    $timer = [Diagnostics.Stopwatch]::StartNew()
    $start = [Diagnostics.ProcessStartInfo]::new($exe)
    $start.UseShellExecute = $false
    $start.WindowStyle = 'Hidden'
    $start.Arguments = "--preview --restart-smoke --restart=$token"
    $start.WorkingDirectory = $target.FullName
    $start.Environment['APPDATA'] = $target.FullName
    $start.Environment['LOCALAPPDATA'] = $target.FullName
    $proc = [Diagnostics.Process]::Start($start)
    if (!$ready.WaitOne(15000)) { throw 'Launcher did not acknowledge the agreement screen within 15 seconds' }
    $ms = $timer.ElapsedMilliseconds
    if (Test-Path -LiteralPath "$target\rust-legal.png") { throw 'Updater waited for user input' }
    # Release the event before completing the rest of the preview.
    $ready.Dispose()
    $ready = $null
    if (!$proc.WaitForExit(30000)) { throw "Ready in $ms ms, but release notes did not appear in 30 seconds" }
} finally {
    if ($ready) { $ready.Dispose() }
    if ($proc -and !$proc.HasExited) { $proc.Kill($true) }
}
$result = Get-Content -LiteralPath "$target\rust-preview.json" -Raw | ConvertFrom-Json
if ($proc.ExitCode -ne 0 -or $result.error -or !$result.updateNotes -or !(Test-Path "$target\rust-legal.png")) {
    throw "Restart failed. See $target\rust-preview.json"
}
Write-Host "Restart passed. Ready in $ms ms before acceptance. Release notes visible after acceptance."
