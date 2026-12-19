# Rebuild the transparent Windows application resource from vector paths.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationCore, WindowsBase
$sizes = 16,20,24,32,40,48,64,96,128,256
$frames = foreach ($size in $sizes) {
    $drawing = [Windows.Media.DrawingVisual]::new()
    $context = $drawing.RenderOpen()
    $scale = $size / 128.0
    $context.PushTransform([Windows.Media.ScaleTransform]::new($scale,$scale))
    $gold = [Windows.Media.LinearGradientBrush]::new(
        [Windows.Media.Color]::FromRgb(255,116,7), [Windows.Media.Color]::FromRgb(255,194,30), 90)
    $edge = [Windows.Media.SolidColorBrush]::new([Windows.Media.Color]::FromRgb(255,166,0))
    $context.DrawGeometry($gold,$null,[Windows.Media.Geometry]::Parse('M 64,6 L 76,43 Q 52,54 37,72 L 4,48 H 49 Z'))
    $context.DrawGeometry($gold,$null,[Windows.Media.Geometry]::Parse('M 20,117 Q 51,40 121,48 L 82,74 L 96,117 L 58,91 Z'))
    $stroke = if ($size -le 24) { 7 } else { 5 }
    $context.DrawGeometry($null,[Windows.Media.Pen]::new($edge,$stroke),
        [Windows.Media.Geometry]::Parse('M 24,93 Q 61,20 124,38'))
    $context.Pop()
    $context.Close()
    $frame = [Windows.Media.Imaging.RenderTargetBitmap]::new($size,$size,96,96,[Windows.Media.PixelFormats]::Pbgra32)
    $frame.Render($drawing)
    $encoder = [Windows.Media.Imaging.PngBitmapEncoder]::new()
    $encoder.Frames.Add([Windows.Media.Imaging.BitmapFrame]::Create($frame))
    $stream = [IO.MemoryStream]::new()
    $encoder.Save($stream)
    [PSCustomObject]@{Size=$size; Bytes=$stream.ToArray()}
    $stream.Dispose()
}
$writer = [IO.BinaryWriter]::new([IO.File]::Create((Join-Path $PSScriptRoot '../launcher.ico')))
try {
    $writer.Write([uint16]0)
    $writer.Write([uint16]1)
    $writer.Write([uint16]$frames.Count)
    $offset = 6 + 16 * $frames.Count
    foreach ($frame in $frames) {
        $writer.Write([byte]($frame.Size % 256))
        $writer.Write([byte]($frame.Size % 256))
        $writer.Write([uint16]0)
        $writer.Write([uint16]1)
        $writer.Write([uint16]32)
        $writer.Write([uint32]$frame.Bytes.Length)
        $writer.Write([uint32]$offset)
        $offset += $frame.Bytes.Length
    }
    foreach ($frame in $frames) { $writer.Write($frame.Bytes) }
} finally { $writer.Dispose() }
