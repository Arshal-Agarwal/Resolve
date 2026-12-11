$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '..\lib\common.ps1')
. (Join-Path $PSScriptRoot '..\lib\process-manager.ps1')
$config = Get-ResolveDevConfig
$paths = Get-ResolveDevPaths $config
$testDirectory = Join-Path $paths.Logs 'process-manager-tests'
if (-not (Test-Path -LiteralPath $testDirectory -PathType Container)) { New-Item -ItemType Directory -Path $testDirectory -Force | Out-Null }
$failures = [Collections.Generic.List[string]]::new()
$childPidFile = Join-Path $testDirectory 'job-child.pid'
if (Test-Path -LiteralPath $childPidFile) { Remove-Item -LiteralPath $childPidFile -Force }

Write-Host 'Process manager safety tests' -ForegroundColor Cyan
$healthConfig = [pscustomobject]@{
    infrastructure = @([pscustomobject]@{ id='redis'; name='Redis'; port=6379 })
    services = @(
        [pscustomobject]@{ id='case'; name='Case Management'; port=3003 },
        [pscustomobject]@{ id='audit'; name='Audit'; port=3002; optional=$true }
    )
}
$healthManifest = [pscustomobject]@{
    startedUtc = '2026-01-01T00:00:00Z'
    healthCheckedUtc = '2026-01-01T00:00:15Z'
    items = @(
        [pscustomobject]@{ id='redis'; state='ready'; detail='PONG' },
        [pscustomobject]@{ id='case'; state='failed'; detail='Process exited unexpectedly' },
        [pscustomobject]@{ id='audit'; state='degraded'; detail='HTTP 503' }
    )
}
try {
    $healthSnapshot = Get-ResolveDevHealthSnapshot -Manifest $healthManifest -Config $healthConfig
    if ($healthSnapshot.complete -or $healthSnapshot.services[0].status -ne 'operational' -or
        $healthSnapshot.services[1].status -ne 'failed' -or
        $healthSnapshot.checkedAt -ne $healthManifest.healthCheckedUtc) {
        throw 'The health endpoint snapshot did not report current component states.'
    }
    $healthManifest.items[1].state = 'ready'
    $healthSnapshot = Get-ResolveDevHealthSnapshot -Manifest $healthManifest -Config $healthConfig
    if (-not $healthSnapshot.complete -or $healthSnapshot.status -ne 'operational' -or
        -not $healthSnapshot.services[2].optional) {
        throw 'An unavailable optional service incorrectly degraded required application health.'
    }
    $healthManifest.items[1].state = 'failed'

    $healthListener = Start-ResolveDevHealthListener -Port 0
    try {
        $healthPort = $healthListener.LocalEndpoint.Port
        $healthClient = [Net.Sockets.TcpClient]::new()
        $healthClient.Connect([Net.IPAddress]::Loopback, $healthPort)
        $requestBytes = [Text.Encoding]::ASCII.GetBytes("GET /health/services HTTP/1.1`r`nHost: localhost`r`n`r`n")
        $healthClient.GetStream().Write($requestBytes, 0, $requestBytes.Length)
        $acceptedClient = $healthListener.AcceptTcpClient()
        Send-ResolveDevHealthResponse -Client $acceptedClient -Manifest $healthManifest -Config $healthConfig
        $responseReader = [IO.StreamReader]::new($healthClient.GetStream())
        $responseText = $responseReader.ReadToEnd()
        if ($responseText -notmatch 'HTTP/1\.1 200 OK' -or $responseText -notmatch '"status":"failed"') {
            throw 'The health endpoint did not return the component health JSON.'
        }
        $healthClient.Dispose()
    } finally {
        $healthListener.Stop()
    }
    Write-Host '[PASS] Loopback health endpoint reports per-component status.' -ForegroundColor Green
} catch {
    $failures.Add($_.Exception.Message)
}

$job = New-ResolveDevJob
try {
    $childCommand = 'powershell.exe -NoProfile -NonInteractive -Command "Set-Content -LiteralPath ''{0}'' -Value $PID; Start-Sleep -Seconds 60"' -f $childPidFile
    $wrapper = Start-ResolveDevProcess -Job $job -Id 'process-manager-job-test' -Command $childCommand -WorkingDirectory $config.root -LogsDirectory $testDirectory
    $deadline = [DateTime]::UtcNow.AddSeconds(10)
    while ([DateTime]::UtcNow -lt $deadline -and -not (Test-Path -LiteralPath $childPidFile)) { Start-Sleep -Milliseconds 200 }
    if (-not (Test-Path -LiteralPath $childPidFile)) { throw 'The child test process did not start.' }
    $childPid = [int](Get-Content -LiteralPath $childPidFile -Raw)
    if (-not (Test-ResolveDevProcess $childPid $null)) { throw 'The child test process exited too early.' }
    if (-not [ResolveDev.ProcessManager]::IsInJob($childPid, $job)) { throw 'The child did not inherit the orchestrator job object.' }
    $processTree = @(Get-ResolveDevProcessTree -ProcessId $childPid)
    if (@($processTree | Where-Object { $_.pid -eq $wrapper.pid }).Count -eq 0) { throw 'The Windows parent-process chain did not resolve the child to its managed launcher.' }
    Close-ResolveDevJob $job
    $job = [IntPtr]::Zero
    $deadline = [DateTime]::UtcNow.AddSeconds(5)
    while ([DateTime]::UtcNow -lt $deadline -and (Test-ResolveDevProcess $childPid $null)) { Start-Sleep -Milliseconds 200 }
    if (Test-ResolveDevProcess $childPid $null) { throw 'Closing the job object did not terminate its descendant.' }
    Write-Host '[PASS] Job-object closure terminates a descendant after the supervisor exits.' -ForegroundColor Green
} catch {
    $failures.Add($_.Exception.Message)
    if ($job -ne [IntPtr]::Zero) { Close-ResolveDevJob $job; $job = [IntPtr]::Zero }
}

$job = New-ResolveDevJob
try {
    $fakeSecret = 'resolve-log-redaction-' + [Guid]::NewGuid().ToString('N')
    $logProcess = Start-ResolveDevProcess -Job $job -Id 'process-manager-redaction-test' -Command "echo $fakeSecret" -WorkingDirectory $config.root -LogsDirectory $testDirectory -SensitiveValues @($fakeSecret)
    if (-not $logProcess.process.WaitForExit(10000)) { throw 'The log redaction test command did not exit.' }
    $logContent = Get-Content -LiteralPath $logProcess.stdoutLog -Raw -ErrorAction SilentlyContinue
    if ($logContent -match [regex]::Escape($fakeSecret) -or $logContent -notmatch '\[REDACTED\]') { throw 'Sensitive output was not redacted in the service log.' }
    Write-Host '[PASS] Registered sensitive values are redacted from captured logs.' -ForegroundColor Green
} catch {
    $failures.Add($_.Exception.Message)
} finally {
    Close-ResolveDevJob $job
    $redactionLauncher = Join-Path $testDirectory 'process-manager-redaction-test\launch.cmd'
    if (Test-Path -LiteralPath $redactionLauncher) { Remove-Item -LiteralPath $redactionLauncher -Force }
}

$job = New-ResolveDevJob
$unrelated = $null
try {
    $unrelated = Start-Process -FilePath powershell.exe -ArgumentList '-NoProfile -NonInteractive -Command "Start-Sleep -Seconds 60"' -PassThru -WindowStyle Hidden
    $owned = Start-ResolveDevProcess -Job $job -Id 'process-manager-stop-test' -Command 'timeout /t 60 /nobreak >nul' -WorkingDirectory $config.root -LogsDirectory $testDirectory
    Start-Sleep -Seconds 2
    $item = [pscustomobject]@{ id='stop-test'; name='owned test process'; owner='orchestrator'; pid=$owned.pid; startedUtc=$owned.startedUtc; order=1 }
    Stop-ResolveDevOwnedProcesses -Items @($item) -Job $job -GraceSeconds 1
    $job = [IntPtr]::Zero
    if (Test-ResolveDevProcess $owned.pid $owned.startedUtc) { throw 'The owned test process remained after stop.' }
    if (-not (Test-ResolveDevProcess $unrelated.Id $null)) { throw 'The unrelated control process was stopped.' }
    Write-Host '[PASS] Stop terminates the verified owned tree and leaves an unrelated process alive.' -ForegroundColor Green
} catch {
    $failures.Add($_.Exception.Message)
    if ($job -ne [IntPtr]::Zero) { Close-ResolveDevJob $job; $job = [IntPtr]::Zero }
} finally {
    if ($unrelated -and (Test-ResolveDevProcess $unrelated.Id $null)) { Stop-Process -Id $unrelated.Id -Force -ErrorAction SilentlyContinue }
}

$job = New-ResolveDevJob
try {
    $first = Start-ResolveDevProcess -Job $job -Id 'process-manager-restart-first' -Command 'timeout /t 60 /nobreak >nul' -WorkingDirectory $config.root -LogsDirectory $testDirectory
    Start-Sleep -Seconds 1
    $firstItem = [pscustomobject]@{
        id='restart-first'; name='first test service'; owner='orchestrator'
        pid=$first.pid; startedUtc=$first.startedUtc; order=1
    }
    Stop-ResolveDevOwnedProcesses -Items @($firstItem) -Job $job -GraceSeconds 1 -KeepJob
    if (Test-ResolveDevProcess $first.pid $first.startedUtc) { throw 'The selected process remained after a keep-job stop.' }

    $second = Start-ResolveDevProcess -Job $job -Id 'process-manager-restart-second' -Command 'timeout /t 60 /nobreak >nul' -WorkingDirectory $config.root -LogsDirectory $testDirectory
    if (-not [ResolveDev.ProcessManager]::IsInJob($second.pid, $job)) { throw 'The supervisor job was closed while restarting one process.' }
    Write-Host '[PASS] A managed process can be stopped while retaining its supervisor job.' -ForegroundColor Green
} catch {
    $failures.Add($_.Exception.Message)
} finally {
    Close-ResolveDevJob $job
    $job = [IntPtr]::Zero
}

try {
    $missingPid = 2147483647
    if (Get-Process -Id $missingPid -ErrorAction SilentlyContinue) {
        throw "The test PID $missingPid unexpectedly exists."
    }
    $taskKillResult = Invoke-ResolveDevTaskKill -ProcessId $missingPid -Force
    if ($taskKillResult.ExitCode -eq 0) {
        throw 'taskkill unexpectedly succeeded for a missing process.'
    }
    Write-Host '[PASS] taskkill failures are captured without terminating cleanup.' -ForegroundColor Green
} catch {
    $failures.Add($_.Exception.Message)
}

if ($failures.Count) {
    foreach ($failure in $failures) { Write-Host "[FAIL] $failure" -ForegroundColor Red }
    exit 1
}
Write-Host 'All process-manager safety tests passed.' -ForegroundColor Green
