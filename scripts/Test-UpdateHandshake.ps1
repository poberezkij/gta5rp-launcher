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
    $proc = Start-Process -FilePath $exe -WorkingDirectory $target.FullName -ArgumentList '--preview',"--restart=$token" -WindowStyle Hidden -PassThru
    if (!$ready.WaitOne(15000)) { throw 'Launcher did not acknowledge the agreement screen' }
    $ms = $timer.ElapsedMilliseconds
    if (Test-Path -LiteralPath "$target\rust-legal.png") { throw 'Updater waited for user input' }
} finally {
    # Release the event before the preview clicks Accept, just as the old process would.
    $ready.Dispose()
}
if (!$proc.WaitForExit(55000)) { throw 'Restart preview timed out' }
$result = Get-Content -LiteralPath "$target\rust-preview.json" -Raw | ConvertFrom-Json
if ($proc.ExitCode -ne 0 -or $result.error -or !$result.updateNotes -or !(Test-Path "$target\rust-legal.png")) {
    throw "Restart failed. See $target\rust-preview.json"
}
Write-Host "Restart passed. Ready in $ms ms before acceptance. Release notes visible after acceptance."
