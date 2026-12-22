#requires -Version 7.2
param([string]$ArchiveDirectory)

$ErrorActionPreference = 'Stop'
if (-not $IsWindows -or [Runtime.InteropServices.RuntimeInformation]::OSArchitecture -ne 'X64') {
    throw 'Windows x64 required'
}
$tools = Get-Content -Raw -LiteralPath "$PSScriptRoot/AITools.json" | ConvertFrom-Json
$dest = New-Item -Path 'obj/ai-tools' -ItemType Directory -Force
foreach ($tool in $tools) {
    $exe = Join-Path $dest.FullName $tool.exe
    if (Test-Path -LiteralPath $exe) {
        if ((Get-FileHash -LiteralPath $exe).Hash -ne $tool.sha256) { throw "Unexpected file: $exe" }
        Write-Output "Verified $exe"
        continue
    }
    $zipName = Split-Path -Leaf $tool.url
    if ($ArchiveDirectory) {
        $zip = Join-Path $ArchiveDirectory $zipName
    } else {
        $zip = Join-Path $dest.FullName $zipName
        if (-not (Test-Path -LiteralPath $zip)) { Invoke-WebRequest -Uri $tool.url -OutFile $zip }
    }
    if ((Get-FileHash -LiteralPath $zip).Hash -ne $tool.archiveSha256) { throw "Bad SHA256: $zip" }
    $archive = [IO.Compression.ZipFile]::OpenRead($zip)
    try {
        $entry = $archive.GetEntry($tool.exe)
        $stream = $entry.Open()
        try {
            if ((Get-FileHash -InputStream $stream).Hash -ne $tool.sha256) { throw "Bad SHA256: $exe" }
        } finally { $stream.Dispose() }
        [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $exe, $false)
    } finally { $archive.Dispose() }
    Write-Output "Verified and installed $exe"
}
