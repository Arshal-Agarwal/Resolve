$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib/common.ps1')
. (Join-Path $PSScriptRoot 'lib/health-checks.ps1')
. (Join-Path $PSScriptRoot 'lib/process-manager.ps1')

$config = Get-ResolveDevConfig
$paths = Get-ResolveDevPaths -Config $config
$requiredComponentIds = @($config.infrastructure | ForEach-Object { $_.id }) +
    @($config.services | Where-Object { -not $_.optional } | ForEach-Object { $_.id })
$runId = [Guid]::NewGuid().ToString('N')
$job = [IntPtr]::Zero
$lockHandle = $null
$healthListener = $null
$runtimeProcesses = [Collections.Generic.List[object]]::new()
$manifestItems = [Collections.Generic.List[object]]::new()
$manifest = $null
$exitCode = 0

function Get-QuotedArgument([string]$Value) { return '"' + $Value.Replace('"', '""') + '"' }
function Test-RequiredComponentsReady {
    return @($manifestItems | Where-Object {
        $_.id -in $requiredComponentIds -and $_.state -ne 'ready'
    }).Count -eq 0
}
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
function Wait-ForInfra($Component, $Item, $Runtime, $Config, $HealthListener) {
    $until = [DateTime]::UtcNow.AddSeconds([int]$Component.timeoutSeconds)
    $lastProbeDetail = 'no probe result'
    while ([DateTime]::UtcNow -lt $until) {
        if ($HealthListener) { Invoke-ResolveDevHealthRequests -Listener $HealthListener -Manifest $manifest -Config $Config }
        if ([ResolveDev.ProcessManager]::IsCancelRequested()) { throw 'Startup cancelled by Ctrl+C.' }
        $probe = Test-ResolveInfrastructureProbe -Component $Component -Config $Config
        $lastProbeDetail = $probe.Detail
        if ($probe.Ready) {
            $listener = Get-ResolveDevOwnedListener $Item
            if ($listener) { $Item.servicePid = $listener.pid; $Item.serviceParentPid = $listener.parentPid; $Item.serviceProcessName = $listener.name }
            $Item.state = 'ready'; $Item.detail = $probe.Detail
            $manifest.healthCheckedUtc = [DateTime]::UtcNow.ToString('o')
            Write-ResolveDevManifest $manifest $paths.Manifest
            return
        }
        if ($Runtime.process.HasExited) { throw "$($Component.name) process exited before readiness ($lastProbeDetail). Logs: $($Item.stdoutLog) and $($Item.stderrLog)" }
        Start-Sleep -Seconds 2
    }
    throw "$($Component.name) did not become ready within $($Component.timeoutSeconds)s ($lastProbeDetail). Logs: $($Item.stdoutLog) and $($Item.stderrLog)"
}
function Wait-ForService($Service, $Item, $Runtime, $Config, $HealthListener) {
    $until = [DateTime]::UtcNow.AddSeconds([int]$Service.timeoutSeconds)
    $lastProbeDetail = 'no probe result'
    while ([DateTime]::UtcNow -lt $until) {
        if ($HealthListener) { Invoke-ResolveDevHealthRequests -Listener $HealthListener -Manifest $manifest -Config $Config }
        if ([ResolveDev.ProcessManager]::IsCancelRequested()) { throw 'Startup cancelled by Ctrl+C.' }
        $probe = Test-ResolveReadyEndpoint -Service $Service
        $lastProbeDetail = $probe.Detail
        if ($probe.Ready) {
            $listener = Get-ResolveDevOwnedListener $Item
            if ($listener) { $Item.servicePid = $listener.pid; $Item.serviceParentPid = $listener.parentPid; $Item.serviceProcessName = $listener.name }
            $Item.state = 'ready'; $Item.detail = $probe.Detail
            $manifest.healthCheckedUtc = [DateTime]::UtcNow.ToString('o')
            Write-ResolveDevManifest $manifest $paths.Manifest
            return
        }
        if ($Runtime.process.HasExited) { throw "$($Service.name) process exited before readiness. Logs: $($Item.stdoutLog) and $($Item.stderrLog)" }
        Start-Sleep -Seconds 2
    }
    throw "$($Service.name) did not become ready within $($Service.timeoutSeconds)s ($lastProbeDetail). Logs: $($Item.stdoutLog) and $($Item.stderrLog)"
}
function Start-Component($Component, $Kind, $Order, $Command, $Environment, $WorkingDirectory, $Config) {
    $probe = if ($Kind -eq 'infrastructure') { Test-ResolveInfrastructureProbe -Component $Component -Config $Config } else { Test-ResolveReadyEndpoint -Service $Component }
    if ($probe.Ready) {
        $item = Add-ManifestItem $Component.id $Component.name $Kind $Component.port $Component.healthPath $Component.probe 'external' 0 $null '' $Order $null $null
        $item.state = 'ready'; $item.detail = "reused: $($probe.Detail)"
        $manifest.healthCheckedUtc = [DateTime]::UtcNow.ToString('o')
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
    if ($Kind -eq 'service' -and $Component.optional) {
        $item.detail = 'Optional service launched; readiness is monitored without blocking application startup.'
        Write-ResolveDevManifest $manifest $paths.Manifest
        Write-Host ("[START] Optional {0} launched; continuing without waiting for readiness." -f $Component.name) -ForegroundColor Yellow
        return
    }
    Write-Host ('[START] {0} - waiting for readiness...' -f $Component.name) -ForegroundColor Yellow
    if ($Kind -eq 'infrastructure') { Wait-ForInfra $Component $item $runtime $Config $healthListener }
    else { Wait-ForService $Component $item $runtime $Config $healthListener }
    Write-Host ("[OK] {0,-22} {1}" -f $Component.name, $Component.port) -ForegroundColor Green
}
function Restart-ResolveDevManagedService($Service, $Item, $Config, $HealthListener) {
    if ($Item.owner -ne 'orchestrator') {
        throw "Service '$($Service.id)' is not owned by this orchestrator."
    }

    $managedRuntime = $runtimeProcesses | Where-Object { $_.item.id -eq $Service.id } | Select-Object -First 1
    Stop-ResolveDevOwnedProcesses -Items @($Item) -Job $job -GraceSeconds 3 -KeepJob
    if ($managedRuntime) {
        $runtimeProcesses.Remove($managedRuntime) | Out-Null
        $managedRuntime.process.Dispose()
    }

    $portDeadline = [DateTime]::UtcNow.AddSeconds(10)
    while ([DateTime]::UtcNow -lt $portDeadline -and (Test-ResolveTcpPort '127.0.0.1' ([int]$Service.port) 250)) {
        Start-Sleep -Milliseconds 250
    }
    if (Test-ResolveTcpPort '127.0.0.1' ([int]$Service.port) 250) {
        throw "Port $($Service.port) is still occupied after stopping '$($Service.id)'; the remaining listener was left untouched."
    }

    $directory = Get-ResolveDevServicePath $Config $Service
    $command = "call npm.cmd run $($Service.script)"
    $Item.pid = 0
    $Item.startedUtc = $null
    $Item.servicePid = 0
    $Item.serviceParentPid = 0
    $Item.serviceProcessName = ''
    $Item.state = 'starting'
    $Item.detail = 'Restart requested'
    $Item.command = $command
    $manifest.state = 'degraded'
    Write-ResolveDevManifest $manifest $paths.Manifest

    $runtime = Start-ResolveDevProcess -Job $job -Id $Service.id -Command $command `
        -WorkingDirectory $directory -LogsDirectory $paths.Logs -SensitiveValues $sensitiveValues
    $Item.pid = $runtime.pid
    $Item.startedUtc = $runtime.startedUtc
    $runtimeProcesses.Add([pscustomobject]@{ item = $Item; process = $runtime.process })
    Write-ResolveDevManifest $manifest $paths.Manifest
    Wait-ForService $Service $Item $runtime $Config $HealthListener

    $manifest.state = if (@($manifestItems | Where-Object state -ne 'ready').Count -eq 0) { 'ready' } else { 'degraded' }
    $manifest.healthCheckedUtc = [DateTime]::UtcNow.ToString('o')
    Write-ResolveDevManifest $manifest $paths.Manifest
}
function Process-ResolveDevServiceRestartRequest($Config, $HealthListener) {
    if (-not (Test-Path -LiteralPath $paths.RestartRequest -PathType Leaf)) { return }
    $request = $null
    try {
        $request = Get-Content -LiteralPath $paths.RestartRequest -Raw | ConvertFrom-Json
    } catch {
        Remove-Item -LiteralPath $paths.RestartRequest -Force -ErrorAction SilentlyContinue
        Write-Warning "Ignoring invalid service restart request: $($_.Exception.Message)"
        return
    }

    if ($request.runId -ne $runId) {
        Remove-Item -LiteralPath $paths.RestartRequest -Force -ErrorAction SilentlyContinue
        return
    }
    $service = $Config.services | Where-Object { $_.id -eq $request.serviceId } | Select-Object -First 1
    $item = $manifestItems | Where-Object { $_.id -eq $request.serviceId } | Select-Object -First 1
    $manifest.lastServiceRestart = [pscustomobject]@{
        requestId = [string]$request.requestId
        serviceId = [string]$request.serviceId
        status = 'starting'
        detail = ''
    }
    try {
        if (-not $service -or -not $item) { throw "Unknown or unstarted service '$($request.serviceId)'." }
        Restart-ResolveDevManagedService -Service $service -Item $item -Config $Config -HealthListener $HealthListener
        $manifest.lastServiceRestart.status = 'ready'
        $manifest.lastServiceRestart.detail = 'Service readiness check passed.'
        Write-Host "[RESTARTED] $($service.name) is ready." -ForegroundColor Green
    } catch {
        if ($item) {
            $item.state = 'failed'
            $item.detail = $_.Exception.Message
        }
        $manifest.state = 'degraded'
        $manifest.lastServiceRestart.status = 'failed'
        $manifest.lastServiceRestart.detail = $_.Exception.Message
        Write-Warning "Could not restart service '$($request.serviceId)': $($_.Exception.Message)"
    } finally {
        $manifest.healthCheckedUtc = [DateTime]::UtcNow.ToString('o')
        Write-ResolveDevManifest $manifest $paths.Manifest
        Remove-Item -LiteralPath $paths.RestartRequest -Force -ErrorAction SilentlyContinue
    }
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
        capabilities = @('health-monitor-v1', 'service-restart-v1')
        healthCheckedUtc = $null
        lastServiceRestart = $null
        frontendUrl = $config.frontendUrl; failure = $null; items = @()
    }
    Write-ResolveDevManifest $manifest $paths.Manifest
    try {
        $healthListener = Start-ResolveDevHealthListener -Port ([int]$config.healthMonitorPort)
        Write-Host "Service health endpoint: http://127.0.0.1:$($config.healthMonitorPort)/health/services" -ForegroundColor Cyan
    } catch {
        Write-Warning "Could not start the local service health endpoint on port $($config.healthMonitorPort): $($_.Exception.Message)"
    }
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
        try {
            Start-Component $service 'service' $serviceOrder $command @{} $directory $config
        } catch {
            if (-not $service.optional) { throw }
            $item = $manifestItems | Where-Object id -eq $service.id | Select-Object -First 1
            if (-not $item) {
                $item = Add-ManifestItem $service.id $service.name 'service' $service.port `
                    $service.healthPath $null 'optional' 0 $null $command $serviceOrder $null $null
            }
            $item.state = 'degraded'
            $item.detail = $_.Exception.Message
            Write-ResolveDevManifest $manifest $paths.Manifest
            Write-Warning "Optional service '$($service.name)' could not start; continuing without it: $($_.Exception.Message)"
        }
    }

    $manifest.state = if (Test-RequiredComponentsReady) { 'ready' } else { 'degraded' }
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
        Process-ResolveDevServiceRestartRequest -Config $config -HealthListener $healthListener
        foreach ($runtime in $runtimeProcesses) {
            if ($runtime.process.HasExited -and $runtime.item.state -ne 'failed') {
                $runtime.item.state = 'failed'
                $runtime.item.detail = "Process exited unexpectedly with code $($runtime.process.ExitCode); no automatic restart was attempted."
                $manifest.state = 'degraded'
                $manifest.healthCheckedUtc = [DateTime]::UtcNow.ToString('o')
                Write-ResolveDevManifest $manifest $paths.Manifest
                Write-Host ("[FAILED] {0} exited with code {1}. Other services remain running; logs: {2}" -f $runtime.item.name, $runtime.process.ExitCode, $runtime.item.stderrLog) -ForegroundColor Red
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
                if (-not $probe.Ready -and $item.state -in @('ready', 'starting')) {
                    $item.state = 'degraded'; $item.detail = $probe.Detail; $manifest.state = 'degraded'
                    if ($item.id -eq 'audit') {
                        Write-Host ('[OPTIONAL] Audit is unavailable: {0}. The application remains available.' -f $probe.Detail) -ForegroundColor Yellow
                    } else {
                        Write-Host ('[DEGRADED] {0}: {1}. No automatic restart will be attempted.' -f $item.name, $probe.Detail) -ForegroundColor Red
                    }
                } elseif ($probe.Ready -and $item.state -in @('degraded', 'starting')) {
                    $item.state = 'ready'; $item.detail = $probe.Detail
                }
                $manifest.healthCheckedUtc = [DateTime]::UtcNow.ToString('o')
                Write-ResolveDevManifest $manifest $paths.Manifest
                if ($healthListener) {
                    Invoke-ResolveDevHealthRequests -Listener $healthListener -Manifest $manifest -Config $config
                }
            }
            if (Test-RequiredComponentsReady) { $manifest.state = 'ready' }
            elseif ($manifest.state -ne 'stopping') { $manifest.state = 'degraded' }
            $manifest.healthCheckedUtc = [DateTime]::UtcNow.ToString('o')
            Write-ResolveDevManifest $manifest $paths.Manifest
            $lastHealthCheck = [DateTime]::UtcNow
        }
        if ($healthListener) { Invoke-ResolveDevHealthRequests -Listener $healthListener -Manifest $manifest -Config $config }
        Start-Sleep -Milliseconds 250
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
    if ($healthListener) { $healthListener.Stop() }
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
