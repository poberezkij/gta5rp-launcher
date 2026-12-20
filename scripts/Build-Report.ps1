#requires -Version 7.0
param([string]$PreviousTag, [switch]$Smoke)
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot
Push-Location $root
try {
    $dir=Join-Path $root 'out/check'
    $exe=Get-Item -LiteralPath "$dir/GTA5RP-Launcher.exe"
    $version=$exe.VersionInfo.ProductVersion
    if($version -notmatch '^\d+\.\d+\.\d+$'){throw 'Invalid EXE version'}
    if(!$PreviousTag) {
        $PreviousTag=git tag --merged HEAD --sort=-v:refname | Where-Object {
            $_ -match '^v\d+\.\d+\.\d+$' -and [version]$_.Substring(1) -lt [version]$version
        } | Select-Object -First 1
    }
    if($PreviousTag -and $PreviousTag -notmatch '^v\d+\.\d+\.\d+$'){throw 'Invalid comparison tag'}
    $cache=Join-Path $root 'obj/build-report'
    $baseline=Join-Path $cache 'metrics.json'
    $prior=$null
    if(Test-Path -LiteralPath $baseline) {
        $stored=Get-Content -LiteralPath $baseline -Raw | ConvertFrom-Json -AsHashtable
        if($stored.tag -eq $PreviousTag){$prior=$stored.sizes}
    }
    # The first tracked release predates the metrics cache. Counts in bytes,
    # from the signed v0.8.70 EXE, its runtime and the UI blobs at that tag.
    if(!$prior -and $PreviousTag -eq 'v0.8.70'){
        $prior=@{'GTA5RP-Launcher.exe'=19012096; 'orbit_core.dll'=17838080; 'WebView2Loader.dll'=160880
            'ui/legal/licenses.txt'=693609; 'ui/preview.js'=49133; 'ui/inter-latin-wght-normal.woff2'=48368}
    }
    $sizes=[ordered]@{'GTA5RP-Launcher.exe'=$exe.Length}
    foreach($name in 'orbit_core.dll','WebView2Loader.dll'){
        $sizes[$name]=(Get-Item -LiteralPath "obj/target/release/$name").Length
    }
    # Compare source sizes before bundling. Normalize CRLF so git checkout
    # options on a Windows runner cannot appear as a size regression.
    foreach($f in Get-ChildItem ui,src -Recurse -File) {
        $path=[IO.Path]::GetRelativePath($root,$f.FullName).Replace('\','/')
        $n=$f.Length
        if($f.Extension -in '.js','.ts','.svelte','.css','.txt','.svg','.html','.json'){
            $n=[Text.Encoding]::UTF8.GetByteCount([IO.File]::ReadAllText($f.FullName).Replace([string][char]13,''))
        }
        $sizes[$path]=$n
    }
    $top=$sizes.Keys | Where-Object { $_ -match '^(ui|src)/' } | Sort-Object -Property @{Expression={$sizes[$_]};Descending=$true},@{Expression={$_}} | Select-Object -First 5
    $fonts=@($sizes.Keys | Where-Object { $_ -match '^ui/(fonts/)?[^/]+\.woff2$' } | Sort-Object)
    $lines=@("## 5RP Launcher $version · Неофициальный",'')
    if($prior){$lines+="Сравнение с $PreviousTag. Размеры в байтах. Для ресурсов указаны размеры до упаковки."}
    else{$lines+="Сравнение пропущено. Нет сохранённых замеров для $PreviousTag."}
    $lines+=@('','| Файл | Текущая сборка | Предыдущая | Изменение |','| --- | ---: | ---: | ---: |')
    foreach($file in @('GTA5RP-Launcher.exe','orbit_core.dll','WebView2Loader.dll')+@($top | Where-Object {$_ -notin $fonts})+$fonts){
        $n=$sizes[$file]
        $before='—'
        $delta='—'
        if($prior -and $prior.Contains($file)){
            $before=[long]$prior[$file]
            $delta=($n-$before).ToString('+0;-0;0')
        }
        $label=$file -replace '[^a-zA-Z0-9._/-]','_'
        $lines+="| $label | $n | $before | $delta |"
    }
    $lines+=@('','### Короткие проверки','')
    if($Smoke){
        $ui=& "$PSScriptRoot/Test-UiSmoke.ps1"
        $lines+="* Окно соглашения готово за $($ui.readyMs) мс. Задержка тестового события $($ui.eventMs) мс."
        $lines+='* Проверены шесть разделов, переход от сохранённых данных к свежим и оба варианта диалога восстановления.'
    }else{$lines+='* Проверка окна пропущена. Запустите скрипт с параметром -Smoke.'}
    if($env:GITHUB_ACTIONS -eq 'true'){
        $lines+='* Обычная сборка CI пропускает сетевые проверки и два теста выпуска. Для них нужны подписанный индекс с файлами и предыдущий EXE. Эти проверки выполняются при подготовке релиза.'
    }
    New-Item -ItemType Directory -Force -Path $cache | Out-Null
    @{tag="v$version"; sizes=$sizes} | ConvertTo-Json -Depth 3 | Set-Content -LiteralPath $baseline -Encoding utf8NoBOM
    $lines | Set-Content -LiteralPath "$dir/build-report.md" -Encoding utf8NoBOM
    if($env:GITHUB_STEP_SUMMARY){ $lines | Add-Content -LiteralPath $env:GITHUB_STEP_SUMMARY -Encoding utf8NoBOM }
    $lines
}finally{Pop-Location}
