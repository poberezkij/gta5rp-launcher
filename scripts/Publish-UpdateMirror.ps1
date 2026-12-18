#Requires -Version 7.2
[CmdletBinding(SupportsShouldProcess)]
param(
    [Parameter(Mandatory)][ValidatePattern('^[a-zA-Z0-9_][a-zA-Z0-9_.-]*@[a-zA-Z0-9][a-zA-Z0-9.-]*$')][string]$Target,
    [Parameter(Mandatory)][ValidatePattern('^v[0-9]+\.[0-9]+\.[0-9]+$')][string]$Tag,
    [ValidateRange(1,65535)][int]$Port = 22,
    [string]$KnownHostsFile
)
$ErrorActionPreference = 'Stop'
if (!$PSCmdlet.ShouldProcess($Target, "Stage signed mirror through $Tag")) {return}
$stage = & (Join-Path $PSScriptRoot 'New-UpdateMirror.ps1') -Tag $Tag
$opts = @('-o','StrictHostKeyChecking=yes','-o','BatchMode=yes','-o','ConnectTimeout=12')
if ($KnownHostsFile) {
    $known = (Resolve-Path -LiteralPath $KnownHostsFile).Path
    $opts += @('-o', "UserKnownHostsFile=`"$known`"")
}
$checks = foreach ($file in Get-ChildItem -LiteralPath $stage -File -Recurse) {
    $path = [IO.Path]::GetRelativePath($stage,$file.FullName).Replace('\','/')
    if ($path -cnotmatch '^(index\.json|v[0-9]+\.[0-9]+\.[0-9]+/GTA5RP-Launcher\.exe)\z') {throw "Unexpected file: $path"}
    (Get-FileHash -LiteralPath $file.FullName).Hash.ToLowerInvariant() + '  ' + $path
}
$root = '/srv/gta5rp-updates'
$incoming = '.incoming-' + [guid]::NewGuid().ToString('N')
# Stage outside /launcher. The web server has no route to the incoming directory.
& scp @opts -P $Port -r $stage "${Target}:$root/$incoming"
if ($LASTEXITCODE) {throw "Upload failed. Check $root/$incoming"}
$promote = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'stage-mirror.sh') -Raw
$promote = $promote.Replace('@INCOMING@',$incoming).Replace('@TAG@',$Tag).Replace('@CHECKS@',($checks -join "`n"))
# Suppress CRLF conversion when Windows streams the script to the remote shell.
$promote.Replace("`r",'') | ssh @opts -p $Port $Target 'tr -d "\r" | sh -eu'
if ($LASTEXITCODE) {throw "Mirror not confirmed. Check $root/$incoming"}
Write-Host "Mirror verified through $Tag"
