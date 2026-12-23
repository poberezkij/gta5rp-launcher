#requires -Version 7.0
# Run only a disposable copy. The preview dispatches synthetic server data and never starts GTA V.
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot
$check=Join-Path $root 'out/check'
$dir=(New-Item -ItemType Directory -Path (Join-Path $check ('smoke-'+[guid]::NewGuid().ToString('N')))).FullName
$exe=Join-Path $dir 'GTA5RP-Launcher.exe'
Copy-Item -LiteralPath (Join-Path $check 'GTA5RP-Launcher.exe') -Destination $exe
$profileDir=(New-Item -ItemType Directory -Path (Join-Path $dir 'profile')).FullName
$info=[Diagnostics.ProcessStartInfo]::new($exe)
$info.UseShellExecute=$false
$info.WorkingDirectory=$dir
$info.Arguments='--preview --ui-smoke --startup-timing'
$info.WindowStyle='Hidden'
$info.Environment['APPDATA']=$profileDir
$info.Environment['LOCALAPPDATA']=$profileDir
$proc=[Diagnostics.Process]::Start($info)
if(!$proc.WaitForExit(35000)){
    if(!$proc.HasExited){ $proc.Kill($true) }
    throw 'UI smoke timed out'
}
$report=Join-Path $dir 'rust-preview.json'
if($proc.ExitCode -ne 0 -or !(Test-Path -LiteralPath $report)){throw "No UI report in $dir"}
$data=Get-Content -LiteralPath $report -Raw | ConvertFrom-Json
if($data.error){throw "UI smoke failed: $($data.error)"}
if(Test-Path -LiteralPath "$profileDir/GTA5RP Launcher/Runtime"){
    throw 'Cold start unpacked executable components in the profile'
}
if(Test-Path -LiteralPath "$profileDir/GTA5RP Launcher/Migration/transfer.html"){throw 'Unexpected legacy transfer on a fresh profile'}
$boot=$data.bootstrap
if($boot.entryUtcMs -le 0 -or $boot.kind -cne 'linked' -or
    $data.documentMs -le 0 -or $data.documentMs -gt $data.readyMs+20){
    throw 'Missing or inconsistent startup stages'
}
if(!$data.settingsRoundtrip -or !$data.offlineRecovery -or !$data.staleServers -or !$data.launchStatus -or $data.readyMs -le 0 -or $null -eq $data.eventMs){throw 'Incomplete UI report'}
foreach ($name in 'home','servers','news','updates','profile','settings'){
    if($null -eq $data.screens.$name){throw "Missing screen: $name"}
}
Copy-Item -LiteralPath $report -Destination (Join-Path $check 'ui-smoke.json')
Write-Host "UI passed in $dir. Window ready in $($data.readyMs) ms, event loop $($data.eventMs) ms."
$data
