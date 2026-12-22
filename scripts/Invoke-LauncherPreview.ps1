#Requires -Version 7.2
param([Parameter(Mandatory)][string]$File, [ValidateRange(1,85000)][int]$TimeoutMs = 85000, [switch]$SafeMode)
$ErrorActionPreference = 'Stop'
$source = Get-Item -LiteralPath $File
$dir = (New-Item -ItemType Directory -Path (Join-Path $source.DirectoryName ('preview-' + [guid]::NewGuid().ToString('N')))).FullName
$exe = Join-Path $dir 'GTA5RP-Launcher.exe'
Copy-Item -LiteralPath $source.FullName -Destination $exe
$profileDir = (New-Item -ItemType Directory -Path "$dir/profile").FullName
$info = [Diagnostics.ProcessStartInfo]::new($exe)
$info.UseShellExecute = $false
$info.WorkingDirectory = $dir
$info.Arguments = '--preview'
if ($SafeMode) { $info.Arguments += ' --safe-mode --ui-smoke --tray' }
$info.WindowStyle = 'Hidden'
$info.Environment['APPDATA'] = $profileDir
$info.Environment['LOCALAPPDATA'] = $profileDir
$process = [Diagnostics.Process]::Start($info)
try {
    if (!$process.WaitForExit($TimeoutMs)) { throw "Preview timed out in $dir" }
    if ($process.ExitCode -ne 0) { throw "Preview failed in $dir" }
    $path = Join-Path $dir 'rust-preview.json'
    if ($SafeMode) {
        $result = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
        if (!$result.safeMode -or !$result.previewVerified -or $result.error) { throw "Safe preview failed in $dir" }
    }
    $path
} finally {
    try {
        if (!$process.HasExited) {
            $process.Kill($true)
            [void]$process.WaitForExit(5000)
        }
    } finally { $process.Dispose() }
}
