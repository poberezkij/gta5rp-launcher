#Requires -Version 7.2
# Timings and private memory of disposable WebView2 profiles. Never start the game.
param([Parameter(Mandatory)][string]$File, [ValidateRange(1,7)][int]$Runs=3, [switch]$SmokeOnly, [switch]$Tray, [switch]$TrayStartup, [switch]$HomePage, [switch]$LoadedTray,
    [ValidateSet(50,300,3600)][int]$NavigationSeconds=50, [switch]$RepeatStartup, [switch]$Gpu,
    [ValidateRange(500,5000)][int]$SampleIntervalMs=4500)
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot
$batch=New-Item -ItemType Directory -Path "$root/out/check/measure-$([guid]::NewGuid().ToString('N'))"
$source=Get-Item -LiteralPath $File
$digest=(Get-FileHash -LiteralPath $source.FullName).Hash
function Get-WebViewGpuSample([int]$ProcessId) {
    # Only the GPU process belonging to the measured WebView. Never store
    # process IDs, adapter names, command lines or other applications' counts.
    try {
        $engines=@(Get-CimInstance Win32_PerfRawData_GPUPerformanceCounters_GPUEngine -Filter "Name LIKE 'pid_${ProcessId}_luid_%'" -Property Name,RunningTime,Timestamp_Sys100NS -ErrorAction Stop |
            Where-Object { $_.Name.StartsWith("pid_${ProcessId}_") })
        if ($engines.Count) {
            return [pscustomobject]@{
                running=($engines | Measure-Object RunningTime -Sum).Sum
                clock=$engines[0].Timestamp_Sys100NS
                engines=$engines.Count
            }
        }
    } catch { return $null }
}
function Measure-Preview([string]$name,[string]$flags,[int]$seconds,[string]$reuseExe,[string]$reuseProfile){
    $dir=(New-Item -ItemType Directory -Path "$batch/$name").FullName
    $exe=$reuseExe
    if(!$exe){
        $exe=Join-Path $dir 'GTA5RP-Launcher.exe'
        Copy-Item -LiteralPath $source.FullName -Destination $exe
    }
    if((Get-FileHash -LiteralPath $exe).Hash -cne $digest){throw 'EXE changed during measurement'}
    $start=[Diagnostics.ProcessStartInfo]::new($exe)
    $start.UseShellExecute=$false
    $start.WindowStyle='Hidden'
    $start.Arguments="--preview $flags"
    $start.WorkingDirectory=$dir
    $profileDir=if($reuseProfile){$reuseProfile}else{$dir}
    $start.Environment['APPDATA']=$profileDir
    $start.Environment['LOCALAPPDATA']=$profileDir
    $request=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $clock=[Diagnostics.Stopwatch]::StartNew()
    $proc=[Diagnostics.Process]::Start($start)
    $startCallMs=$clock.ElapsedMilliseconds
    $points=@()
    $lastGpu=$null
    $lastGpuId=$null
    try {
        if ($name -in 'navigation','tray','tray-start','home','loaded-tray') {
            # Include only this EXE and its own WebView2 descendants.
            while(!$proc.WaitForExit($SampleIntervalMs) -and $clock.Elapsed.TotalSeconds -lt $seconds){
                $rows=Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" -Property ParentProcessId,ProcessId,CommandLine
                $ids=@($proc.Id)
                do {
                    $old=$ids.Count
                    $ids+=@($rows|Where-Object {$_.ParentProcessId -in $ids -and $_.ProcessId -notin $ids}|ForEach-Object {$_.ProcessId})
                } while($old -lt $ids.Count)
                $tree=Get-Process -Id $ids -ErrorAction SilentlyContinue
                # Private bytes count committed pages. The private working set counts
                # only resident pages. Never persist process IDs or command lines.
                $resident = @{}
                foreach($r in (Get-CimInstance Win32_PerfRawData_PerfProc_Process -Filter "Name like 'msedgewebview2%' OR Name like 'GTA5RP-Launcher%'" -Property IDProcess,WorkingSetPrivate)) {
                    if ($r.IDProcess -in $ids) { $resident[[int]$r.IDProcess]=[long]$r.WorkingSetPrivate }
                }
                $gpuId=$null
                $components = @(foreach ($p in $tree) {
                    $role = 'launcher'
                    if ($p.Id -ne $proc.Id) {
                        $role = 'browser'
                        $line = ($rows | Where-Object ProcessId -eq $p.Id).CommandLine
                        if ($line -match '--type=([a-z-]+)') { $role=$Matches[1] }
                        if ($role -eq 'gpu-process') { $gpuId=$p.Id }
                    }
                    [pscustomobject]@{
                        role=$role
                        privateMiB=[math]::Round($p.PrivateMemorySize64/1MB,1)
                        residentMiB=if($resident.ContainsKey($p.Id)){[math]::Round($resident[$p.Id]/1MB,1)}
                    }
                })
                $points+=@([pscustomobject]@{
                    components=$components
                    residentMiB=if($resident.Count -eq $tree.Count){[math]::Round(($resident.Values | Measure-Object -Sum).Sum/1MB,1)}
                    sec=[math]::Round($clock.Elapsed.TotalSeconds,1)
                    processes=$tree.Count
                    privateMiB=[math]::Round(($tree|Measure-Object -Property PrivateMemorySize64 -Sum).Sum/1MB,1)
                    cpuSeconds=[math]::Round(($tree|Measure-Object -Property CPU -Sum).Sum,3)
                })
                if ($Gpu) {
                    $current=if ($gpuId) { Get-WebViewGpuSample $gpuId }
                    # Engine times overlap. Their sum is not device utilization.
                    $ratio=if ($current -and $lastGpu -and $lastGpuId -eq $gpuId -and
                        $current.engines -eq $lastGpu.engines -and $current.clock -gt $lastGpu.clock -and
                        $current.running -ge $lastGpu.running) {
                        [math]::Round(100*($current.running-$lastGpu.running)/($current.clock-$lastGpu.clock),3)
                    }
                    $points[-1] | Add-Member -NotePropertyName gpuEnginePercent -NotePropertyValue $ratio
                    $lastGpu=$current
                    $lastGpuId=$gpuId
                }
            }
        }
        if(!$proc.WaitForExit([int][math]::Max(0,1000*$seconds-$clock.ElapsedMilliseconds))){throw "Timeout in $name"}
        $data=Get-Content -LiteralPath "$dir/rust-preview.json" -Raw | ConvertFrom-Json
        if($proc.ExitCode -or $data.error){throw "Preview failed in $name $($data.error)"}
        if ($name -in 'tray','loaded-tray' -and (!$data.traySuspended -or !$data.trayResumed)) {throw "WebView2 suspension or resume was not confirmed"}
        if ($name -eq 'loaded-tray' -and !$data.budgetRestored) {throw 'Expected a real input and a visible server list before hiding'}
        if ($name -eq 'home') {
            if (!$data.budgetRestored) { throw 'WebView2 did not confirm LOW followed by NORMAL after user input' }
            # Discard any sample taken during the final wake-up and page transition.
            $points = @($points | Where-Object { $_.sec -lt 27 })
        }
        if ($name -eq 'tray-start') {
            # The launcher waits 11 s before the first simulated double activation.
            # Ignore later samples, which can include a fully started browser.
            $points = @($points | Where-Object { $_.sec -lt 11 })
            if (!$points.Count -or @($points | Where-Object { $_.processes -ne 1 -or !$_.residentMiB }).Count) {
                throw 'Expected only the native tray process before opening the window'
            }
        }
        $elapsed = $clock.ElapsedMilliseconds
        $feeds = $null
        if ($name -in 'navigation','home','loaded-tray') {
            # No cache is shared between runs. Empty pages can look much faster.
            $feeds = [ordered]@{}
            foreach ($feed in 'servers','project','patches') {
                $filePath = Join-Path $dir "GTA5RP Launcher/PreviewCache/$feed.json"
                $feeds[$feed] = if (Test-Path -LiteralPath $filePath -PathType Leaf) {
                    (Get-Item -LiteralPath $filePath).Length
                } else { 0 }
            }
            if ($feeds.Values -contains 0) {
                Write-Warning 'Incomplete preview workload. Do not compare CPU or memory to a populated run.'
            }
        }
        # Disposable profiles only. File timestamps bound an interval, not CPU time or a single function.
        $coreToProfileMs=$null
        if ($name -like 'cold-*') {
            $core=@(Get-ChildItem "$dir/GTA5RP Launcher/Runtime/*/orbit_core.dll" -File -ErrorAction SilentlyContinue)
            $web=Get-Item -LiteralPath "$dir/GTA5RP Launcher/TauriPreview" -ErrorAction SilentlyContinue
            if($core.Count -eq 1 -and $web -and $web.CreationTimeUtc -ge $core[0].LastWriteTimeUtc){
                $coreToProfileMs=[math]::Round(($web.CreationTimeUtc-$core[0].LastWriteTimeUtc).TotalMilliseconds)
            }
        }
        $sample=[ordered]@{scenario=$name;startCallMs=$startCallMs;readyMs=$data.readyMs;coreToProfileMs=$coreToProfileMs;elapsedMs=$elapsed;tree=$points;samples=$data.samples;feedBytes=$feeds;wakeMs=$data.wakeMs;budgetRestored=$data.budgetRestored}
        if ($null -ne $data.httpBodyBytes) { $sample.httpBodyBytes=$data.httpBodyBytes }
        if ($null -ne $data.homeReadyMs) { $sample.homeReadyMs=$data.homeReadyMs }
        # Older binaries do not emit bootstrap stages. Process.Start can overlap main().
        $boot=$data.bootstrap
        $linked=$boot.kind -ceq 'linked'
        if($boot.entryUtcMs -gt 0 -and ($linked -or ($null -ne $boot.prepareMs -and $null -ne $boot.loadLibraryMs))){
            if(!$linked){
                $sample.prepareMs=$boot.prepareMs
                $sample.loadLibraryMs=$boot.loadLibraryMs
            }
            $entry=$boot.entryUtcMs-$request
            if($entry -ge 0 -and $entry+$data.readyMs -le $elapsed+20){
                $sample.entryMs=$entry
                $sample.toWindowMs=$entry+$data.readyMs
            }
            if($null -ne $data.documentMs){
                $sample.documentMs=$data.documentMs
                $sample.nativeToDocumentMs=$data.readyMs-$data.documentMs
                if(!$linked){ $sample.nativeToDocumentMs-=$boot.prepareMs+$boot.loadLibraryMs }
            }
        }
        [pscustomobject]$sample
    } finally {
        if(!$proc.HasExited){$proc.Kill($true)}
        $proc.Dispose()
    }
}
$measurements=@(foreach($i in 1..$Runs){
    Measure-Preview "cold-$i" '--ui-smoke --startup-timing' 35
    if($RepeatStartup){
        # One file at a fixed path. Each pair gets one fresh and one reused profile.
        $fixed="$batch/cold-1/GTA5RP-Launcher.exe"
        Measure-Preview "profile-$i" '--ui-smoke --startup-timing' 35 $fixed
        Measure-Preview "repeat-$i" '--ui-smoke --startup-timing' 35 $fixed "$batch/profile-$i"
    }
})
if(!$SmokeOnly){
    $flags=switch ($NavigationSeconds) {
        50 { '--soak --quick-soak' }
        300 { '--soak --short-soak' }
        3600 { '--soak' }
    }
    $measurements+=Measure-Preview 'navigation' $flags ($NavigationSeconds+35)
}
if($HomePage){$measurements+=Measure-Preview 'home' '--soak --quick-soak --home-soak' 48}
if($Tray){$measurements+=Measure-Preview 'tray' '--ui-smoke --tray-smoke' 66}
if($LoadedTray){$measurements+=Measure-Preview 'loaded-tray' '--soak --quick-soak --home-soak --tray-smoke' 98}
if($TrayStartup){$measurements+=Measure-Preview 'tray-start' '--ui-smoke --tray-start-smoke' 46}
$result=[ordered]@{version=$source.VersionInfo.ProductVersion;sha256=$digest;sampleIntervalMs=$SampleIntervalMs;measurements=$measurements}
if(!$SmokeOnly){$result.navigationSeconds=$NavigationSeconds}
$result|ConvertTo-Json -Depth 8|Set-Content -LiteralPath "$batch/results.json" -Encoding utf8NoBOM
Write-Output "$batch/results.json"
$measurements|Format-Table scenario,startCallMs,entryMs,prepareMs,loadLibraryMs,nativeToDocumentMs,documentMs,readyMs,toWindowMs,elapsedMs
$measurements[-1].tree|Format-Table sec,processes,privateMiB,residentMiB,cpuSeconds
