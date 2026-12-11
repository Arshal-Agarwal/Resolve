function Test-ResolveTcpPort {
    param([string]$HostName, [int]$Port, [int]$TimeoutMs = 1200)
    $client = [Net.Sockets.TcpClient]::new()
    try {
        $async = $client.BeginConnect($HostName, $Port, $null, $null)
        if (-not $async.AsyncWaitHandle.WaitOne($TimeoutMs, $false)) { return $false }
        $client.EndConnect($async)
        return $client.Connected
    } catch { return $false }
    finally { $client.Dispose() }
}

function Test-ResolveReadableFile([string]$Path) {
    try { return [bool]($Path -and (Test-Path -LiteralPath $Path -PathType Leaf -ErrorAction Stop)) }
    catch { return $false }
}

function Test-ResolveMySqlProtocol {
    param([string]$HostName, [int]$Port)
    $client = [Net.Sockets.TcpClient]::new()
    try {
        $client.ReceiveTimeout = 2000
        $client.SendTimeout = 2000
        $client.Connect($HostName, $Port)
        $stream = $client.GetStream()
        $header = New-Object byte[] 4
        $read = $stream.Read($header, 0, 4)
        if ($read -ne 4) { return $false }
        $payloadLength = [int]$header[0] + ([int]$header[1] -shl 8) + ([int]$header[2] -shl 16)
        if ($payloadLength -lt 1 -or $payloadLength -gt 65535) { return $false }
        return ($stream.ReadByte() -eq 10)
    } catch { return $false }
    finally { $client.Dispose() }
}

function Test-ResolveHttpProbe {
    param([string]$Url, [switch]$AllowForbidden)
    try {
        $response = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 4 -ErrorAction Stop
        return [pscustomobject]@{ Ready = ($response.StatusCode -ge 200 -and $response.StatusCode -lt 300); Detail = "HTTP $($response.StatusCode)" }
    } catch {
        $status = 0
        try { $status = [int]$_.Exception.Response.StatusCode } catch { }
        if ($AllowForbidden -and $status -eq 403) { return [pscustomobject]@{ Ready = $true; Detail = 'HTTP 403 (S3 gateway responding; bucket is checked by Document readiness)' } }
        return [pscustomobject]@{ Ready = $false; Detail = $(if ($status) { "HTTP $status" } else { 'No HTTP response' }) }
    }
}

function Get-ResolveHttpErrorBody($Response) {
    if (-not $Response) { return '' }
    try {
        if ($Response -is [Net.Http.HttpResponseMessage]) {
            return $Response.Content.ReadAsStringAsync().GetAwaiter().GetResult()
        }
        $stream = $Response.GetResponseStream()
        if (-not $stream) { return '' }
        $reader = [IO.StreamReader]::new($stream)
        try { return $reader.ReadToEnd() }
        finally { $reader.Dispose() }
    } catch { return '' }
}

function Format-ResolveReadinessDetail([int]$StatusCode, [string]$Content) {
    $detail = "HTTP $StatusCode"
    if (-not $Content) { return $detail }
    try {
        $body = $Content | ConvertFrom-Json -ErrorAction Stop
        $parts = [Collections.Generic.List[string]]::new()
        if ($body.status) { $parts.Add([string]$body.status) }
        if ($body.checks) {
            foreach ($check in $body.checks.PSObject.Properties) {
                $parts.Add("$($check.Name)=$($check.Value)")
            }
        }
        if ($parts.Count) { return "$detail ($($parts -join ', '))" }
    } catch { }
    return $detail
}

function Test-ResolveReadyEndpoint {
    param([Parameter(Mandatory)]$Service)
    $url = "http://127.0.0.1:$($Service.port)$($Service.healthPath)"
    try {
        $response = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 4 -ErrorAction Stop
        if ($Service.healthPath -eq '/') {
            return [pscustomobject]@{ Ready = ($response.StatusCode -ge 200 -and $response.StatusCode -lt 300); Detail = "HTTP $($response.StatusCode)" }
        }
        try { $body = $response.Content | ConvertFrom-Json -ErrorAction Stop }
        catch { return [pscustomobject]@{ Ready = $false; Detail = 'Readiness response was not valid JSON' } }
        if ($body.status -eq 'ready') { return [pscustomobject]@{ Ready = $true; Detail = 'ready' } }
        return [pscustomobject]@{ Ready = $false; Detail = (Format-ResolveReadinessDetail 200 $response.Content) }
    } catch {
        $status = 0
        $response = $_.Exception.Response
        if ($response) {
            try { $status = [int]$response.StatusCode } catch { }
        }
        if ($status) {
            $content = Get-ResolveHttpErrorBody $response
            if (-not $content -and $_.ErrorDetails) { $content = $_.ErrorDetails.Message }
            return [pscustomobject]@{
                Ready = $false
                Detail = (Format-ResolveReadinessDetail $status $content)
            }
        }
        return [pscustomobject]@{ Ready = $false; Detail = 'No HTTP response' }
    }
}

function Write-ResolveKafkaInteger([byte[]]$Buffer, [int]$Offset, [int]$Value, [int]$Width) {
    $bytes = if ($Width -eq 2) { [BitConverter]::GetBytes([int16]$Value) } else { [BitConverter]::GetBytes([int32]$Value) }
    if ([BitConverter]::IsLittleEndian) { [Array]::Reverse($bytes) }
    [Array]::Copy($bytes, 0, $Buffer, $Offset, $Width)
}

function Read-ResolveKafkaInteger([byte[]]$Buffer, [int]$Offset, [int]$Width) {
    $bytes = New-Object byte[] $Width
    [Array]::Copy($Buffer, $Offset, $bytes, 0, $Width)
    if ([BitConverter]::IsLittleEndian) { [Array]::Reverse($bytes) }
    if ($Width -eq 2) { return [int][BitConverter]::ToInt16($bytes, 0) }
    return [int][BitConverter]::ToInt32($bytes, 0)
}

function Test-ResolveKafkaApiVersions {
    param([string]$HostName, [int]$Port, [int]$TimeoutMs = 2500)
    $client = [Net.Sockets.TcpClient]::new()
    try {
        $client.ReceiveTimeout = $TimeoutMs
        $client.SendTimeout = $TimeoutMs
        $client.Connect($HostName, $Port)
        $client.ReceiveTimeout = $TimeoutMs
        $stream = $client.GetStream()
        $clientId = [Text.Encoding]::UTF8.GetBytes('resolve-dev-check')
        $bodyLength = 2 + 2 + 4 + 2 + $clientId.Length
        $request = New-Object byte[] (4 + $bodyLength)
        Write-ResolveKafkaInteger $request 0 $bodyLength 4
        Write-ResolveKafkaInteger $request 4 18 2
        Write-ResolveKafkaInteger $request 6 0 2
        Write-ResolveKafkaInteger $request 8 1 4
        Write-ResolveKafkaInteger $request 12 $clientId.Length 2
        [Array]::Copy($clientId, 0, $request, 14, $clientId.Length)
        $stream.Write($request, 0, $request.Length)

        $lengthBytes = New-Object byte[] 4
        $received = 0
        while ($received -lt 4) {
            $count = $stream.Read($lengthBytes, $received, 4 - $received)
            if ($count -le 0) { return [pscustomobject]@{ Ready = $false; Detail = 'Kafka API versions response ended early' } }
            $received += $count
        }
        $responseLength = Read-ResolveKafkaInteger $lengthBytes 0 4
        if ($responseLength -lt 10 -or $responseLength -gt 1048576) {
            return [pscustomobject]@{ Ready = $false; Detail = 'Kafka API versions response length was invalid' }
        }
        $response = New-Object byte[] $responseLength
        $received = 0
        while ($received -lt $responseLength) {
            $count = $stream.Read($response, $received, $responseLength - $received)
            if ($count -le 0) { return [pscustomobject]@{ Ready = $false; Detail = 'Kafka API versions response was truncated' } }
            $received += $count
        }
        $correlationId = Read-ResolveKafkaInteger $response 0 4
        $errorCode = Read-ResolveKafkaInteger $response 4 2
        $apiCount = Read-ResolveKafkaInteger $response 6 4
        $ready = ($correlationId -eq 1 -and $errorCode -eq 0 -and $apiCount -gt 0)
        return [pscustomobject]@{
            Ready = $ready
            Detail = $(if ($ready) { "broker API responded ($apiCount APIs)" } else { "Kafka API versions rejected the request (error $errorCode)" })
        }
    } catch {
        return [pscustomobject]@{ Ready = $false; Detail = 'Kafka broker API versions request failed' }
    } finally { $client.Dispose() }
}

function Test-ResolveInfrastructureProbe {
    param([Parameter(Mandatory)]$Component, [Parameter(Mandatory)]$Config)
    $hostName = '127.0.0.1'
    $native = $Config.native
    switch ($Component.probe) {
        'mysql' {
            $ok = Test-ResolveMySqlProtocol $hostName $Component.port
            return [pscustomobject]@{ Ready = $ok; Detail = $(if ($ok) { 'MySQL protocol handshake' } else { 'No MySQL handshake' }) }
        }
        'postgres' {
            $exe = $native.executables.pgIsReady
            if (-not (Test-ResolveReadableFile $exe)) { return [pscustomobject]@{ Ready = $false; Detail = 'pg_isready executable not configured or inaccessible' } }
            $null = & $exe -h $hostName -p $Component.port 2>$null
            $ok = ($LASTEXITCODE -eq 0)
            return [pscustomobject]@{ Ready = $ok; Detail = $(if ($ok) { 'accepting connections' } else { 'not accepting connections' }) }
        }
        'redis' {
            $exe = $native.executables.redisCli
            if (-not (Test-ResolveReadableFile $exe)) { return [pscustomobject]@{ Ready = $false; Detail = 'redis-cli executable not configured or inaccessible' } }
            $output = @()
            $exitCode = 'not available'
            try {
                $oldErrorAction = $ErrorActionPreference
                $ErrorActionPreference = 'Continue'
                $output = @(& $exe -h $hostName -p $Component.port --raw ping 2>&1 | ForEach-Object { [string]$_ })
                $exitCode = $LASTEXITCODE
                $ok = ($exitCode -eq 0 -and @($output | Where-Object { $_.Trim() -eq 'PONG' }).Count -gt 0)
            } catch { $output += $_.Exception.Message; $ok = $false }
            finally { if ($null -ne $oldErrorAction) { $ErrorActionPreference = $oldErrorAction } }
            $detail = if ($ok) { 'PONG' } else {
                $response = (@($output | Where-Object { $_.Trim() }) -join ' | ')
                if (-not $response) { $response = 'no output' }
                "Redis PING failed (exit $exitCode; $response)"
            }
            return [pscustomobject]@{ Ready = $ok; Detail = $detail }
        }
        'kafka' {
            return Test-ResolveKafkaApiVersions -HostName $hostName -Port ([int]$Component.port)
        }
        'clamav' {
            $exe = $native.executables.clamdscan
            $configFile = $native.files.clamavConfig
            if (-not (Test-ResolveReadableFile $exe) -or -not (Test-ResolveReadableFile $configFile)) { return [pscustomobject]@{ Ready = $false; Detail = 'clamdscan or clamd configuration not found or inaccessible' } }
            try {
                $reply = & $exe "--config-file=$configFile" --ping=1 2>$null
                $clamExitCode = $LASTEXITCODE
            } catch {
                # PowerShell treats native stderr as a terminating error when
                # ErrorActionPreference=Stop. A stopped daemon is an ordinary
                # not-ready result during preflight; startup must still be able
                # to launch clamd instead of aborting before component startup.
                $reply = @()
                $clamExitCode = 1
            }
            $ok = ($clamExitCode -eq 0 -and ($reply -join "`n") -match 'PONG')
            return [pscustomobject]@{ Ready = $ok; Detail = $(if ($ok) { 'PONG' } else { 'ClamAV ping failed' }) }
        }
        'seaweed-master' { return Test-ResolveHttpProbe -Url "http://${hostName}:$($Component.port)/cluster/status" }
        'seaweed-filer' { return Test-ResolveHttpProbe -Url "http://${hostName}:$($Component.port)/" }
        'seaweed-s3' { return Test-ResolveHttpProbe -Url "http://${hostName}:$($Component.port)/" -AllowForbidden }
        'mailpit' {
            $http = Test-ResolveHttpProbe -Url "http://${hostName}:$($Component.port)/api/v1/info"
            if (-not $http.Ready) { return $http }
            $smtpPort = [int]$Component.smtpPort
            if (-not $smtpPort -or -not (Test-ResolveTcpPort $hostName $smtpPort)) {
                return [pscustomobject]@{ Ready = $false; Detail = "$($http.Detail); SMTP port $smtpPort unavailable" }
            }
            return [pscustomobject]@{ Ready = $true; Detail = "$($http.Detail); SMTP listening on $smtpPort" }
        }
        default {
            $ok = Test-ResolveTcpPort $hostName $Component.port
            return [pscustomobject]@{ Ready = $ok; Detail = $(if ($ok) { 'TCP accepting connections' } else { 'TCP unavailable' }) }
        }
    }
}
