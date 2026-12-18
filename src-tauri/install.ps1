$ErrorActionPreference = 'Stop'
function Get-LauncherDigest($path) {
    $file = [IO.File]::OpenRead($path)
    $sha = [Security.Cryptography.SHA256]::Create()
    try { [Convert]::ToBase64String($sha.ComputeHash($file)) }
    finally { $file.Dispose(); $sha.Dispose() }
}
$source = $env:GTA5RP_SOURCE
$root = Join-Path $env:LOCALAPPDATA 'Programs\GTA5RP Launcher'
$exe = Join-Path $root 'GTA5RP-Launcher.exe'
$apps = [Environment]::GetFolderPath('Programs')
$link = Join-Path $apps 'GTA5RP Launcher (Неофициальный).lnk'
$legacy = Join-Path $apps 'GTA5RP Launcher (Orbit).lnk'
$key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\GTA5RP-Community-Launcher'
$run = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$entry = 'GTA5RP-Community-Launcher'
$shell = New-Object -ComObject WScript.Shell
$registered = (Get-ItemProperty -LiteralPath $key -ErrorAction SilentlyContinue).DisplayIcon
$version = (Get-Item -LiteralPath $source).VersionInfo.ProductVersion
if ((Test-Path -LiteralPath $root) -and ((Get-Item -LiteralPath $root).Attributes -band 1024)) { throw 'Invalid install folder' }
if ($env:GTA5RP_REMOVE) {
    if ($source -ne $exe -or $registered -ne $exe) { throw 'Wrong installation' }
    $hash = (Get-LauncherDigest $exe)
    Wait-Process -Id ([int]$env:GTA5RP_REMOVE) -ErrorAction SilentlyContinue
    if ((Get-LauncherDigest $exe) -ne $hash) { throw 'Installation changed' }
    Remove-Item -LiteralPath $exe
    if ((Test-Path -LiteralPath $link) -and $shell.CreateShortcut($link).TargetPath -eq $exe) { Remove-Item -LiteralPath $link }
    if ((Get-ItemProperty -LiteralPath $run -ErrorAction SilentlyContinue).$entry -eq ('"'+$exe+'" --tray')) {
        Remove-ItemProperty -LiteralPath $run -Name $entry
    }
    Remove-Item -LiteralPath $key
    if (!(Get-ChildItem -Force -LiteralPath $root)) { Remove-Item -LiteralPath $root }
    exit 0
}
[IO.Directory]::CreateDirectory($root) | Out-Null
if ($source -ne $exe) {
    $existing = Test-Path -LiteralPath $exe
    if ($existing -and ($registered -ne $exe -or ((Get-Item -LiteralPath $exe).Attributes -band 1024))) { throw 'Unmanaged target' }
    if (!$existing -or [version]$version -gt [version](Get-Item -LiteralPath $exe).VersionInfo.ProductVersion) {
        $tmp = Join-Path $root ([IO.Path]::GetRandomFileName())
        try {
            [IO.File]::Copy($source,$tmp)
            if ((Get-LauncherDigest $tmp) -ne (Get-LauncherDigest $source)) { throw 'Copy failed' }
            if ($existing) { [IO.File]::Replace($tmp,$exe,($tmp+'.bak')); Remove-Item -LiteralPath ($tmp+'.bak') } else { [IO.File]::Move($tmp,$exe) }
        } finally { if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp } }
    }
}
$version = (Get-Item -LiteralPath $exe).VersionInfo.ProductVersion
New-Item -Path $key -Force | Out-Null
@{DisplayName='GTA5RP Launcher (Неофициальный)'; DisplayIcon=$exe; DisplayVersion=$version; InstallLocation=$root; UninstallString=('"'+$exe+'" --uninstall')}.GetEnumerator() | ForEach-Object {
    Set-ItemProperty -LiteralPath $key -Name $_.Key -Value $_.Value
}
$shortcut = $shell.CreateShortcut($link)
$shortcut.TargetPath = $exe
$shortcut.WorkingDirectory = $root
$shortcut.IconLocation = "$exe,0"
$shortcut.Save()
if ((Test-Path -LiteralPath $legacy) -and $shell.CreateShortcut($legacy).TargetPath -eq $source) { Remove-Item -LiteralPath $legacy }
if ((Get-ItemProperty -LiteralPath $run -ErrorAction SilentlyContinue).$entry -eq ('"'+$source+'" --tray')) {
    Set-ItemProperty -LiteralPath $run -Name $entry -Value ('"'+$exe+'" --tray')
}



# Only legacy, versioned launcher backups. Keep the single rollback slot.
$archive = Join-Path $env:LOCALAPPDATA 'OrbitGTA5RP\Backups'
if ((Test-Path -LiteralPath $archive) -and !((Get-Item -LiteralPath $archive).Attributes -band 1024)) {
    Get-ChildItem -LiteralPath $archive -File | ForEach-Object {
        if (!($_.Attributes -band 1024) -and $_.Name -match '^GTA5RP-Launcher\.exe\.(\d+\.\d+\.\d+)\.[0-9a-f]{32}\.bak$' -and
            $_.VersionInfo.ProductName -eq 'GTA5RP Launcher' -and ($_.VersionInfo.ProductVersion -split '\+')[0] -eq $Matches[1] -and [version]$Matches[1] -lt [version]$version) {
            Remove-Item -LiteralPath $_.FullName -ErrorAction SilentlyContinue
        }
    }
}
