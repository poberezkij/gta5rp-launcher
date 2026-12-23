function Get-ReviewSignals($Metrics, [long]$ExeBytes, [long]$DistBytes) {
    # Compare against a reviewed snapshot, never turn size or branch counts into hard limits.
    $base = Get-Content "$PSScriptRoot/ReviewBaseline.json" -Raw | ConvertFrom-Json -AsHashtable
    foreach($key in 'exeBytes','distBytes','crossFeatureEdges'){
        $now = @{exeBytes=$ExeBytes;distBytes=$DistBytes;crossFeatureEdges=$Metrics.crossFeatureEdges}[$key]
        if($now -gt $base[$key]){ "$key $($base[$key]) -> $now" }
    }
    foreach($entry in $Metrics.mostDecisions){
        $name=$entry.location -replace '@\d+$',''
        $before=$base.mostDecisions[$name]
        if(!$before -or $entry.decisions -gt $before){
            "Branch count $name $($before ?? 'outside previous top ten') -> $($entry.decisions)"
        }
    }
    foreach($group in $Metrics.identicalBodies){
        $names=($group -replace '@\d+$','') -join ', '
        if($names -notin $base.identicalBodies){ "Duplicate bodies $names" }
    }
}

function Get-PortableInputs([string]$File, [string]$Version) {
    [ordered]@{
        version = $Version
        sha256 = (Get-FileHash -LiteralPath $File -ErrorAction Stop).Hash
    }
}

function Read-PortableInputs([string]$File, [string]$Version, [string]$Receipt) {
    if (!(Test-Path -LiteralPath $Receipt)) { throw 'Run a full build before -PackageOnly' }
    $saved = Get-Content -LiteralPath $Receipt -Raw | ConvertFrom-Json
    $verified = Get-PortableInputs $File $Version
    foreach ($key in $verified.Keys) {
        if ($verified[$key] -cne $saved.$key) { throw "Stale package input ($key). Run a full build." }
    }
    $verified
}

function Get-CleanReleaseCommit([string]$Root) {
    $sha = git -C $Root rev-parse --verify HEAD
    if ($LASTEXITCODE -or $sha -cnotmatch '^[a-f0-9]{40}$') { throw 'Missing release commit' }
    $changes = git -C $Root status --porcelain --untracked-files=normal
    if ($LASTEXITCODE -or $changes) { throw 'Release checks require a clean working tree' }
    $sha
}

function Read-ReleaseIndex([string]$Path) {
    $file = Get-Item -LiteralPath $Path
    if (!$file.Length -or $file.Length -gt 1MB) { throw 'Invalid release index length' }
    Get-Content -LiteralPath $file.FullName -Raw -Encoding utf8 | ConvertFrom-Json
}

function Assert-VerifiedBuild($Record, [string]$Commit, [string]$Tag, [string]$File) {
    if ($Record.commit -cne $Commit -or $Record.tag -cne $Tag -or
        $Record.sha256 -cne (Get-FileHash -LiteralPath $File -ErrorAction Stop).Hash -or
        $Record.previous -cnotmatch '^v\d+\.\d+\.\d+$' -or
        [version]$Record.previous.Substring(1) -ge [version]$Tag.Substring(1)) {
        throw 'EXE, tag or commit differs from the verified release build. Run Check.ps1 -Release.'
    }
}

function Assert-PublishedPredecessor($Record, $Latest, [string]$RemoteCommit) {
    $files = @($Latest.assets | Where-Object name -CEQ 'GTA5RP-Launcher.exe')
    if (!$Latest.published_at -or $Latest.draft -ne $false -or $Latest.prerelease -ne $false -or
        $Latest.tag_name -cne $Record.previous -or $RemoteCommit -cnotmatch '^[a-f0-9]{40}$' -or
        $RemoteCommit -cne $Record.previousCommit -or $files.Count -ne 1 -or
        $files[0].state -cne 'uploaded' -or $Record.previousSha256 -notmatch '^[a-f0-9]{64}$' -or
        $files[0].digest -cne "sha256:$($Record.previousSha256.ToLowerInvariant())") {
        throw 'Latest public release differs from the tested predecessor. Refresh release files and tags, then rerun Check.ps1 -Release.'
    }
}

function Assert-WindowsRun($Run, [string]$Commit) {
    if (!$Run -or $Run.head_sha -cne $Commit -or $Run.head_branch -cne 'main' -or
        $Run.event -cne 'push' -or $Run.status -cne 'completed' -or $Run.conclusion -cne 'success') {
        throw "Windows CI must succeed on main for $Commit. Retry -Publish after the check completes."
    }
}

function Get-PreviousLauncherTag([string]$Version) {
    $tags = git tag --merged HEAD --sort=-v:refname
    if ($LASTEXITCODE) { throw 'Cannot read local release tags' }
    $tags | Where-Object {
        $_ -cmatch '^v\d+\.\d+\.\d+$' -and [version]$_.Substring(1) -lt [version]$Version
    } | Select-Object -First 1
}

function Read-SizeBaseline([string]$Path, [string]$Tag, [string]$Sha) {
    if ($Tag -and $Sha -and (Test-Path -LiteralPath $Path)) {
        $data = Get-Content -LiteralPath $Path -Raw | ConvertFrom-Json -AsHashtable
        if ($data.tag -ceq $Tag -and $data.commit -ceq $Sha) { return $data.sizes }
    }
}
