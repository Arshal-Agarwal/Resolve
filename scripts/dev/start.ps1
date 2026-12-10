$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib/common.ps1')
. (Join-Path $PSScriptRoot 'lib/health-checks.ps1')
. (Join-Path $PSScriptRoot 'lib/process-manager.ps1')

$config = Get-ResolveDevConfig
$paths = Get-ResolveDevPaths -Config $config
$runId = [Guid]::NewGuid().ToString('N')
$job = [IntPtr]::Zero
$lockHandle = $null
$runtimeProcesses = [Collections.Generic.List[object]]::new()
$manifestItems = [Collections.Generic.List[object]]::new()
$manifest = $null
$exitCode = 0

function Get-QuotedArgument([string]$Value) { return '"' + $Value.Replace('"', '""') + '"' }
function Get-NativeCommand([string]$Executable, [string[]]$Arguments) {
    return (Get-QuotedArgument $Executable) + $(if ($Arguments.Count) { ' ' + (($Arguments | ForEach-Object { Get-QuotedArgument $_ }) -join ' ') } else { '' })
}
function Get-LaunchCommand($Component, $Config) {
    $n = $Config.native
    $ip = $n.seaweedBindIp
    switch ($Component.id) {
        'mysql' { return Get-NativeCommand $n.executables.mysqld @("--defaults-file=$($n.files.mysqlConfig)", '--port=3307', '--bind-address=127.0.0.1', '--console') }
        'postgres' { return Get-NativeCommand $n.executables.postgres @('-D', $n.files.postgresData, '-h', '127.0.0.1', '-p', '5433') }
        'redis' { return Get-NativeCommand $n.executables.redisServer @('--bind', '127.0.0.1', '--port', '6379', '--dir', $n.directories.redisData, '--appendonly', 'yes', '--maxmemory', '256mb', '--maxmemory-policy', 'noeviction') }
        'kafka' { return "call $(Get-QuotedArgument $n.executables.kafkaServerStart) $(Get-QuotedArgument $n.files.kafkaConfig)" }
        'seaweed-master' { return (Get-QuotedArgument $n.executables.seaweedfs) + " master -ip=$ip -port=9333 -mdir=$(Get-QuotedArgument $n.directories.seaweedMaster)" }
        'seaweed-volume' { return (Get-QuotedArgument $n.executables.seaweedfs) + " volume -ip=$ip -port=8083 -dir=$(Get-QuotedArgument $n.directories.seaweedVolume) -mserver=${ip}:9333" }
        'seaweed-filer' { return (Get-QuotedArgument $n.executables.seaweedfs) + " filer -ip=$ip -master=${ip}:9333 -port=8888 -defaultStoreDir=$(Get-QuotedArgument $n.directories.seaweedFiler)" }
        'seaweed-s3' { return (Get-QuotedArgument $n.executables.seaweedfs) + " s3 -ip=$ip -filer=${ip}:8888 -port=8334 -config=$(Get-QuotedArgument $n.files.seaweedS3Config)" }
        'clamav' { return (Get-QuotedArgument $n.executables.clamd) + " --config-file=$(Get-QuotedArgument $n.files.clamavConfig)" }
        'mailpit' { return (Get-QuotedArgument $n.executables.mailpit) + " --database $(Get-QuotedArgument $n.files.mailpitDatabase) --listen 127.0.0.1:8025 --smtp 127.0.0.1:1025 --disable-version-check" }
        default { throw "No native launch configuration for $($Component.id)." }
    }
}
function Add-ManifestItem($Id, $Name, $Kind, $Port, $HealthPath, $Probe, $Owner, $ProcessId, $StartedUtc, $Command, $Order, $StdoutLog, $StderrLog) {
    $item = [pscustomobject]@{
        id = $Id; name = $Name; kind = $Kind; port = [int]$Port; healthPath = $HealthPath
        probe = $Probe; owner = $Owner; pid = [int]$ProcessId; startedUtc = $StartedUtc
        command = $Command; order = [int]$Order; state = 'starting'; detail = ''
        stdoutLog = $StdoutLog; stderrLog = $StderrLog
        servicePid = 0; serviceParentPid = 0; serviceProcessName = ''
    }
    $manifestItems.Add($item)
    $manifest.items = @($manifestItems)
    Write-ResolveDevManifest $manifest $paths.Manifest
    return $item
}
function Wait-ForInfra($Component, $Item, $Runtime, $Config) {
    $until = [DateTime]::UtcNow.AddSeconds([int]$Component.timeoutSeconds)
    $lastProbeDetail = 'no probe result'
    while ([DateTime]::UtcNow -lt $until) {
        if ([ResolveDev.ProcessManager]::IsCancelRequested()) { throw 'Startup cancelled by Ctrl+C.' }
        $probe = Test-ResolveInfrastructureProbe -Component $Component -Config $Config
        $lastProbeDetail = $probe.Detail
        if ($probe.Ready) {
            $listener = Get-ResolveDevOwnedListener $Item
            if ($listener) { $Item.servicePid = $listener.pid; $Item.serviceParentPid = $listener.parentPid; $Item.serviceProcessName = $listener.name }
            $Item.state = 'ready'; $Item.detail = $probe.Detail
            Write-ResolveDevManifest $manifest $paths.Manifest
            return
        }
        if ($Runtime.process.HasExited) { throw "$($Component.name) process exited before readiness ($lastProbeDetail). Logs: $($Item.stdoutLog) and $($Item.stderrLog)" }
        Start-Sleep -Seconds 2
    }
    throw "$($Component.name) did not become ready within $($Component.timeoutSeconds)s ($lastProbeDetail). Logs: $($Item.stdoutLog) and $($Item.stderrLog)"
}
function Wait-ForService($Service, $Item, $Runtime) {
    $until = [DateTime]::UtcNow.AddSeconds([int]$Service.timeoutSeconds)
    while ([DateTime]::UtcNow -lt $until) {
        if ([ResolveDev.ProcessManager]::IsCancelRequested()) { throw 'Startup cancelled by Ctrl+C.' }
        $probe = Test-ResolveReadyEndpoint -Service $Service
        if ($probe.Ready) {
            $listener = Get-ResolveDevOwnedListener $Item
            if ($listener) { $Item.servicePid = $listener.pid; $Item.serviceParentPid = $listener.parentPid; $Item.serviceProcessName = $listener.name }
            $Item.state = 'ready'; $Item.detail = $probe.Detail
            Write-ResolveDevManifest $manifest $paths.Manifest
            return
        }
        if ($Runtime.process.HasExited) { throw "$($Service.name) process exited before readiness. Logs: $($Item.stdoutLog) and $($Item.stderrLog)" }
        Start-Sleep -Seconds 2
    }
    throw "$($Service.name) did not become ready within $($Service.timeoutSeconds)s. Logs: $($Item.stdoutLog) and $($Item.stderrLog)"
}
function Start-Component($Component, $Kind, $Order, $Command, $Environment, $WorkingDirectory, $Config) {
    $probe = if ($Kind -eq 'infrastructure') { Test-ResolveInfrastructureProbe -Component $Component -Config $Config } else { Test-ResolveReadyEndpoint -Service $Component }
    if ($probe.Ready) {
        $item = Add-ManifestItem $Component.id $Component.name $Kind $Component.port $Component.healthPath $Component.probe 'external' 0 $null '' $Order $null $null
        $item.state = 'ready'; $item.detail = "reused: $($probe.Detail)"
        Write-ResolveDevManifest $manifest $paths.Manifest
        Write-Host ("[OK] {0,-22} {1} (reused healthy process)" -f $Component.name, $Component.port) -ForegroundColor Green
        return
    }
    if (Test-ResolveTcpPort '127.0.0.1' ([int]$Component.port)) {
        throw "$($Component.name) port $($Component.port) is occupied but its health probe failed. The occupant was left untouched."
    }
    $logDirectory = Join-Path $paths.Logs $Component.id
    if (-not (Test-Path -LiteralPath $logDirectory -PathType Container)) { New-Item -ItemType Directory -Path $logDirectory -Force | Out-Null }
    $outLog = Join-Path $logDirectory 'stdout.log'
    $errLog = Join-Path $logDirectory 'stderr.log'
    $item = Add-ManifestItem $Component.id $Component.name $Kind $Component.port $Component.healthPath $Component.probe 'orchestrator' 0 $null $Command $Order $outLog $errLog
    $runtime = Start-ResolveDevProcess -Job $job -Id $Component.id -Command $Command -WorkingDirectory $WorkingDirectory -LogsDirectory $paths.Logs -Environment $Environment -SensitiveValues $sensitiveValues
    $item.pid = $runtime.pid; $item.startedUtc = $runtime.startedUtc
    $runtimeProcesses.Add([pscustomobject]@{ item = $item; process = $runtime.process })
    Write-ResolveDevManifest $manifest $paths.Manifest
    Write-Host ('[START] {0} - waiting for readiness...' -f $Component.name) -ForegroundColor Yellow
    if ($Kind -eq 'infrastructure') { Wait-ForInfra $Component $item $runtime $Config }
    else { Wait-ForService $Component $item $runtime }
    Write-Host ("[OK] {0,-22} {1}" -f $Component.name, $Component.port) -ForegroundColor Green
}

try {
    if (-not (Test-Path -LiteralPath $paths.Logs -PathType Container)) { New-Item -ItemType Directory -Path $paths.Logs -Force | Out-Null }
    try {
        $lockHandle = [IO.File]::Open($paths.Lock, [IO.FileMode]::OpenOrCreate, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None)
    } catch [IO.IOException] {
        $existing = Read-ResolveDevManifest $config
        if ($existing -and (Test-ResolveDevProcess -ProcessId ([int]$existing.supervisor.pid) -StartedUtc $existing.supervisor.startedUtc)) {
            Write-Host "Resolve is already managed by supervisor PID $($existing.supervisor.pid). No duplicate processes were started." -ForegroundColor Yellow
            exit 0
        }
        throw 'The orchestration lock is held but its owner could not be verified. Inspect logs/dev/manager.lock before retrying.'
    }

    $node = (& node --version 2>$null | Select-Object -First 1)
    if ($node -notmatch '^v(\d+)\.' -or [int]$Matches[1] -lt 20) { throw 'Node.js 20 or newer is required.' }
    $job = New-ResolveDevJob
    [ResolveDev.ProcessManager]::RegisterConsoleCancelHandler()
    $manifest = [pscustomobject]@{
        runId = $runId; state = 'starting'; startedUtc = [DateTime]::UtcNow.ToString('o')
        supervisor = [pscustomobject]@{ pid = $PID; startedUtc = (Get-Process -Id $PID).StartTime.ToUniversalTime().ToString('o') }
        frontendUrl = $config.frontendUrl; failure = $null; items = @()
    }
    Write-ResolveDevManifest $manifest $paths.Manifest
    if (Test-Path -LiteralPath $paths.StopRequest) { Remove-Item -LiteralPath $paths.StopRequest -Force }
    $sensitiveValues = Get-ResolveDevSensitiveValues $config
    Write-Host '====================================================' -ForegroundColor Cyan
    Write-Host '          RESOLVE NATIVE DEVELOPMENT START' -ForegroundColor Cyan
    Write-Host '====================================================' -ForegroundColor Cyan

    & powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'check-prerequisites.ps1')
    if ($LASTEXITCODE -ne 0) { throw 'Prerequisite validation failed. No components were started.' }

    $nativeRoot = $config.native.nativeRoot
    foreach ($directoryKey in @('seaweedMaster','seaweedVolume','seaweedFiler')) {
        $directory = $config.native.directories[$directoryKey]
        if (-not (Test-Path -LiteralPath $directory -PathType Container)) {
            New-Item -ItemType Directory -Path $directory -Force | Out-Null
            Write-Host "Created empty SeaweedFS directory: $directory" -ForegroundColor Yellow
        }
    }

    $order = 0
    foreach ($component in $config.infrastructure) {
        $order++
        $command = Get-LaunchCommand $component $config
        $environment = @{}
        if ($component.id -eq 'kafka') {
            $environment.KAFKA_HEAP_OPTS = '-Xmx1G -Xms1G'
            $javaBin = Split-Path -Parent $config.native.executables.java
            $environment.JAVA_HOME = Split-Path -Parent $javaBin
            $environment.PATH = "$javaBin;$env:PATH"
        }
        $workingDirectory = $nativeRoot
        if ($component.id -eq 'mysql') { $workingDirectory = Split-Path -Parent $config.native.files.mysqlConfig }
        if ($component.id -eq 'postgres') { $workingDirectory = $config.native.files.postgresData }
        if ($component.id -like 'seaweed-*') { $workingDirectory = Split-Path -Parent $config.native.executables.seaweedfs }
        if ($component.id -eq 'kafka') { $workingDirectory = Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $config.native.executables.kafkaServerStart)) }
        if ($component.id -eq 'clamav') { $workingDirectory = Split-Path -Parent $config.native.executables.clamd }
        if ($component.id -eq 'mailpit') { $workingDirectory = Split-Path -Parent $config.native.executables.mailpit }
        Start-Component $component 'infrastructure' $order $command $environment $workingDirectory $config
    }

    $serviceOrder = 100
    foreach ($service in $config.services) {
        $serviceOrder++
        $directory = Get-ResolveDevServicePath $config $service
        $script = $service.script
        $command = "call npm.cmd run $script"
        Start-Component $service 'service' $serviceOrder $command @{} $directory $config
    }

    $manifest.state = 'ready'
    Write-ResolveDevManifest $manifest $paths.Manifest
    Write-Host '====================================================' -ForegroundColor Green
    Write-Host '             RESOLVE IS RUNNING' -ForegroundColor Green
    Write-Host '====================================================' -ForegroundColor Green
    Write-Host "Frontend: $($config.frontendUrl)" -ForegroundColor Cyan
    Write-Host 'Mailpit:  http://127.0.0.1:8025' -ForegroundColor Cyan
    Write-Host "Logs:     $($paths.Logs)"
    Write-Host 'Press Ctrl+C or run npm run dev:stop to stop processes owned by this orchestrator.'

    $lastHealthCheck = [DateTime]::MinValue
    while ($true) {
        if ([ResolveDev.ProcessManager]::IsCancelRequested()) { break }
        if (Test-Path -LiteralPath $paths.StopRequest -PathType Leaf) {
            $request = Get-Content -LiteralPath $paths.StopRequest -Raw -ErrorAction SilentlyContinue
            if ($request -eq $runId) { break }
        }
        foreach ($runtime in $runtimeProcesses) {
            if ($runtime.process.HasExited) {
                $runtime.item.state = 'failed'
                $manifest.state = 'failed'
                Write-ResolveDevManifest $manifest $paths.Manifest
                throw "$($runtime.item.name) exited unexpectedly with code $($runtime.process.ExitCode). See $($runtime.item.stderrLog)."
            }
        }
        if (([DateTime]::UtcNow - $lastHealthCheck).TotalSeconds -ge 15) {
            foreach ($item in $manifestItems) {
                $probe = if ($item.kind -eq 'infrastructure') {
                    $component = $config.infrastructure | Where-Object id -eq $item.id | Select-Object -First 1
                    Test-ResolveInfrastructureProbe $component $config
                } else {
                    $service = $config.services | Where-Object id -eq $item.id | Select-Object -First 1
                    Test-ResolveReadyEndpoint $service
                }
                if (-not $probe.Ready -and $item.state -eq 'ready') {
                    $item.state = 'degraded'; $item.detail = $probe.Detail; $manifest.state = 'degraded'
                    Write-Host ('[DEGRADED] {0}: {1}. No automatic restart will be attempted.' -f $item.name, $probe.Detail) -ForegroundColor Red
                } elseif ($probe.Ready -and $item.state -eq 'degraded') {
                    $item.state = 'ready'; $item.detail = $probe.Detail
                }
            }
            Write-ResolveDevManifest $manifest $paths.Manifest
            $lastHealthCheck = [DateTime]::UtcNow
        }
        Start-Sleep -Seconds 2
    }
} catch {
    if ($job -ne [IntPtr]::Zero -and [ResolveDev.ProcessManager]::IsCancelRequested()) {
        $exitCode = 0
        Write-Host "`nShutdown requested; cleaning up orchestrator-owned processes..." -ForegroundColor Yellow
    } else {
        $exitCode = 1
        Write-Host ("`n[FAILED] {0}" -f $_.Exception.Message) -ForegroundColor Red
        if ($manifest) { $manifest.state = 'failed'; $manifest.failure = $_.Exception.Message; try { Write-ResolveDevManifest $manifest $paths.Manifest } catch { } }
    }
} finally {
    if ($job -ne [IntPtr]::Zero) { [ResolveDev.ProcessManager]::UnregisterConsoleCancelHandler() }
    if ($job -ne [IntPtr]::Zero) {
        $manifest.state = 'stopping'
        try { Write-ResolveDevManifest $manifest $paths.Manifest } catch { }
        Stop-ResolveDevOwnedProcesses -Items @($manifestItems) -Job $job -GraceSeconds 5
    }
    if (Test-Path -LiteralPath $paths.StopRequest) { Remove-Item -LiteralPath $paths.StopRequest -Force -ErrorAction SilentlyContinue }
    if ($manifest -and $exitCode -eq 0) {
        try { Remove-Item -LiteralPath $paths.Manifest -Force -ErrorAction SilentlyContinue } catch { }
    }
    if ($lockHandle) { $lockHandle.Dispose() }
    if (Test-Path -LiteralPath $paths.Lock) { Remove-Item -LiteralPath $paths.Lock -Force -ErrorAction SilentlyContinue }
}
if ($exitCode -ne 0) { exit $exitCode }
