$script:ResolveDevRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..\..'))
$script:ResolveDevConfig = $null

function Get-ResolveDevConfig {
    if ($script:ResolveDevConfig) { return $script:ResolveDevConfig }

    $portablePath = Join-Path $PSScriptRoot '..\service-config.json'
    if (-not (Test-Path -LiteralPath $portablePath -PathType Leaf)) {
        throw "Missing orchestrator configuration: $portablePath"
    }
    $config = Get-Content -LiteralPath $portablePath -Raw | ConvertFrom-Json
    $localPath = Join-Path $PSScriptRoot '..\config.local.json'
    $local = [pscustomobject]@{}
    if (Test-Path -LiteralPath $localPath -PathType Leaf) {
        $local = Get-Content -LiteralPath $localPath -Raw | ConvertFrom-Json
    }

    $root = $env:RESOLVE_NATIVE_ROOT
    if (-not $root) { $root = $local.nativeRoot }
    $native = [ordered]@{ nativeRoot = $root; seaweedBindIp = $local.seaweedBindIp }
    if (-not $native.seaweedBindIp) { $native.seaweedBindIp = '127.0.0.1' }
    foreach ($group in @('executables', 'files', 'directories')) {
        $values = [ordered]@{}
        $localGroup = $local.$group
        foreach ($property in $localGroup.PSObject.Properties) { $values[$property.Name] = $property.Value }
        $native[$group] = $values
    }

    $environmentOverrides = @{
        mysqld = 'RESOLVE_MYSQLD_PATH'; mysqlAdmin = 'RESOLVE_MYSQLADMIN_PATH'
        postgres = 'RESOLVE_POSTGRES_PATH'; pgIsReady = 'RESOLVE_PG_ISREADY_PATH'
        redisServer = 'RESOLVE_REDIS_SERVER_PATH'; redisCli = 'RESOLVE_REDIS_CLI_PATH'
        java = 'RESOLVE_JAVA_PATH'; seaweedfs = 'RESOLVE_SEAWEEDFS_PATH'
        clamd = 'RESOLVE_CLAMD_PATH'; clamdscan = 'RESOLVE_CLAMDSCAN_PATH'
        mailpit = 'RESOLVE_MAILPIT_PATH'
    }
    foreach ($key in $environmentOverrides.Keys) {
        $override = [Environment]::GetEnvironmentVariable($environmentOverrides[$key])
        if ($override) { $native.executables[$key] = $override }
    }

    if ($root) {
        $derivedFiles = @{
            mysqlConfig = 'mysql\my.ini'; postgresData = 'postgres\data'
            kafkaConfig = 'kafka\server.properties'; kafkaData = 'kafka-data'
            clamavConfig = 'clamav\clamd.conf'; seaweedS3Config = 'seaweedfs\s3-config.json'
            mailpitDatabase = 'mailpit\mailpit.db'; redisData = 'redis'
            seaweedMaster = 'seaweedfs\master'; seaweedVolume = 'seaweedfs\volume'
            seaweedFiler = 'seaweedfs\filer'
        }
        foreach ($key in $derivedFiles.Keys) {
            $group = if ($key -in @('mysqlConfig','postgresData','kafkaConfig','kafkaData','clamavConfig','seaweedS3Config','mailpitDatabase')) { 'files' } else { 'directories' }
            if (-not $native[$group][$key]) { $native[$group][$key] = Join-Path $root $derivedFiles[$key] }
        }
        if (-not $native.executables.seaweedfs) { $native.executables.seaweedfs = Join-Path $root 'seaweedfs\weed.exe' }
        if (-not $native.executables.kafkaServerStart) { $native.executables.kafkaServerStart = Join-Path $root 'kafka_2.13-4.4.0\bin\windows\kafka-server-start.bat' }
        if (-not $native.executables.kafkaApiVersions) { $native.executables.kafkaApiVersions = Join-Path $root 'kafka_2.13-4.4.0\bin\windows\kafka-broker-api-versions.bat' }
    }

    $commandNames = @{
        mysqld = 'mysqld.exe'; mysqlAdmin = 'mysqladmin.exe'; postgres = 'postgres.exe'
        pgIsReady = 'pg_isready.exe'; redisServer = 'redis-server.exe'; redisCli = 'redis-cli.exe'
        java = 'java.exe'; clamd = 'clamd.exe'; clamdscan = 'clamdscan.exe'; mailpit = 'mailpit.exe'
    }
    foreach ($key in $commandNames.Keys) {
        if (-not $native.executables[$key]) {
            $found = Get-Command $commandNames[$key] -ErrorAction SilentlyContinue | Select-Object -First 1
            if ($found) { $native.executables[$key] = $found.Source }
        }
    }

    $config | Add-Member -NotePropertyName root -NotePropertyValue $script:ResolveDevRoot -Force
    $config | Add-Member -NotePropertyName native -NotePropertyValue ([pscustomobject]$native) -Force
    $config | Add-Member -NotePropertyName localConfigPath -NotePropertyValue $localPath -Force
    $script:ResolveDevConfig = $config
    return $config
}

function Get-ResolveDevPaths {
    param([Parameter(Mandatory)]$Config)
    $base = Join-Path $Config.root $Config.logDirectory
    return [pscustomobject]@{
        Logs = $base
        Manifest = Join-Path $Config.root $Config.manifestFile
        Lock = Join-Path $Config.root $Config.lockFile
        StopRequest = Join-Path $Config.root $Config.stopRequestFile
        RestartRequest = Join-Path $Config.root $Config.restartRequestFile
    }
}

function Read-ResolveEnvFile {
    param([Parameter(Mandatory)][string]$Path)
    $values = @{}
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return $values }
    foreach ($line in Get-Content -LiteralPath $Path) {
        if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$') {
            $key = $Matches[1]
            $value = $Matches[2].Trim()
            if ($value.Length -ge 2 -and (($value.StartsWith('"') -and $value.EndsWith('"')) -or ($value.StartsWith("'") -and $value.EndsWith("'")))) {
                $value = $value.Substring(1, $value.Length - 2)
            }
            $values[$key] = $value
        }
    }
    return $values
}

function Get-ResolveDevServicePath {
    param([Parameter(Mandatory)]$Config, [Parameter(Mandatory)]$Service)
    return Join-Path $Config.root $Service.directory
}

function Write-ResolveDevManifest {
    param([Parameter(Mandatory)]$Manifest, [Parameter(Mandatory)][string]$Path)
    $Manifest | ConvertTo-Json -Depth 12 | Set-Content -LiteralPath $Path -Encoding UTF8
}

function Read-ResolveDevManifest {
    param([Parameter(Mandatory)]$Config)
    $paths = Get-ResolveDevPaths -Config $Config
    if (-not (Test-Path -LiteralPath $paths.Manifest -PathType Leaf)) { return $null }
    try { return (Get-Content -LiteralPath $paths.Manifest -Raw | ConvertFrom-Json) }
    catch { return $null }
}

function Test-ResolveDevProcess {
    param([int]$ProcessId, [string]$StartedUtc)
    if ($ProcessId -le 0) { return $false }
    try {
        $process = Get-Process -Id $ProcessId -ErrorAction Stop
        if ($StartedUtc) {
            $expected = [DateTime]::Parse($StartedUtc).ToUniversalTime()
            if ([Math]::Abs(($process.StartTime.ToUniversalTime() - $expected).TotalSeconds) -gt 3) { return $false }
        }
        return -not $process.HasExited
    } catch { return $false }
}

function Get-ResolveDevSensitiveValues {
    param([Parameter(Mandatory)]$Config)
    $values = [Collections.Generic.List[string]]::new()
    foreach ($service in $Config.services | Where-Object { $_.id -ne 'frontend' }) {
        $envPath = Join-Path (Get-ResolveDevServicePath $Config $service) '.env'
        foreach ($entry in (Read-ResolveEnvFile $envPath).GetEnumerator()) {
            if ($entry.Key -match '(?i)(PASSWORD|SECRET|TOKEN|CREDENTIAL|ACCESS_KEY|PRIVATE_KEY|DATABASE_URL|REDIS_URL|CLIENT_KEY)') {
                if ($entry.Value -and $entry.Value.Length -ge 4) { $values.Add([string]$entry.Value) }
            }
        }
    }
    $s3Config = $Config.native.files.seaweedS3Config
    if ($s3Config -and (Test-Path -LiteralPath $s3Config -PathType Leaf)) {
        try {
            $json = Get-Content -LiteralPath $s3Config -Raw | ConvertFrom-Json
            $stack = [Collections.Generic.Stack[object]]::new()
            $stack.Push($json)
            while ($stack.Count) {
                $current = $stack.Pop()
                if ($null -eq $current) { continue }
                foreach ($property in $current.PSObject.Properties) {
                    if ($property.Value -is [string] -and $property.Name -match '(?i)(PASSWORD|SECRET|TOKEN|CREDENTIAL|ACCESS_KEY|PRIVATE_KEY)') {
                        if ($property.Value.Length -ge 4) { $values.Add([string]$property.Value) }
                    } elseif ($property.Value -is [pscustomobject]) { $stack.Push($property.Value) }
                    elseif ($property.Value -is [array]) { foreach ($child in $property.Value) { if ($child -is [pscustomobject]) { $stack.Push($child) } } }
                }
            }
        } catch { }
    }
    return @($values | Sort-Object -Unique)
}

function Get-ResolveDevHealthSnapshot {
    param([Parameter(Mandatory)]$Manifest, [Parameter(Mandatory)]$Config)
    $components = @($Config.infrastructure) + @($Config.services)
    $services = @(
        foreach ($component in $components) {
            $item = $Manifest.items | Where-Object id -eq $component.id | Select-Object -First 1
            $state = if ($item) { [string]$item.state } else { 'not_started' }
            $status = switch ($state) {
                'starting' { 'starting' }
                'ready' { 'operational' }
                'degraded' { 'degraded' }
                'failed' { 'failed' }
                'stopping' { 'stopping' }
                default { 'not_started' }
            }
            [pscustomobject]@{
                id = $component.id
                name = $component.name
                kind = if ($component.id -in @($Config.infrastructure | ForEach-Object { $_.id })) { 'infrastructure' } else { 'service' }
                optional = [bool]$component.optional
                status = $status
                port = [int]$component.port
                detail = if ($item -and $item.detail) { [string]$item.detail } else { $state }
            }
        }
    )
    $requiredServices = @($services | Where-Object { -not $_.optional })
    return [pscustomobject]@{
        status = if (@($requiredServices | Where-Object status -ne 'operational').Count -eq 0) { 'operational' } else { 'degraded' }
        complete = (@($requiredServices | Where-Object status -ne 'operational').Count -eq 0)
        checkedAt = if ($Manifest.healthCheckedUtc) { $Manifest.healthCheckedUtc } else { $Manifest.startedUtc }
        services = $services
    }
}

function Start-ResolveDevHealthListener {
    param([Parameter(Mandatory)][int]$Port)
    $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, $Port)
    $listener.Start()
    return $listener
}

function Send-ResolveDevHealthResponse {
    param(
        [Parameter(Mandatory)]$Client,
        [Parameter(Mandatory)]$Manifest,
        [Parameter(Mandatory)]$Config
    )
    $stream = $Client.GetStream()
    try {
        $stream.ReadTimeout = 1500
        $reader = [IO.StreamReader]::new($stream, [Text.Encoding]::ASCII, $false, 1024, $true)
        $requestLine = $reader.ReadLine()
        while ($null -ne ($header = $reader.ReadLine()) -and $header.Length -gt 0) { }
        $parts = @($requestLine -split ' ')
        $method = if ($parts.Count -gt 0) { $parts[0] } else { '' }
        $path = if ($parts.Count -gt 1) { ($parts[1] -split '\?')[0] } else { '' }
        if ($method -eq 'GET' -and $path -eq '/health/services') {
            $statusCode = 200
            $reason = 'OK'
            $payload = Get-ResolveDevHealthSnapshot -Manifest $Manifest -Config $Config
        } elseif ($method -ne 'GET') {
            $statusCode = 405
            $reason = 'Method Not Allowed'
            $payload = [pscustomobject]@{ status = 'error'; message = 'GET is required' }
        } else {
            $statusCode = 404
            $reason = 'Not Found'
            $payload = [pscustomobject]@{ status = 'error'; message = 'Use /health/services' }
        }
        $body = [Text.Encoding]::UTF8.GetBytes(($payload | ConvertTo-Json -Depth 8 -Compress))
        $headers = "HTTP/1.1 $statusCode $reason`r`nContent-Type: application/json; charset=utf-8`r`nContent-Length: $($body.Length)`r`nAccess-Control-Allow-Origin: *`r`nConnection: close`r`n`r`n"
        $headerBytes = [Text.Encoding]::ASCII.GetBytes($headers)
        $stream.Write($headerBytes, 0, $headerBytes.Length)
        $stream.Write($body, 0, $body.Length)
        $stream.Flush()
    } finally {
        $stream.Dispose()
        $Client.Dispose()
    }
}

function Invoke-ResolveDevHealthRequests {
    param(
        [Parameter(Mandatory)]$Listener,
        [Parameter(Mandatory)]$Manifest,
        [Parameter(Mandatory)]$Config
    )
    while ($Listener.Pending()) {
        $client = $null
        try {
            $client = $Listener.AcceptTcpClient()
            Send-ResolveDevHealthResponse -Client $client -Manifest $Manifest -Config $Config
        } catch {
            if ($client) { $client.Dispose() }
            $exception = $_.Exception
            while ($exception -and -not (
                $exception -is [Net.Sockets.SocketException] -and
                @(
                    [Net.Sockets.SocketError]::ConnectionAborted,
                    [Net.Sockets.SocketError]::ConnectionReset,
                    [Net.Sockets.SocketError]::TimedOut
                ) -contains $exception.SocketErrorCode
            )) {
                $exception = $exception.InnerException
            }
            if ($exception) { continue }
            Write-Warning "Could not serve a local health request: $($_.Exception.Message)"
            break
        }
    }
}
