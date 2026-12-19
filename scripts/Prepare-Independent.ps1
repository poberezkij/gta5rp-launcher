#requires -Version 7.0
# Create a separate build tree. Never package, sign or publish it as an official release.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$stage = (New-Item -ItemType Directory -Path (Join-Path $root "obj/independent-$([guid]::NewGuid().ToString('N').Substring(0,8))")).FullName
Push-Location $stage
try {
    New-Item -ItemType Directory -Path scripts,src-tauri,ui | Out-Null
    foreach ($path in @('Build.ps1','scripts/Initialize-Rust.ps1','release-notes.md','src-tauri/src',
        'src-tauri/Cargo.toml','src-tauri/Cargo.lock','src-tauri/build.rs','src-tauri/tauri.conf.json',
        'src-tauri/install.ps1','src-tauri/installer.xaml','src-tauri/transfer.html','src-tauri/portable.rs','src-tauri/runtime_file.rs')) {
        Copy-Item -LiteralPath (Join-Path $root $path) -Destination $path -Recurse
    }
    Get-ChildItem (Join-Path $root ui) -Exclude fonts,media,*.svg | Copy-Item -Destination ui -Recurse
    Set-Content ui/domain/artwork.js "export const headingFont = 'Inter'`nexport const bundled = {}"
    (Get-Content ui/styles/base.css) | Where-Object { $_ -notmatch 'font-family:Gotham' } | Set-Content ui/styles/base.css
    (Get-Content ui/styles/desktop.css -Raw).Replace('Gotham,Inter','Inter') | Set-Content ui/styles/desktop.css
    (Get-Content ui/legal/rights.txt) -replace '^Логотип GTA5RP,.*$', 'Сборка с собственным знаком 5 HUB и шрифтом Inter. Источники новостей и данных серверов — сайты GTA5RP и GTA5RP Wiki. Обложки поступают с сайтов по сети.' | Set-Content ui/legal/rights.txt

    # Solid geometric five and HUB lettering. All animation layers share the same canvas.
    $points = @(6,3, 37,3, 35,10, 13,10, 12,17, 31,17, 36,22, 34,33, 28,38, 2,38, 4,31, 26,31, 27,24, 3,24)
    $five = '<polygon fill="#ff853c" points="' + ($points -join ' ') + '"/>'
    foreach ($suffix in @('','-light')) {
        $ink = if ($suffix) { '#17181a' } else { '#f5f6fa' }
        $hub = '<path fill="' + $ink + '" fill-rule="evenodd" d="M45 8h7v9h9V8h7v25h-7V23h-9v10h-7z M73 8h7v18h9V8h7v20l-5 5H78l-5-5z M101 8h18l5 5v5l-3 3 3 3v5l-4 4h-19z M108 14v4h9v-4z M108 23v4h9v-4z"/>'
        $svg = '<svg width="125" height="41" viewBox="0 0 125 41" xmlns="http://www.w3.org/2000/svg">'
        Set-Content "ui/logo$suffix.svg" "$svg$five$hub</svg>"
        Set-Content "ui/letters$suffix.svg" "$svg$hub</svg>"
    }
    Set-Content ui/star.svg "$svg$five</svg>"

    Add-Type -AssemblyName System.Drawing
    $vertices = [Drawing.PointF[]]$(for ($i=0; $i -lt $points.Length; $i+=2) {
        [Drawing.PointF]::new($points[$i], $points[$i+1])
    })
    $sizes = @(16,20,24,32,40,48,64,96,128,256)
    $writer = [IO.BinaryWriter]::new([IO.File]::Create((Join-Path $stage launcher.ico)))
    $brush = [Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(255,133,60))
    try {
        $writer.Write([uint16]0)
        $writer.Write([uint16]1)
        $writer.Write([uint16]$sizes.Count)
        $offset = 6 + 16 * $sizes.Count
        foreach ($size in $sizes) {
            $bitmap = [Drawing.Bitmap]::new($size,$size)
            $graphics = [Drawing.Graphics]::FromImage($bitmap)
            $png = [IO.MemoryStream]::new()
            try {
                $graphics.SmoothingMode = 'AntiAlias'
                $graphics.ScaleTransform($size/41,$size/41)
                $graphics.FillPolygon($brush,$vertices)
                $bitmap.Save($png,[Drawing.Imaging.ImageFormat]::Png)
                $writer.Write([byte]($size % 256))
                $writer.Write([byte]($size % 256))
                $writer.Write([uint16]0)
                $writer.Write([uint16]1)
                $writer.Write([uint16]32)
                $writer.Write([uint32]$png.Length)
                $writer.Write([uint32]$offset)
                $pos = $writer.BaseStream.Position
                $writer.BaseStream.Position = $offset
                $writer.Write($png.ToArray())
                $offset += $png.Length
                $writer.BaseStream.Position = $pos
            } finally { $png.Dispose(); $graphics.Dispose(); $bitmap.Dispose() }
        }
    } finally { $brush.Dispose(); $writer.Dispose() }

    if (Get-ChildItem ui -Recurse -File | Where-Object { $_.Extension -in '.js','.css','.txt' } |
        Select-String -Pattern 'Gotham|organizations-135|vice-city-138') { throw 'Unexpected branded references' }
} finally { Pop-Location }
$stage
