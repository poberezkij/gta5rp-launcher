param(
    [switch]$Fixture,
    [ValidatePattern('^\d+\.\d+\.\d+$')][string]$PreviousVersion = '0.8.31',
    [string]$PreviousFile
)
$ErrorActionPreference='Stop'
if ($PreviousFile -and !$PSBoundParameters.ContainsKey('PreviousVersion')) { throw 'PreviousFile requires PreviousVersion' }
$id=[guid]::NewGuid().ToString("N")
$test=New-Item -ItemType Directory -Path "obj\install тест 中文 $id"
# Run in a separate pwsh process. All persistent Windows targets are redirected.
function New-LauncherFixture([string]$path, [string]$version) {
    # Give the fixture a Windows version resource that FileVersionInfo can read.
    $cs = Join-Path $test.FullName "setup-$version.cs"
    Set-Content -LiteralPath $cs -Value ('[assembly:System.Reflection.AssemblyInformationalVersion("'+$version+'")] public class SetupFixture {}')
    & "$env:SystemRoot\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:library "/out:$path" $cs
    if ($LASTEXITCODE -or (Get-Item -LiteralPath $path).VersionInfo.ProductVersion -ne $version) { throw 'Fixture version' }
}
if ($Fixture) {
    # Exercise setup before the Rust build on a clean Windows runner.
    $source=Join-Path $test.FullName 'GTA5RP-Launcher.exe'
    New-LauncherFixture $source '1.0.0'
} else {
    $source=(Resolve-Path out/check/GTA5RP-Launcher.exe).Path
}
$script=(Get-Content src-tauri/install.ps1 -Raw).Replace("[Environment]::GetFolderPath('Programs')",'$env:LOCALAPPDATA').Replace('HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\GTA5RP-Community-Launcher',"HKCU:\Software\GTA5RP-Test-$id").Replace('HKCU:\Software\Microsoft\Windows\CurrentVersion\Run',"HKCU:\Software\GTA5RP-Test-Run-$id")
$eventName="Local\GTA5RP-SetupTest-$id"
$script=$script.Replace('Local\GTA5RP-Community-false',$eventName)
$desk=New-Item -ItemType Directory -Path "$test\Desktop"
$exercise = @'
    $content = $window.Content
    function Save-SetupView($name, $width = [int]$window.Width, $height = 900) {
        $content.Measure([Windows.Size]::new($width,$height))
        $content.Arrange([Windows.Rect]::new(0,0,$width,$content.DesiredSize.Height))
        $content.UpdateLayout()
        $bitmap = [Windows.Media.Imaging.RenderTargetBitmap]::new($width,[int][Math]::Ceiling($content.ActualHeight),96,96,[Windows.Media.PixelFormats]::Pbgra32)
        $bitmap.Render($content)
        $encoder = [Windows.Media.Imaging.PngBitmapEncoder]::new()
        $encoder.Frames.Add([Windows.Media.Imaging.BitmapFrame]::Create($bitmap))
        $stream = [IO.File]::Create((Join-Path $env:LOCALAPPDATA "$name.png"))
        try { $encoder.Save($stream) } finally { $stream.Dispose() }
    }
    Save-SetupView 'setup-small' 500 430
    if ($window.FindName('Details').ScrollableHeight -le 0 -or $content.ActualHeight -gt 430) { throw 'compact installer must scroll' }
    foreach ($name in 'Desktop','Agree') {
        $control = $window.FindName($name)
        $box = $control.Template.FindName('Box',$control)
        if ($box.ActualWidth -ne 19 -or $box.ActualHeight -ne 19 -or $box.TranslatePoint([Windows.Point]::new(0,0),$control).X -ne 0) { throw "checkbox layout: $name" }
    }
    Save-SetupView 'setup'
    if ($window.Title -cne '5RP Launcher · Неофициальный' -or $window.FindName('Brand').Source.PixelWidth -lt 128) { throw 'Missing setup identity' }
    if (!$window.FindName('Agree').IsChecked -or !$window.FindName('Install').IsEnabled) { throw 'default agreement' }
    if ($env:SETUP_STAGE -eq 'upgrade') {
        if ($window.FindName('Heading').Text -ne 'Обновление лаунчера' -or
            $window.FindName('Build').Text -notlike "$($env:SETUP_PREVIOUS)* → *" -or
            $window.FindName('Install').Content -ne 'Обновить и запустить') { throw 'Incorrect upgrade labels' }
        $busy = [Threading.EventWaitHandle]::new($false,'AutoReset',$env:SETUP_TEST_EVENT)
        try {
            # The old launcher may also start between a timer tick and a click.
            $window.FindName('Install').RaiseEvent([Windows.RoutedEventArgs]::new([Windows.Controls.Primitives.ButtonBase]::ClickEvent))
            if ($window.FindName('RunningNotice').Visibility -ne 'Visible' -or $window.FindName('Install').IsEnabled -or
                !$window.FindName('Cancel').IsEnabled -or $busy.WaitOne(0)) { throw 'Running launcher must block setup without waking it' }
            Save-SetupView 'setup-running-small' 500 430
            if ($content.ActualHeight -gt 430) { throw 'Running notice overflows' }
            Save-SetupView 'setup-running'
            $window.FindName('Agree').IsChecked=$false
        } finally { $busy.Dispose() }
        # Let the real WPF timer see the exit without a second click.
        $frame=[Windows.Threading.DispatcherFrame]::new()
        $finish=[Windows.Threading.DispatcherTimer]::new()
        $finish.Interval=[TimeSpan]::FromMilliseconds(900)
        $finish.Add_Tick({ $frame.Continue=$false })
        $finish.Start()
        try { [Windows.Threading.Dispatcher]::PushFrame($frame) } finally { $finish.Stop() }
        if ($window.FindName('RunningNotice').Visibility -ne 'Collapsed' -or $window.FindName('Install').IsEnabled) { throw 'Exit must preserve agreement choice' }
        $window.FindName('Agree').IsChecked=$true
        $window.FindName('Install').GetBindingExpression([Windows.UIElement]::IsEnabledProperty).UpdateTarget()
        if (!$window.FindName('Install').IsEnabled) { throw 'Still blocked after launcher exit' }
        Save-SetupView 'setup-upgrade'
    }
    $window.FindName('Agree').IsChecked=$false
    $window.FindName('Install').GetBindingExpression([Windows.UIElement]::IsEnabledProperty).UpdateTarget()
    if ($window.FindName('Install').IsEnabled -or !$window.FindName('Cancel').IsEnabled) { throw 'agreement declined' }
    foreach ($section in 'Terms','Rights','Privacy') {
        $window.FindName($section).RaiseEvent([Windows.RoutedEventArgs]::new([Windows.Controls.Primitives.ButtonBase]::ClickEvent))
        if ($window.FindName('DocText').Text.Length -lt 500) { throw 'missing document' }
        if ($section -eq 'Terms') { Save-SetupView 'setup-terms' }
        $window.FindName('Back').RaiseEvent([Windows.RoutedEventArgs]::new([Windows.Controls.Primitives.ButtonBase]::ClickEvent))
    }
    if ($window.FindName('Agree').IsChecked) { throw 'document reader reset the checkbox' }
    $window.FindName("Desktop").IsChecked=$true
    $window.FindName("Agree").IsChecked=$true
    $window.FindName('Install').GetBindingExpression([Windows.UIElement]::IsEnabledProperty).UpdateTarget()
    if (!$window.FindName('Install').IsEnabled) { throw 'install still blocked' }
'@
$script=$script.Replace("[Environment]::GetFolderPath('DesktopDirectory')",'(Join-Path $env:LOCALAPPDATA "Desktop")').Replace('if (!$window.ShowDialog()) { exit 2 }', $exercise)
if($script.Contains('CurrentVersion') -or $script.Contains('GetFolderPath')){throw 'test isolation'}
$archive=New-Item -ItemType Directory -Path "$test\OrbitGTA5RP\Backups"
$old="GTA5RP-Launcher.exe.0.8.11.$id.bak"
$seed=!$Fixture -and (Test-Path out/v0.8.11/GTA5RP-Launcher.exe)
if($seed){Copy-Item out/v0.8.11/GTA5RP-Launcher.exe "$archive\$old"}
Set-Content "$archive\previous.exe.bak" "keep"
Set-Content "$archive\unknown.bak" "keep"
$dest="$test\Programs\GTA5RP Launcher\GTA5RP-Launcher.exe"
$iconSource=Join-Path $test.FullName 'launcher.ico'
Copy-Item -LiteralPath 'launcher.ico' -Destination $iconSource
function Invoke-SetupTest([string]$stage) {
 $p=[Diagnostics.ProcessStartInfo]::new('powershell.exe')
 $p.Environment['LOCALAPPDATA']=$test.FullName
 $p.Environment['GTA5RP_SOURCE']=$source
 $p.Environment['SETUP_STAGE']=$stage
 $p.Environment['SETUP_PREVIOUS']=$PreviousVersion
 $p.Environment['SETUP_TEST_EVENT']=$eventName
 $p.Environment['GTA5RP_ICON_FILE']=$iconSource
 $p.Environment['GTA5RP_INSTALL_UI']=Get-Content src-tauri/installer.xaml -Raw
 foreach($file in 'terms','privacy','rights'){
    $p.Environment['GTA5RP_'+$file.ToUpperInvariant()]=Get-Content "ui/legal/$file.txt" -Raw
 }
 $p.Environment.Remove('GTA5RP_REMOVE')|Out-Null
 if($stage -eq 'uninstall'){$p.Environment['GTA5RP_REMOVE']='99999999'}
 $p.Environment['GTA5RP_SETUP']=if($source -eq $dest){'quiet'}else{'interactive'}
 $p.UseShellExecute=$false
 $p.CreateNoWindow=$true
 $p.RedirectStandardError=$true
 foreach($arg in '-NoProfile','-NonInteractive','-Command',$script){$p.ArgumentList.Add($arg)}
 $proc=[Diagnostics.Process]::Start($p)
 $diagnostic=$proc.StandardError.ReadToEnd()
 $proc.WaitForExit()
 if($proc.ExitCode){throw "Installer failed during $stage (exit $($proc.ExitCode)). $diagnostic"}
}
$lock=[IO.File]::OpenRead($source)
try { Invoke-SetupTest 'install' } finally { $lock.Dispose() }
if (!$Fixture) {
    foreach ($name in 'setup','setup-small','setup-terms') { Copy-Item "$test\$name.png" "out/check/rust-$name.png" }
}
$receipt=Get-Content "$test\GTA5RP Launcher\Agreements\terms-v1.json" -Raw|ConvertFrom-Json
$utf8=[Text.Encoding]::UTF8.GetBytes((Get-Content ui/legal/terms.txt -Raw).Replace([string][char]13,''))
if (!$receipt.acceptedAt -or $receipt.sha256 -ne [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($utf8))) { throw 'consent hash mismatch' }
Set-Content -LiteralPath $dest -Value 'damaged'
Invoke-SetupTest 'repair'
Invoke-SetupTest 'reinstall'
$oldExe=if ($PreviousFile) { $PreviousFile } else { "out/v$PreviousVersion/GTA5RP-Launcher.exe" }
if ($PSBoundParameters.ContainsKey('PreviousVersion') -and ($Fixture -or !(Test-Path -LiteralPath $oldExe))) {
    throw "Explicit upgrade test requires a real $PreviousVersion installer"
}
$previousKind='real EXE'
if ($Fixture -or !(Test-Path -LiteralPath $oldExe)) {
    $previousKind='fixture'
    $oldExe=Join-Path $test.FullName 'previous.exe'
    New-LauncherFixture $oldExe $PreviousVersion
}
$settingsFiles=@("$test\GTA5RP Launcher\settings.json","$test\OrbitGTA5RP\settings.json")
$settings=@{schema=1;revision=12;values=@{server='server26';favorites='["server26","server2"]';skin='oled'}} | ConvertTo-Json -Compress
foreach($path in $settingsFiles) {Set-Content -LiteralPath $path -Value $settings -NoNewline -Encoding utf8NoBOM}
$settingsHash=(Get-FileHash -LiteralPath $settingsFiles[0]).Hash
Copy-Item -LiteralPath $oldExe -Destination $dest -Force
Invoke-SetupTest 'upgrade'
if (!$Fixture) {
    foreach ($name in 'setup-running','setup-running-small','setup-upgrade') { Copy-Item "$test\$name.png" "out/check/rust-$name.png" }
}
if(!(Get-ChildItem $desk -Filter '*.lnk')){throw 'desktop shortcut'}
if((Get-FileHash $dest).Hash -ne (Get-FileHash $source).Hash){throw 'hash'}
$shell=New-Object -ComObject Shell.Application
$shortcutName='5RP Launcher · Неофициальный.lnk'
$oldName='GTA5RP Launcher (Неофициальный).lnk'
if ((Get-ItemProperty "HKCU:\Software\GTA5RP-Test-$id").DisplayName -cne '5RP Launcher · Неофициальный') {throw 'App display name'}
foreach ($folder in $test,$desk) {
    $shortcut=$shell.NameSpace($folder.FullName).ParseName($shortcutName)
    if (!$shortcut -or $shortcut.GetLink.Path -ne $dest) { throw "Invalid shortcut in $folder" }
}
if((Test-Path "$archive\$old") -or (Get-ChildItem $archive).Count -ne 2){throw 'backups'}
$source=$dest
$hash=(Get-FileHash launcher.ico).Hash
$icon=Join-Path (Split-Path $dest) ('launcher-'+$hash.Substring(0,16).ToLowerInvariant()+'.ico')
if ((Get-FileHash -LiteralPath $icon).Hash -ne $hash) { throw 'Incorrect icon installed' }
$desktopFile=(Get-ChildItem $desk -Filter '*.lnk').FullName
$startFile=(Get-ChildItem $test -Filter '*.lnk').FullName
function Get-TestLink($file) {
    $shell.NameSpace((Split-Path $file)).ParseName((Split-Path $file -Leaf)).GetLink
}
function Assert-TestIcon($file, $expected) {
    $path=''
    $link=Get-TestLink $file
    $index=$link.GetIconLocation([ref]$path)
    if ($index -ne 0 -or $path -ne $expected) { throw "Unexpected shortcut icon in $file ($path, $index)" }
}
foreach ($file in $desktopFile,$startFile) { Assert-TestIcon $file $icon }
# Simulate the old EXE-backed shortcuts and a user-defined launch option.
foreach ($file in $desktopFile,$startFile) {
    $edit=Get-TestLink $file
    $edit.SetIconLocation($dest,0)
    $edit.Arguments='--tray'
    $edit.Save()
    Rename-Item -LiteralPath $file -NewName $oldName
}
# Match the write handle and FILE_SHARE_READ used by portable.rs.
$writer=[IO.File]::Open($iconSource,'Open','Write','Read')
$active=[Threading.EventWaitHandle]::new($false,'AutoReset',$eventName)
try { Invoke-SetupTest 'silent update' } finally { $active.Dispose(); $writer.Dispose() }
foreach ($file in $desktopFile,$startFile) {
    if (Test-Path -LiteralPath (Join-Path (Split-Path $file) $oldName)) {throw 'Stale shortcut after upgrade'}
    Assert-TestIcon $file $icon
    if ((Get-TestLink $file).Arguments -ne '--tray') { throw 'Lost shortcut arguments' }
}
Rename-Item -LiteralPath $desktopFile -NewName $oldName
Copy-Item -LiteralPath $startFile -Destination $desktopFile
$edit=Get-TestLink $desktopFile
$edit.Path=(Resolve-Path -LiteralPath $oldExe).Path
$edit.Save()
$foreign=(Get-FileHash -LiteralPath $desktopFile).Hash
Invoke-SetupTest 'shortcut name collision'
if ((Get-FileHash -LiteralPath $desktopFile).Hash -ne $foreign) { throw 'Unrelated shortcut replaced' }
Assert-TestIcon (Join-Path $desk $oldName) $icon
Rename-Item -LiteralPath $desktopFile -NewName 'conflict.fixture'
Rename-Item -LiteralPath (Join-Path $desk $oldName) -NewName $shortcutName
$edit=Get-TestLink $desktopFile
$edit.SetIconLocation($iconSource,0)
$edit.Save()
Invoke-SetupTest 'update with user icon'
Assert-TestIcon $desktopFile $iconSource
$otherIcon=Join-Path (Split-Path $dest) 'launcher-0000000000000000.ico'
Set-Content -LiteralPath $otherIcon -Value 'keep'
$held=Join-Path $test.FullName 'held.lnk'
Move-Item -LiteralPath $desktopFile -Destination $held
Invoke-SetupTest 'update without desktop link'
if (Test-Path -LiteralPath $desktopFile) { throw 'Deleted desktop shortcut was recreated' }
Move-Item -LiteralPath $held -Destination $desktopFile
foreach($path in $settingsFiles) {
    if((Get-FileHash -LiteralPath $path).Hash -ne $settingsHash) {throw 'Update changed settings or favorites'}
}
Invoke-SetupTest 'uninstall'
if ((Test-Path -LiteralPath $icon) -or !(Test-Path -LiteralPath $otherIcon)) { throw 'Wrong icon cleanup' }
if((Get-ChildItem $desk -Filter '*.lnk') -or (Test-Path $dest) -or (Test-Path "HKCU:\Software\GTA5RP-Test-$id") -or (Get-ChildItem $test -Filter '*.lnk')){throw 'uninstall'}
"install, repair, running launcher guard, $PreviousVersion upgrade ($previousKind), silent icon update, shortcut preferences, cleanup, uninstall passed"
