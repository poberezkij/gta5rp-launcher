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
# WScript.Shell loses non-ANSI shortcut names on Windows with another system locale.
Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Text;

public static class LauncherLink {
    [ComImport, Guid("00021401-0000-0000-C000-000000000046")]
    private class ShellLink {}

    [ComImport, Guid("000214F9-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IShellLinkW {
        void GetPath([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder path, int size, IntPtr find, uint flags);
        void GetIDList(out IntPtr list);
        void SetIDList(IntPtr list);
        void GetDescription([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder name, int size);
        void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string name);
        void GetWorkingDirectory([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder dir, int size);
        void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string dir);
        void GetArguments([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder args, int size);
        void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string args);
        void GetHotkey(out short key);
        void SetHotkey(short key);
        void GetShowCmd(out int show);
        void SetShowCmd(int show);
        void GetIconLocation([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder file, int size, out int index);
        void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string file, int index);
        void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string path, uint reserved);
        void Resolve(IntPtr window, uint flags);
        void SetPath([MarshalAs(UnmanagedType.LPWStr)] string path);
    }

    public static bool PointsTo(string file, string exe) {
        if (!File.Exists(file)) return false;
        var link = (IShellLinkW)new ShellLink();
        try {
            ((IPersistFile)link).Load(file, 0);
            var path = new StringBuilder(32768);
            link.GetPath(path, path.Capacity, IntPtr.Zero, 4); // SLGP_RAWPATH, no search or prompts
            return String.Equals(path.ToString(), exe, StringComparison.OrdinalIgnoreCase);
        } catch (COMException) {
            return false;
        } finally { Marshal.ReleaseComObject(link); }
    }

    public static void Save(string file, string exe) {
        var link = (IShellLinkW)new ShellLink();
        try {
            link.SetPath(exe);
            link.SetWorkingDirectory(Path.GetDirectoryName(exe));
            link.SetIconLocation(exe, 0);
            ((IPersistFile)link).Save(file, true);
        } finally { Marshal.ReleaseComObject(link); }
    }
}
'@
$registered = (Get-ItemProperty -LiteralPath $key -ErrorAction SilentlyContinue).DisplayIcon
$version = (Get-Item -LiteralPath $source).VersionInfo.ProductVersion
if ((Test-Path -LiteralPath $root) -and ((Get-Item -LiteralPath $root).Attributes -band 1024)) { throw 'Invalid install folder' }
$desktopLink = Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'GTA5RP Launcher (Неофициальный).lnk'
$interactive = $env:GTA5RP_SETUP -eq 'interactive' -and $source -ne $exe
$wantDesktop = [LauncherLink]::PointsTo($desktopLink, $exe)
if ($interactive) {
    Add-Type -AssemblyName PresentationFramework
    [xml]$template = $env:GTA5RP_INSTALL_UI
    $window = [Windows.Markup.XamlReader]::Load([Xml.XmlNodeReader]::new($template))
    $window.FindName('PathText').Text = $root
    $window.FindName('Build').Text = "Версия $version"
    $window.FindName('Desktop').IsChecked = $wantDesktop
    if ($registered -eq $exe) {
        $window.FindName('Heading').Text = 'Восстановление лаунчера'
        $window.FindName('Install').Content = 'Восстановить и запустить'
    }
    $window.MaxHeight = [Windows.SystemParameters]::WorkArea.Height
    $window.MaxWidth = [Windows.SystemParameters]::WorkArea.Width
    function Show-LauncherDocument([string]$text) {
        $parts = $text -split "\n",2
        $window.FindName('DocTitle').Text = $parts[0].Trim()
        $window.FindName('DocText').Text = $parts[1].Trim()
        $window.FindName('Overview').Visibility = 'Hidden'
        $window.FindName('Reader').Visibility = 'Visible'
        $window.FindName('DocText').ScrollToHome()
        $window.FindName('Back').Focus() | Out-Null
    }
    $window.FindName('Terms').Add_Click({Show-LauncherDocument $env:GTA5RP_TERMS})
    $window.FindName('Privacy').Add_Click({Show-LauncherDocument $env:GTA5RP_PRIVACY})
    $window.FindName('Rights').Add_Click({Show-LauncherDocument $env:GTA5RP_RIGHTS})
    function Close-LauncherDocument {
        $window.FindName('Reader').Visibility = 'Collapsed'
        $window.FindName('Overview').Visibility = 'Visible'
        $window.FindName('Terms').Focus() | Out-Null
    }
    $window.FindName('Back').Add_Click({ Close-LauncherDocument })
    $window.Add_PreviewKeyDown({
        if ($_.Key -eq 'Escape' -and $window.FindName('Reader').IsVisible) {
            $_.Handled = $true
            Close-LauncherDocument
        }
    })
    $window.Add_MouseLeftButtonDown({ if ($_.ButtonState -eq 'Pressed') { $window.DragMove() } })
    $window.FindName('Install').Add_Click({ $window.DialogResult = $true })
    if (!$window.ShowDialog()) { exit 2 }
    if (!$window.FindName('Agree').IsChecked -or !$env:GTA5RP_TERMS) { exit 2 }
    $wantDesktop = $window.FindName('Desktop').IsChecked
}
if ($env:GTA5RP_REMOVE) {
    if ($source -ne $exe -or $registered -ne $exe) { throw 'Wrong installation' }
    $hash = (Get-LauncherDigest $exe)
    Wait-Process -Id ([int]$env:GTA5RP_REMOVE) -ErrorAction SilentlyContinue
    if ((Get-LauncherDigest $exe) -ne $hash) { throw 'Installation changed' }
    Remove-Item -LiteralPath $exe
    if ($wantDesktop) { Remove-Item -LiteralPath $desktopLink }
    if ([LauncherLink]::PointsTo($link, $exe)) { Remove-Item -LiteralPath $link }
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
    $oldVersion = $null
    if ($existing) { [void][version]::TryParse((Get-Item -LiteralPath $exe).VersionInfo.ProductVersion,[ref]$oldVersion) }
    if (!$existing -or !$oldVersion -or [version]$version -gt $oldVersion -or
        ([version]$version -eq $oldVersion -and (Get-LauncherDigest $source) -ne (Get-LauncherDigest $exe))) {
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
[LauncherLink]::Save($link, $exe)
if ($interactive) {
    $managedDesktop = [LauncherLink]::PointsTo($desktopLink, $exe)
    if ($wantDesktop -and ($managedDesktop -or !(Test-Path -LiteralPath $desktopLink))) {
        [LauncherLink]::Save($desktopLink, $exe)
    } elseif (!$wantDesktop -and $managedDesktop) {
        Remove-Item -LiteralPath $desktopLink
    }
}
if ([LauncherLink]::PointsTo($legacy, $source)) { Remove-Item -LiteralPath $legacy }
if ((Get-ItemProperty -LiteralPath $run -ErrorAction SilentlyContinue).$entry -eq ('"'+$source+'" --tray')) {
    Set-ItemProperty -LiteralPath $run -Name $entry -Value ('"'+$exe+'" --tray')
}



if ($interactive) {
    $agreements = Join-Path $env:LOCALAPPDATA 'GTA5RP Launcher\Agreements'
    [IO.Directory]::CreateDirectory($agreements) | Out-Null
    $sha = [Security.Cryptography.SHA256]::Create()
    try {
        $bytes = [Text.Encoding]::UTF8.GetBytes($env:GTA5RP_TERMS.Replace([string][char]13,''))
        $digest = [BitConverter]::ToString($sha.ComputeHash($bytes)).Replace('-','').ToLowerInvariant()
    } finally { $sha.Dispose() }
    $record = @{sha256=$digest;version=$version;acceptedAt=[DateTimeOffset]::UtcNow.ToUnixTimeSeconds()} | ConvertTo-Json -Compress
    [IO.File]::WriteAllText((Join-Path $agreements 'terms-v1.json'),$record)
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


# Keep the current runtime and the last previous runtime. Only prune verified pairs.
foreach ($base in 'GTA5RP Launcher','OrbitGTA5RP') {
    $runtime = Join-Path $env:LOCALAPPDATA "$base\Runtime"
    if (!(Test-Path -LiteralPath $runtime) -or ((Get-Item -LiteralPath $runtime).Attributes -band 1024)) { continue }
    $dirs = Get-ChildItem -LiteralPath $runtime -Directory | Where-Object {
        $_.Name -match '^[a-fA-F0-9]{36}$' -and $_.Name -ne $env:GTA5RP_RUNTIME -and !($_.Attributes -band 1024)
    } | Sort-Object LastWriteTime -Descending | Select-Object -Skip 1
    foreach ($dir in $dirs) {
        try {
            $files = @(Get-ChildItem -LiteralPath $dir.FullName -Force)
            if ($files.Count -ne 2 -or ($files | Where-Object { $_.PSIsContainer -or ($_.Attributes -band 1024) })) { continue }
            $core = Join-Path $dir.FullName 'orbit_core.dll'
            $loader = Join-Path $dir.FullName 'WebView2Loader.dll'
            $id = [BitConverter]::ToString([Convert]::FromBase64String((Get-LauncherDigest $core))).Replace('-','').Substring(0,24)
            $id += [BitConverter]::ToString([Convert]::FromBase64String((Get-LauncherDigest $loader))).Replace('-','').Substring(0,12)
            if ($id -ne $dir.Name) { continue }
            Remove-Item -LiteralPath $core
            Remove-Item -LiteralPath $loader
            [IO.Directory]::Delete($dir.FullName,$false)
        } catch { continue }
    }
}
