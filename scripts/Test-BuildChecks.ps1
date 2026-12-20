#Requires -Version 7.2
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/Build-Checks.ps1"
. "$PSScriptRoot/Release-Download.ps1"

function Assert-Rejection([scriptblock]$Operation, [string]$Expected) {
    try { & $Operation } catch {
        if ($_.Exception.Message.Contains($Expected)) { return }
        throw
    }
    throw "Expected rejection containing $Expected"
}

$temp = [IO.Path]::Combine([IO.Path]::GetTempPath(), 'launcher-build-' + [guid]::NewGuid().ToString('N'))
$null = New-Item -ItemType Directory -Path $temp
try {
    $version = '1.0.2'
    $id = "launcher@$version"
    $null = New-Item -ItemType Directory -Path "$temp/actual","$temp/other"
    Set-Content -LiteralPath "$temp/actual/libresource.a" -Value 'right resource'
    Set-Content -LiteralPath "$temp/other/libresource.a" -Value 'wrong resource'
    $events = @(
        @{reason='build-script-executed';package_id=$id;out_dir="$temp/actual"}
        @{reason='build-script-executed';package_id="other@$version";out_dir="$temp/other"}
    )
    $resource = Get-LauncherResource $events $id
    if ((Get-Content -LiteralPath $resource) -cne 'right resource') { throw 'Wrong Cargo resource' }
    Assert-Rejection { Get-LauncherResource ($events + $events) $id } 'Expected one launcher'
    foreach ($dll in 'orbit_core.dll','WebView2Loader.dll') { Set-Content -LiteralPath "$temp/$dll" -Value $dll }
    $receipt = "$temp/inputs.json"
    Get-PortableInputs $temp $version $resource | ConvertTo-Json | Set-Content -LiteralPath $receipt
    $null = Read-PortableInputs $temp $version $receipt
    Set-Content -LiteralPath $resource -Value 'changed'
    Assert-Rejection { Read-PortableInputs $temp $version $receipt } 'Stale package input'

    $file = "$temp/test.exe"
    Set-Content -LiteralPath $file -Value 'original'
    $sha = 'a' * 40
    $tag = "v$version"
    $record = @{commit=$sha; tag=$tag; sha256=(Get-FileHash -LiteralPath $file).Hash; previous='v1.0.0'}
    Assert-VerifiedBuild $record $sha $tag $file
    Assert-Rejection { Assert-VerifiedBuild $record ('b' * 40) $tag $file } 'verified release build'
    Set-Content -LiteralPath $file -Value 'same version, different binary'
    Assert-Rejection { Assert-VerifiedBuild $record $sha $tag $file } 'verified release build'

    $record.previousSha256 = 'D' * 64
    $record.previousCommit = 'c' * 40
    $published = @{
        tag_name='v1.0.0'; published_at='2026-01-01'; draft=$false; prerelease=$false
        assets=@(@{name='GTA5RP-Launcher.exe'; digest='sha256:' + ('d' * 64); state='uploaded'})
    }
    Assert-PublishedPredecessor $record $published $record.previousCommit
    Assert-Rejection { Assert-PublishedPredecessor $record $published $sha } 'tested predecessor'
    $published.tag_name='v1.0.1'
    Assert-Rejection { Assert-PublishedPredecessor $record $published $record.previousCommit } 'tested predecessor'
    $published.tag_name='v1.0.0'
    $published.assets[0].digest='sha256:' + ('e' * 64)
    Assert-Rejection { Assert-PublishedPredecessor $record $published $record.previousCommit } 'tested predecessor'

    $inputFile = [IO.MemoryStream]::new([byte[]]::new(65537))
    $outputFile = [IO.MemoryStream]::new()
    $deadline = [Threading.CancellationTokenSource]::new()
    try {
        Assert-Rejection { Copy-LimitedReleaseStream $inputFile $outputFile 65536 65537 $deadline.Token } 'Invalid release asset length'
        if ($inputFile.Position) { throw 'Read body with oversized Content-Length' }
        Assert-Rejection { Copy-LimitedReleaseStream $inputFile $outputFile 65536 $null $deadline.Token } 'exceeds size limit'
        if ($outputFile.Length -gt 65536) { throw 'Wrote over the download limit' }
        $inputFile.Position = 0
        $outputFile.SetLength(0)
        Copy-LimitedReleaseStream $inputFile $outputFile 65537 65537 $deadline.Token
        if ($outputFile.Length -ne 65537) { throw 'Valid download was truncated' }
        $inputFile.Position = 0
        Assert-Rejection { Copy-LimitedReleaseStream $inputFile $outputFile 65538 65538 $deadline.Token } 'Incomplete release download'
        $inputFile.Position = 0
        $deadline.Cancel()
        Assert-Rejection { Copy-LimitedReleaseStream $inputFile $outputFile 65537 $null $deadline.Token } 'deadline exceeded'
    } finally {
        $inputFile.Dispose()
        $outputFile.Dispose()
        $deadline.Dispose()
    }
    $run = @{head_sha=$sha;head_branch='main';event='push';status='completed';conclusion='success'}
    Assert-WindowsRun $run $sha
    Assert-Rejection { Assert-WindowsRun $run ('b' * 40) } 'Windows CI'
    $run.status='in_progress'
    Assert-Rejection { Assert-WindowsRun $run $sha } 'Windows CI'
    $run.status='completed'
    $run.conclusion='failure'
    Assert-Rejection { Assert-WindowsRun $run $sha } 'Windows CI'
    Assert-Rejection { Assert-WindowsRun $null $sha } 'Windows CI'

    $baseline = "$temp/metrics.json"
    @{tag=$tag;commit=$sha;sizes=@{exe=123}} | ConvertTo-Json | Set-Content -LiteralPath $baseline
    if ((Read-SizeBaseline $baseline $tag $sha).exe -ne 123) { throw 'Missing verified baseline' }
    if (Read-SizeBaseline $baseline $tag ('b' * 40)) { throw 'Accepted different baseline SHA' }
    Write-Host 'Build inputs, release manifest, published predecessor, download limits, Windows CI and comparison baseline passed.'
} finally {
    $resolved = (Resolve-Path -LiteralPath $temp).Path
    if ((Split-Path $resolved) -eq [IO.Path]::TrimEndingDirectorySeparator([IO.Path]::GetTempPath()) -and
        (Split-Path $resolved -Leaf) -cmatch '^launcher-build-[0-9a-f]{32}$') {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
