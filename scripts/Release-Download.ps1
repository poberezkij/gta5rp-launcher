function Copy-LimitedReleaseStream(
    [IO.Stream]$Source, [IO.Stream]$Destination, [long]$Limit,
    [Nullable[long]]$Length, [Threading.CancellationToken]$Token
) {
    if ($null -ne $Length -and ($Length -le 0 -or $Length -gt $Limit)) {
        throw 'Invalid release asset length'
    }
    $buffer = [byte[]]::new(65536)
    $received = 0L
    while ($true) {
        if ($Token.IsCancellationRequested) { throw 'Release download deadline exceeded' }
        $count = $Source.ReadAsync($buffer, 0, $buffer.Length, $Token).GetAwaiter().GetResult()
        if (!$count) { break }
        $received += $count
        if ($received -gt $Limit) { throw 'Release download exceeds size limit' }
        $Destination.Write($buffer, 0, $count)
    }
    if (!$received -or ($null -ne $Length -and $received -ne $Length)) {
        throw 'Incomplete release download'
    }
}

function Save-PreviousReleaseFiles([string]$Tag, [string]$Directory) {
    $handler = [Net.Http.SocketsHttpHandler]::new()
    $handler.ConnectTimeout = [TimeSpan]::FromSeconds(10)
    $handler.MaxAutomaticRedirections = 4
    $handler.UseCookies = $false
    $client = [Net.Http.HttpClient]::new($handler)
    try {
        $client.DefaultRequestHeaders.UserAgent.ParseAdd('5RP-Launcher-CI/1.0')
        $client.Timeout = [Threading.Timeout]::InfiniteTimeSpan
        $limits = [ordered]@{'index.json'=1MB; 'GTA5RP-Launcher.exe'=200000000}
        foreach ($asset in $limits.Keys) {
            $url = "https://github.com/poberezkij/gta5rp-launcher/releases/download/$Tag/$asset"
            $deadline = [Threading.CancellationTokenSource]::new([TimeSpan]::FromSeconds(120))
            $response = $outputFile = $null
            try {
                # One deadline covers headers and every read, including chunked responses.
                $mode = [Net.Http.HttpCompletionOption]::ResponseHeadersRead
                $response = $client.GetAsync($url, $mode, $deadline.Token).GetAwaiter().GetResult()
                if ($response.StatusCode -ne 200 -or $response.RequestMessage.RequestUri.Scheme -cne 'https') {
                    throw "Unexpected response for $asset"
                }
                $body = $response.Content.ReadAsStreamAsync($deadline.Token).GetAwaiter().GetResult()
                $outputFile = [IO.File]::Open("$Directory/$asset", [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
                Copy-LimitedReleaseStream $body $outputFile $limits[$asset] $response.Content.Headers.ContentLength $deadline.Token
            } finally {
                if ($outputFile) { $outputFile.Dispose() }
                if ($response) { $response.Dispose() }
                $deadline.Dispose()
            }
        }
    } finally { $client.Dispose() }
}
