#Requires -Version 7.2
param([Parameter(Mandatory)][string]$Before,[Parameter(Mandatory)][string]$After)
$ErrorActionPreference='Stop'
function Get-StartupMedian([double[]]$Values){
    $sorted=@($Values | Sort-Object)
    ($sorted[[Math]::Floor(($sorted.Count-1)/2)]+$sorted[[Math]::Floor($sorted.Count/2)])/2
}
function Read-MeasurementSet([string]$File){
    $report=Get-Content -LiteralPath $File -Raw | ConvertFrom-Json
    if($report.sha256 -notmatch '^[0-9a-f]{64}$'){ throw "Missing executable digest in $File" }
    $values=@{}
    $loads=@{}
    $cold=@()
    foreach($sample in $report.measurements){
        if($sample.scenario -match '^cold-\d+$'){
            if($sample.readyMs -le 0){throw 'Missing readyMs'}
            $cold += $sample
        } elseif($sample.tree.Count) {
            if($sample.scenario -in 'navigation','home','loaded-tray'){
                $bytes=@(foreach($feed in 'servers','project','patches'){ [long]$sample.feedBytes.$feed })
                $loads[$sample.scenario]=if(!($bytes -le 0).Count){$bytes -join '/'}
            }
            $peak=($sample.tree.privateMiB | Measure-Object -Maximum).Maximum
            if($peak -le 0){throw 'Missing private memory sample'}
            $values["$($sample.scenario).peakPrivateMiB"]=$peak
            foreach($metric in 'residentMiB','cpuSeconds'){
                $high=($sample.tree.$metric | Measure-Object -Maximum).Maximum
                if($null -ne $high){$values["$($sample.scenario).max.$metric"]=$high}
            }
        }
    }
    if(!$cold.Count){throw 'No cold starts'}
    foreach($key in 'ReadyMs','StartCallMs','CoreToProfileMs','EntryMs','PrepareMs','LoadLibraryMs','NativeToDocumentMs','DocumentMs','ToWindowMs'){
        $times=@(foreach($row in $cold){if($null -ne $row.$key){[double]$row.$key}})
        if($times.Count -eq $cold.Count){$values["cold.median$key"]=Get-StartupMedian $times}
    }
    [pscustomobject]@{Digest=$report.sha256;Values=$values;Loads=$loads;Runs=$cold.Count;NavigationSeconds=($report.navigationSeconds ?? 50)}
}
$a=Read-MeasurementSet $Before
$b=Read-MeasurementSet $After
if($a.Digest -eq $b.Digest){Write-Warning 'Same EXE. This comparison measures repeatability.'}
if($a.Values.ContainsKey('navigation.peakPrivateMiB') -and $b.Values.ContainsKey('navigation.peakPrivateMiB') -and
   $a.NavigationSeconds -ne $b.NavigationSeconds){throw 'Use the same navigation duration'}
if($a.Runs -ne $b.Runs){throw 'Use the same number of cold runs'}
$skip=@(foreach($scenario in $a.Loads.Keys){
    if(!$a.Loads[$scenario] -or $a.Loads[$scenario] -ne $b.Loads[$scenario]){
        Write-Warning "Skipping $scenario with different or incomplete feed sizes"
        $scenario
    }
})
foreach($name in (@($a.Values.Keys)+@($b.Values.Keys) | Sort-Object -Unique)){
    if($name.Split('.')[0] -in $skip){continue}
    if(!$a.Values.ContainsKey($name) -or !$b.Values.ContainsKey($name)){
        Write-Warning "Skipping unmatched scenario $name"
        continue
    }
    $old=$a.Values[$name]
    $new=$b.Values[$name]
    [pscustomobject]@{Metric=$name;Before=$old;After=$new;DeltaPercent=if($old -gt 0){[Math]::Round(100*($new-$old)/$old,2)}}
}
