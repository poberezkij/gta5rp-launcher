#requires -Version 7.0
param([string]$PreviousTag, [switch]$Smoke, [string]$Measurements)
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot
Push-Location $root
try {
    . ./scripts/Build-Checks.ps1
    $dir=Join-Path $root 'out/check'
    $exe=Get-Item -LiteralPath "$dir/GTA5RP-Launcher.exe"
    $version=$exe.VersionInfo.ProductVersion
    if($version -notmatch '^\d+\.\d+\.\d+$'){throw 'Invalid EXE version'}
    if(!$PreviousTag) { $PreviousTag=Get-PreviousLauncherTag $version }
    if($PreviousTag -and $PreviousTag -notmatch '^v\d+\.\d+\.\d+$'){throw 'Invalid comparison tag'}
    $cache=Join-Path $root 'obj/build-report'
    $sha=git rev-parse --verify HEAD
    if($LASTEXITCODE){throw 'Unable to identify current commit'}
    $prior=$null
    if($PreviousTag) {
        $previousSha=git rev-parse --verify "refs/tags/$PreviousTag^{commit}"
        if($LASTEXITCODE){throw 'Unable to resolve comparison tag'}
        $prior=Read-SizeBaseline "$cache/$previousSha.json" $PreviousTag $previousSha
    }
    $sizes=[ordered]@{'GTA5RP-Launcher.exe'=$exe.Length}
    foreach($name in 'orbit_core.dll','WebView2Loader.dll'){
        $sizes[$name]=(Get-Item -LiteralPath "obj/target/release/$name").Length
    }
    $sizes['dist/total']=0L
    foreach($f in Get-ChildItem dist -Recurse -File) {
        $sizes['dist/total']+=$f.Length
        $sizes['dist/'+$f.Extension.TrimStart('.')]+=$f.Length
    }
    $artifacts=@($sizes.Keys)
    # Compare source sizes before bundling. Normalize CRLF so git checkout
    # options on a Windows runner cannot appear as a size regression.
    foreach($f in Get-ChildItem ui,src -Recurse -File) {
        $path=[IO.Path]::GetRelativePath($root,$f.FullName).Replace('\','/')
        if($path -match '(^|/)(__tests__|tests?|preview)/|\.(test|spec)\.') { continue }
        $n=$f.Length
        if($f.Extension -in '.js','.ts','.svelte','.css','.txt','.svg','.html','.json'){
            $n=[Text.Encoding]::UTF8.GetByteCount([IO.File]::ReadAllText($f.FullName).Replace([string][char]13,''))
        }
        $sizes[$path]=$n
    }
    $top=$sizes.Keys | Where-Object { $_ -match '^(ui|src)/' } | Sort-Object -Property @{Expression={$sizes[$_]};Descending=$true},@{Expression={$_}} | Select-Object -First 5
    $fonts=@($sizes.Keys | Where-Object { $_ -match '^ui/(fonts/)?[^/]+\.woff2$' } | Sort-Object)
    $lines=@("## 5RP Launcher $version · Неофициальный",'')
    if($prior){$lines+="Сравнение с $PreviousTag ($previousSha). Размеры в байтах."}
    else{$lines+="Сравнение пропущено. Нет сохранённых замеров для $PreviousTag."}
    $table=@('','| Файл | Текущая сборка | Предыдущая | Изменение |','| --- | ---: | ---: | ---: |')
    $lines+=@('','### EXE, библиотеки и сборка Vite (байт)','','Размеры вложенных файлов с EXE не суммируются.')+$table
    $sources=@($top | Where-Object {$_ -notin $fonts})+$fonts
    foreach($file in $artifacts+$sources){
        if($file -eq $sources[0]) { $lines+=@('','### Исходники и шрифты до сборки (байт)')+$table }
        $n=$sizes[$file]
        $before='—'
        $delta='—'
        if($prior -and $prior.Contains($file)){
            $before=[long]$prior[$file]
            $delta=($n-$before).ToString('+0;-0;0')
        }
        $label=$file -replace '[^a-zA-Z0-9._/-]',''
        $lines+="| $label | $n | $before | $delta |"
    }
    $lines+=@('','### Память дерева процессов (МиБ)','')
    $current=@{tag="v$version";commit=$sha;sizes=$sizes}
    if($Measurements){
        $sample=Get-Content -LiteralPath $Measurements -Raw | ConvertFrom-Json
        if($sample.sha256 -cne (Get-FileHash -LiteralPath $exe.FullName).Hash){throw 'Memory samples are for another EXE'}
        $current.sample=$sample
        $lines+=@('| Сценарий | Пик физической памяти (private working set) | Пик выделенной памяти (private bytes) |','| --- | ---: | ---: |')
        foreach($run in $sample.measurements){
            if(!$run.tree.Count){continue}
            $resident=($run.tree.residentMiB | Measure-Object -Maximum).Maximum
            $private=($run.tree.privateMiB | Measure-Object -Maximum).Maximum
            $lines+="| $($run.scenario) | $($resident ?? '—') | $($private ?? '—') |"
        }
        $starts=@($sample.measurements | Where-Object { $_.scenario -match '^(cold|profile|repeat)-\d+$' })
        if($starts.Count){
            $lines+=@('','### Запуск в одноразовых профилях, мс','',
                '| Сценарий | До main | Подготовка DLL | Загрузка DLL | До навигации | Документ | От запроса до готовности соглашения |',
                '| --- | ---: | ---: | ---: | ---: | ---: | ---: |')
            foreach($s in $starts){
                $lines+="| $($s.scenario) | $($s.entryMs ?? '—') | $($s.prepareMs ?? '—') | $($s.loadLibraryMs ?? '—') | $($s.nativeToDocumentMs ?? '—') | $($s.documentMs ?? '—') | $($s.toWindowMs ?? '—') |"
            }
        }
        if($prior){
            $baseline=(Get-Content -LiteralPath "$cache/$previousSha.json" -Raw | ConvertFrom-Json).sample
            if($baseline){
                $baseline | ConvertTo-Json -Depth 10 | Set-Content "$dir/previous-measurements.json" -Encoding utf8NoBOM
                $delta=./scripts/Compare-Measurements.ps1 "$dir/previous-measurements.json" $Measurements
                $lines+=@('','### Изменения по сопоставимым сценариям','','Рост требует проверки на той же машине. Разные раннеры могут давать разный результат.','','| Метрика | Было | Стало | Изменение, % |','| --- | ---: | ---: | ---: |')
                foreach($d in $delta){
                    $lines+="| $($d.Metric) | $($d.Before) | $($d.After) | $($d.DeltaPercent) |"
                    if($d.DeltaPercent -gt 0){Write-Warning "$($d.Metric) +$($d.DeltaPercent)% vs $PreviousTag"}
                }
            }else{$lines+='';$lines+='В предыдущем отчёте нет замеров времени и памяти.'}
        }
    }else{$lines+='Замеры памяти не приложены. Используйте -Measurements с результатом Measure-Launcher.ps1.'}
    $lines+=@('','### Короткие проверки','')
    if($Smoke){
        $ui=& "$PSScriptRoot/Test-UiSmoke.ps1"
        $lines+="* Окно соглашения готово за $($ui.readyMs) мс. Задержка тестового события $($ui.eventMs) мс."
        $lines+='* Проверены шесть разделов, переход от сохранённых данных к свежим и оба варианта диалога восстановления.'
    }else{$lines+='* Проверка окна пропущена. Запустите скрипт с параметром -Smoke.'}
    if($env:GITHUB_ACTIONS -eq 'true'){
        $lines+='* В CI установка, перезапуск и локальный откат проверяются отдельным шагом. Живой игровой сервер и доступность GitHub Releases здесь не проверяются.'
    }
    New-Item -ItemType Directory -Force -Path $cache | Out-Null
    $changes=git status --porcelain --untracked-files=normal
    if($LASTEXITCODE){throw 'Unable to check working tree for size report'}
    $verifiedPath="$dir/verified-build.json"
    $sameCommit=$env:GITHUB_ACTIONS -eq 'true' -and $env:GITHUB_SHA -ceq $sha
    if(!$sameCommit -and (Test-Path -LiteralPath $verifiedPath)){
        $record=Get-Content -LiteralPath $verifiedPath -Raw | ConvertFrom-Json
        $sameCommit=$record.commit -ceq $sha -and $record.sha256 -ceq (Get-FileHash -LiteralPath $exe.FullName).Hash
    }
    if(!$changes -and $sameCommit){
        $current | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath "$cache/$sha.json" -Encoding utf8NoBOM
    }else{$lines+='* Базовые замеры сохраняются на чистом дереве после Check.ps1 -Release или в CI.'}
    $lines | Set-Content -LiteralPath "$dir/build-report.md" -Encoding utf8NoBOM
    if($env:GITHUB_STEP_SUMMARY){ $lines | Add-Content -LiteralPath $env:GITHUB_STEP_SUMMARY -Encoding utf8NoBOM }
    $lines
}finally{Pop-Location}
