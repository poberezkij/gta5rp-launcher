$ErrorActionPreference='Stop'
$id=[guid]::NewGuid().ToString("N")
$test=New-Item -ItemType Directory -Path "obj\install test $id"
# Run in a separate pwsh process. All persistent Windows targets are redirected.
$source=(Resolve-Path out/check/GTA5RP-Launcher.exe).Path
$script=(Get-Content src-tauri/install.ps1 -Raw).Replace("[Environment]::GetFolderPath('Programs')",'$env:LOCALAPPDATA').Replace('HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\GTA5RP-Community-Launcher',"HKCU:\Software\GTA5RP-Test-$id").Replace('HKCU:\Software\Microsoft\Windows\CurrentVersion\Run',"HKCU:\Software\GTA5RP-Test-Run-$id")
$desk=New-Item -ItemType Directory -Path "$test\Desktop"
$script=$script.Replace("[Environment]::GetFolderPath('DesktopDirectory')",'(Join-Path $env:LOCALAPPDATA "Desktop")').Replace('if (!$window.ShowDialog()) { exit 2 }', '$window.FindName("Desktop").IsChecked=$true')
if($script.Contains('CurrentVersion') -or $script.Contains('GetFolderPath')){throw 'test isolation'}
$archive=New-Item -ItemType Directory -Path "$test\OrbitGTA5RP\Backups"
$old="GTA5RP-Launcher.exe.0.8.11.$id.bak"
$seed=Test-Path out/v0.8.11/GTA5RP-Launcher.exe
if($seed){Copy-Item out/v0.8.11/GTA5RP-Launcher.exe "$archive\$old"}
Set-Content "$archive\previous.exe.bak" "keep"
Set-Content "$archive\unknown.bak" "keep"
$dest="$test\Programs\GTA5RP Launcher\GTA5RP-Launcher.exe"
function Invoke-SetupTest {
 $p=[Diagnostics.ProcessStartInfo]::new('powershell.exe')
 $p.Environment['LOCALAPPDATA']=$test.FullName
 $p.Environment['GTA5RP_SOURCE']=$source
 $p.Environment.Remove('GTA5RP_REMOVE')|Out-Null
 if($source -eq $dest){$p.Environment['GTA5RP_REMOVE']='99999999'}
 $p.Environment['GTA5RP_SETUP']=if($source -eq $dest){'quiet'}else{'interactive'}
 $p.UseShellExecute=$false
 $p.CreateNoWindow=$true
 foreach($arg in '-NoProfile','-NonInteractive','-Command',$script){$p.ArgumentList.Add($arg)}
 $proc=[Diagnostics.Process]::Start($p)
 $proc.WaitForExit()
 if($proc.ExitCode){throw 'installer failed'}
}
$lock=[IO.File]::OpenRead($source)
try { Invoke-SetupTest } finally { $lock.Dispose() }
Set-Content -LiteralPath $dest -Value 'damaged'
Invoke-SetupTest
Invoke-SetupTest
if(!(Get-ChildItem $desk -Filter '*.lnk')){throw 'desktop shortcut'}
if((Get-FileHash $dest).Hash -ne (Get-FileHash $source).Hash){throw 'hash'}
if((New-Object -ComObject WScript.Shell).CreateShortcut("$test\GTA5RP Launcher (Неофициальный).lnk").TargetPath -ne $dest){throw 'link'}
if((Test-Path "$archive\$old") -or (Get-ChildItem $archive).Count -ne 2){throw 'backups'}
$source=$dest
Invoke-SetupTest
if((Get-ChildItem $desk -Filter '*.lnk') -or (Test-Path $dest) -or (Test-Path "HKCU:\Software\GTA5RP-Test-$id") -or (Get-ChildItem $test -Filter '*.lnk')){throw 'uninstall'}
'install, repair, link, cleanup, uninstall passed'
