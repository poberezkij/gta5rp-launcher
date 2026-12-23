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
    $cold=@()
    $startTimes=@()
    foreach($sample in $report.measurements){
        if($sample.scenario -match '^cold-\d+$'){
            if($sample.readyMs -le 0){throw 'Missing readyMs'}
            $cold += [double]$sample.readyMs
            if ($null -ne $sample.startCallMs) { $startTimes += [double]$sample.startCallMs }
        } elseif($sample.tree.Count) {
            $peak=($sample.tree.privateMiB | Measure-Object -Maximum).Maximum
            if($peak -le 0){throw 'Missing private memory sample'}
            $values["$($sample.scenario).peakPrivateMiB"]=$peak
        }
    }
    if(!$cold.Count){throw 'No cold starts'}
    $values['cold.medianReadyMs']=Get-StartupMedian $cold
    if ($startTimes.Count -eq $cold.Count) { $values['cold.medianStartCallMs']=Get-StartupMedian $startTimes }
    [pscustomobject]@{Digest=$report.sha256;Values=$values;Runs=$cold.Count;NavigationSeconds=($report.navigationSeconds ?? 50)}
}
$a=Read-MeasurementSet $Before
$b=Read-MeasurementSet $After
if($a.Digest -eq $b.Digest){Write-Warning 'Same EXE. This comparison measures repeatability.'}
if($a.Values.ContainsKey('navigation.peakPrivateMiB') -and $b.Values.ContainsKey('navigation.peakPrivateMiB') -and
   $a.NavigationSeconds -ne $b.NavigationSeconds){throw 'Use the same navigation duration'}
if($a.Runs -ne $b.Runs){throw 'Use the same number of cold runs'}
foreach($name in (@($a.Values.Keys)+@($b.Values.Keys) | Sort-Object -Unique)){
    if(!$a.Values.ContainsKey($name) -or !$b.Values.ContainsKey($name)){
        Write-Warning "Skipping unmatched scenario $name"
        continue
    }
    $old=$a.Values[$name]
    $new=$b.Values[$name]
    [pscustomobject]@{Metric=$name;Before=$old;After=$new;DeltaPercent=if($old -gt 0){[Math]::Round(100*($new-$old)/$old,2)}}
}
