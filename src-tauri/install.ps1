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
$launcherName = '5RP Launcher · Неофициальный'
$previousName = 'GTA5RP Launcher (Неофициальный).lnk'
$link = Join-Path $apps "$launcherName.lnk"
$previousLink = Join-Path $apps $previousName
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
            if ((File.GetAttributes(file) & FileAttributes.ReparsePoint) != 0) return false;
            ((IPersistFile)link).Load(file, 0);
            var path = new StringBuilder(32768);
            link.GetPath(path, path.Capacity, IntPtr.Zero, 4); // SLGP_RAWPATH, no search or prompts
            return String.Equals(path.ToString(), exe, StringComparison.OrdinalIgnoreCase);
        } catch (COMException) {
            return false;
        } catch (IOException) {
            return false;
        } catch (UnauthorizedAccessException) {
            return false;
        } finally { Marshal.ReleaseComObject(link); }
    }

    [DllImport("shell32.dll", CharSet=CharSet.Unicode)]
    private static extern void SHChangeNotify(int what, uint flags, string path, string other);
    [DllImport("shell32.dll", CharSet=CharSet.Unicode)]
    private static extern void SHUpdateImageW(string source, int index, uint flags, int slot);
    [DllImport("shell32.dll", CharSet=CharSet.Unicode)]
    private static extern IntPtr SHGetFileInfoW(string path, uint attr, out ShellInfo info, int size, uint flags);
    [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
    private struct ShellInfo {
        public IntPtr handle;
        public int index;
        public uint attributes;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst=260)] public string name;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst=80)] public string type;
    }
    public static void Refresh(string path) {
        ShellInfo info;
        if (SHGetFileInfoW(path, 0, out info, Marshal.SizeOf(typeof(ShellInfo)), 0x4000) != IntPtr.Zero && info.index > 0)
            SHUpdateImageW(path, 0, 0, info.index);
        SHChangeNotify(0x2000, 0x2005, path, null);
    }
    public static void Renamed(string previous, string current) {
        SHChangeNotify(0x0001, 0x2005, previous, current);
    }

    public static void Save(string file, string exe, string icon) {
        var link = (IShellLinkW)new ShellLink();
        try {
            var store = (IPersistFile)link;
            bool exists = File.Exists(file);
            if (exists) {
                if ((File.GetAttributes(file) & FileAttributes.ReparsePoint) != 0 || !PointsTo(file, exe)) return;
                // Keep hotkey, description, flags and command-line arguments on upgrade.
                store.Load(file, 0);
                var location = new StringBuilder(32768);
                int index;
                link.GetIconLocation(location, location.Capacity, out index);
                if (index != 0) return; // User-selected resource in an icon library.
                string old = location.ToString();
                if (old.Length > 0 && !String.Equals(old, exe, StringComparison.OrdinalIgnoreCase) &&
                    !(String.Equals(Path.GetDirectoryName(old), Path.GetDirectoryName(exe), StringComparison.OrdinalIgnoreCase) &&
                      System.Text.RegularExpressions.Regex.IsMatch(Path.GetFileName(old), @"^launcher-[a-f0-9]{16}\.ico$"))) return;
            } else {
                link.SetPath(exe);
                link.SetWorkingDirectory(Path.GetDirectoryName(exe));
            }
            link.SetIconLocation(icon, 0);
            store.Save(file, true);
            // Notify Explorer about the link and refresh stale listings from earlier upgrades.
            SHChangeNotify(exists ? 0x2000 : 0x0002, 0x2005, file, null);
            SHChangeNotify(0x1000, 0x2005, Path.GetDirectoryName(file), null);
        } finally { Marshal.ReleaseComObject(link); }
    }
}
'@
function Update-LauncherLinkName($oldPath, $newPath) {
    if (![LauncherLink]::PointsTo($oldPath, $exe)) { return $newPath }
    if ([LauncherLink]::PointsTo($newPath, $exe)) { return $newPath }
    try { [IO.File]::Move($oldPath, $newPath) }
    catch { return $oldPath }
    [LauncherLink]::Renamed($oldPath, $newPath)
    return $newPath
}
# Windows caches shell icons by path. Use a new path only when the artwork changes.
function Get-LauncherIconPath([byte[]]$bytes) {
    $sha = [Security.Cryptography.SHA256]::Create()
    try { $hash = [BitConverter]::ToString($sha.ComputeHash($bytes)).Replace('-','').ToLowerInvariant() }
    finally { $sha.Dispose() }
    Join-Path $root ('launcher-' + $hash.Substring(0,16) + '.ico')
}
function Install-LauncherIcon {
    if (!$env:GTA5RP_ICON_FILE) { return $exe }
    try {
        $file = [IO.File]::Open($env:GTA5RP_ICON_FILE,'Open','Read','ReadWrite')
        try {
            if ($file.Length -lt 22 -or $file.Length -gt 1MB) { return $exe }
            $bytes = [IO.BinaryReader]::new($file).ReadBytes([int]$file.Length)
        } finally { $file.Dispose() }
        $dest = Get-LauncherIconPath $bytes
        if (Test-Path -LiteralPath $dest) {
            $item = Get-Item -LiteralPath $dest
            if (($item.Attributes -band 1024) -or $item.Length -ne $bytes.Length -or
                (Get-LauncherIconPath ([IO.File]::ReadAllBytes($dest))) -ne $dest) { return $exe }
        } else {
            $out = [IO.File]::Open($dest,'CreateNew','Write','None')
            try { $out.Write($bytes,0,$bytes.Length) } finally { $out.Dispose() }
        }
        return $dest
    } catch { return $exe }
}
$registered = (Get-ItemProperty -LiteralPath $key -ErrorAction SilentlyContinue).DisplayIcon
$version = (Get-Item -LiteralPath $source).VersionInfo.ProductVersion
if ((Test-Path -LiteralPath $root) -and ((Get-Item -LiteralPath $root).Attributes -band 1024)) { throw 'Invalid install folder' }
$desktop = [Environment]::GetFolderPath('DesktopDirectory')
$desktopLink = Join-Path $desktop "$launcherName.lnk"
$previousDesktop = Join-Path $desktop $previousName
$interactive = $env:GTA5RP_SETUP -eq 'interactive' -and $source -ne $exe
$wantDesktop = [LauncherLink]::PointsTo($desktopLink, $exe) -or [LauncherLink]::PointsTo($previousDesktop, $exe)
if ($interactive) {
    Add-Type -AssemblyName PresentationFramework
    [xml]$template = $env:GTA5RP_INSTALL_UI
    $window = [Windows.Markup.XamlReader]::Load([Xml.XmlNodeReader]::new($template))
    if ($env:GTA5RP_ICON_FILE) {
        try {
            $stream = [IO.File]::Open($env:GTA5RP_ICON_FILE,'Open','Read','ReadWrite')
            try {
                $decoder = [Windows.Media.Imaging.IconBitmapDecoder]::new($stream,'None','OnLoad')
                $window.Icon = $decoder.Frames | Sort-Object PixelWidth -Descending | Select-Object -First 1
            } finally { $stream.Dispose() }
        } catch { Write-Warning 'Cannot load setup icon' }
    }
    $window.FindName('PathText').Text = $root
    $window.FindName('Build').Text = "Версия $version"
    $window.FindName('Desktop').IsChecked = $wantDesktop
    if ($registered -eq $exe) {
        $current = $null
        if ((Test-Path -LiteralPath $exe -PathType Leaf) -and
            [version]::TryParse((Get-Item -LiteralPath $exe).VersionInfo.ProductVersion, [ref]$current) -and
            [version]$version -gt $current) {
            $window.FindName('Build').Text = "$current → $version"
            $window.FindName('Heading').Text = 'Обновление лаунчера'
            $window.FindName('Install').Content = 'Обновить и запустить'
        } else {
            $window.FindName('Heading').Text = 'Восстановление лаунчера'
            $window.FindName('Install').Content = 'Восстановить и запустить'
        }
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
    # Observe the same per-session event as the installed launcher, including older builds.
    # Do not signal it or keep a handle open across ticks, or it will outlive the launcher.
    function Update-LauncherInstallState {
        $instance = $null
        $running = [Threading.EventWaitHandle]::TryOpenExisting('Local\GTA5RP-Community-false', [ref]$instance)
        if ($instance) { $instance.Dispose() }
        $window.FindName('RunningNotice').Visibility = if ($running) { 'Visible' } else { 'Collapsed' }
        $window.FindName('InstallGate').IsEnabled = !$running
    }
    $window.FindName('Install').Add_Click({
        Update-LauncherInstallState
        if ($window.FindName('Install').IsEnabled) { $window.DialogResult = $true }
    })
    $timer = [Windows.Threading.DispatcherTimer]::new()
    $timer.Interval = [TimeSpan]::FromMilliseconds(600)
    $timer.Add_Tick({ Update-LauncherInstallState })
    Update-LauncherInstallState
    $timer.Start()
    try {
        if (!$window.ShowDialog()) { exit 2 }
    } finally { $timer.Stop() }
    if (!$window.FindName('Agree').IsChecked -or !$env:GTA5RP_TERMS) { exit 2 }
    $wantDesktop = $window.FindName('Desktop').IsChecked
}
if ($env:GTA5RP_REMOVE) {
    if ($source -ne $exe -or $registered -ne $exe) { throw 'Wrong installation' }
    $hash = (Get-LauncherDigest $exe)
    Wait-Process -Id ([int]$env:GTA5RP_REMOVE) -ErrorAction SilentlyContinue
    if ((Get-LauncherDigest $exe) -ne $hash) { throw 'Installation changed' }
    Remove-Item -LiteralPath $exe
    foreach ($shortcut in $desktopLink, $previousDesktop, $link, $previousLink) {
        if ([LauncherLink]::PointsTo($shortcut, $exe)) { Remove-Item -LiteralPath $shortcut }
    }
    if ((Get-ItemProperty -LiteralPath $run -ErrorAction SilentlyContinue).$entry -eq ('"'+$exe+'" --tray')) {
        Remove-ItemProperty -LiteralPath $run -Name $entry
    }
    foreach ($item in Get-ChildItem -LiteralPath $root -File -Filter 'launcher-*.ico') {
        if ($item.Name -cmatch '^launcher-[a-f0-9]{16}\.ico$' -and !($item.Attributes -band 1024) -and
            $item.Length -le 1MB -and (Get-LauncherIconPath ([IO.File]::ReadAllBytes($item.FullName))) -eq $item.FullName) {
            Remove-Item -LiteralPath $item.FullName
        }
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
@{DisplayName=$launcherName; DisplayIcon=$exe; DisplayVersion=$version; InstallLocation=$root; UninstallString=('"'+$exe+'" --uninstall')}.GetEnumerator() | ForEach-Object {
    Set-ItemProperty -LiteralPath $key -Name $_.Key -Value $_.Value
}
$icon = if ($source -eq $exe -or (Get-LauncherDigest $source) -eq (Get-LauncherDigest $exe)) { Install-LauncherIcon } else { $exe }
[LauncherLink]::Refresh($exe)
$link = Update-LauncherLinkName $previousLink $link
$desktopLink = Update-LauncherLinkName $previousDesktop $desktopLink
[LauncherLink]::Save($link, $exe, $icon)
if ($interactive) {
    $managedDesktop = [LauncherLink]::PointsTo($desktopLink, $exe)
    if ($wantDesktop -and ($managedDesktop -or !(Test-Path -LiteralPath $desktopLink))) {
        [LauncherLink]::Save($desktopLink, $exe, $icon)
    } elseif (!$wantDesktop -and $managedDesktop) {
        Remove-Item -LiteralPath $desktopLink
    }
} elseif ($wantDesktop -and [LauncherLink]::PointsTo($desktopLink, $exe)) {
    # Never recreate a removed desktop shortcut during silent updates.
    try { [LauncherLink]::Save($desktopLink, $exe, $icon) } catch { Write-Warning 'Desktop shortcut is not writable' }
}
if ($icon -ne $exe) { [LauncherLink]::Refresh($icon) }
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
