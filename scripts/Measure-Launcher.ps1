#Requires -Version 7.2
# Timings and private memory of disposable WebView2 profiles. Never start the game.
param([Parameter(Mandatory)][string]$File, [ValidateRange(1,7)][int]$Runs=3, [switch]$SmokeOnly)
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot
$batch=New-Item -ItemType Directory -Path "$root/out/check/measure-$([guid]::NewGuid().ToString('N'))"
$source=Get-Item -LiteralPath $File
function Measure-Preview([string]$name,[string]$flags,[int]$seconds){
    $dir=(New-Item -ItemType Directory -Path "$batch/$name").FullName
    $exe=Join-Path $dir 'GTA5RP-Launcher.exe'
    Copy-Item -LiteralPath $source.FullName -Destination $exe
    $start=[Diagnostics.ProcessStartInfo]::new($exe)
    $start.UseShellExecute=$false
    $start.WindowStyle='Hidden'
    $start.Arguments="--preview $flags"
    $start.WorkingDirectory=$dir
    $start.Environment['APPDATA']=$dir
    $start.Environment['LOCALAPPDATA']=$dir
    $clock=[Diagnostics.Stopwatch]::StartNew()
    $proc=[Diagnostics.Process]::Start($start)
    $points=@()
    try {
        if ($name -eq 'navigation') {
            # Include only this EXE and its own WebView2 descendants.
            while(!$proc.WaitForExit(4500) -and $clock.Elapsed.TotalSeconds -lt $seconds){
                $rows=Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" -Property ParentProcessId,ProcessId
                $ids=@($proc.Id)
                do {
                    $old=$ids.Count
                    $ids+=@($rows|Where-Object {$_.ParentProcessId -in $ids -and $_.ProcessId -notin $ids}|ForEach-Object {$_.ProcessId})
                } while($old -lt $ids.Count)
                $tree=Get-Process -Id $ids -ErrorAction SilentlyContinue
                $points+=@([pscustomobject]@{
                    sec=[math]::Round($clock.Elapsed.TotalSeconds,1)
                    processes=$tree.Count
                    privateMiB=[math]::Round(($tree|Measure-Object -Property PrivateMemorySize64 -Sum).Sum/1MB,1)
                    cpuSeconds=[math]::Round(($tree|Measure-Object -Property CPU -Sum).Sum,3)
                })
            }
        }
        if(!$proc.WaitForExit([int][math]::Max(0,1000*$seconds-$clock.ElapsedMilliseconds))){throw "Timeout in $name"}
        $data=Get-Content -LiteralPath "$dir/rust-preview.json" -Raw | ConvertFrom-Json
        if($proc.ExitCode -or $data.error){throw "Preview failed in $name $($data.error)"}
        [pscustomobject]@{scenario=$name;readyMs=$data.readyMs;elapsedMs=$clock.ElapsedMilliseconds;tree=$points;samples=$data.samples}
    } finally {
        if(!$proc.HasExited){$proc.Kill($true)}
        $proc.Dispose()
    }
}
$measurements=@(foreach($i in 1..$Runs){ Measure-Preview "cold-$i" '--ui-smoke' 35 })
if(!$SmokeOnly){$measurements+=Measure-Preview 'navigation' '--soak --quick-soak' 85}
$result=[ordered]@{version=$source.VersionInfo.ProductVersion;measurements=$measurements}
$result|ConvertTo-Json -Depth 7|Set-Content -LiteralPath "$batch/results.json" -Encoding utf8NoBOM
Write-Output "$batch/results.json"
$measurements|Select-Object scenario,readyMs,elapsedMs
$measurements[-1].tree|Format-Table
