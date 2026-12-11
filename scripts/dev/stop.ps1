$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib\process-manager.ps1')
. (Join-Path $PSScriptRoot 'lib/common.ps1')
$config = Get-ResolveDevConfig
$paths = Get-ResolveDevPaths -Config $config
$manifest = Read-ResolveDevManifest $config
if (-not $manifest) {
    if (Test-Path -LiteralPath $paths.Lock) {
        try {
            $staleLock = [IO.File]::Open($paths.Lock, [IO.FileMode]::Open, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None)
            $staleLock.Dispose()
            Remove-Item -LiteralPath $paths.Lock -Force -ErrorAction SilentlyContinue
        } catch [IO.IOException] { Write-Host 'The orchestrator lock is still held; it was left untouched.' -ForegroundColor Yellow }
    }
    Write-Host 'No active Resolve orchestrator manifest. Existing external services are left untouched.' -ForegroundColor Yellow
    return
}

$managerAlive = Test-ResolveDevProcess -ProcessId ([int]$manifest.supervisor.pid) -StartedUtc $manifest.supervisor.startedUtc
if ($managerAlive) {
    Set-Content -LiteralPath $paths.StopRequest -Value $manifest.runId -NoNewline -Encoding ASCII
    Write-Host 'Requested shutdown from the active Resolve orchestrator. Only processes it started will be stopped.'
    $deadline = [DateTime]::UtcNow.AddSeconds(30)
    while ([DateTime]::UtcNow -lt $deadline -and (Test-ResolveDevProcess -ProcessId ([int]$manifest.supervisor.pid) -StartedUtc $manifest.supervisor.startedUtc)) { Start-Sleep -Milliseconds 500 }
    if (Test-ResolveDevProcess -ProcessId ([int]$manifest.supervisor.pid) -StartedUtc $manifest.supervisor.startedUtc) {
        Write-Host 'The orchestrator did not exit after the stop request. Stopping only its verified supervisor process; its Windows job object cleans up owned children.' -ForegroundColor Yellow
        Stop-Process -Id ([int]$manifest.supervisor.pid) -Force -ErrorAction SilentlyContinue
    }
} else {
    Write-Host 'The orchestrator is no longer running. Its job object should already have terminated owned children; external services will not be touched.' -ForegroundColor Yellow
    foreach ($item in @($manifest.items | Where-Object { $_.owner -eq 'orchestrator' })) {
        if (Test-ResolveDevProcess -ProcessId ([int]$item.pid) -StartedUtc $item.startedUtc) {
            Write-Host "Found an owned process that outlived its supervisor ($($item.name), PID $($item.pid)); stopping its verified process tree."
            $killResult = Invoke-ResolveDevTaskKill -ProcessId ([int]$item.pid) -Force
            if ($killResult.ExitCode -ne 0) {
                Write-Warning "Could not force-stop $($item.name) process tree (exit $($killResult.ExitCode)): $(@($killResult.Output) -join ' | ')"
            }
        }
    }
}

$managerAlive = Test-ResolveDevProcess -ProcessId ([int]$manifest.supervisor.pid) -StartedUtc $manifest.supervisor.startedUtc
if ($managerAlive) {
    $waitDeadline = [DateTime]::UtcNow.AddSeconds(10)
    while ([DateTime]::UtcNow -lt $waitDeadline -and (Test-Path -LiteralPath $paths.Lock)) { Start-Sleep -Milliseconds 250 }
    $managerAlive = Test-ResolveDevProcess -ProcessId ([int]$manifest.supervisor.pid) -StartedUtc $manifest.supervisor.startedUtc
}
if (-not $managerAlive -and (Test-Path -LiteralPath $paths.Lock)) {
    # Remove a stale lock only after opening it exclusively proves no live supervisor holds it.
    try {
        $staleLock = [IO.File]::Open($paths.Lock, [IO.FileMode]::Open, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None)
        $staleLock.Dispose()
        Remove-Item -LiteralPath $paths.Lock -Force -ErrorAction SilentlyContinue
    } catch [IO.IOException] { Write-Host 'A live process still holds the orchestrator lock; it was left untouched.' -ForegroundColor Yellow }
}
if (Test-Path -LiteralPath $paths.StopRequest) { Remove-Item -LiteralPath $paths.StopRequest -Force -ErrorAction SilentlyContinue }
if (Test-Path -LiteralPath $paths.Manifest) {
    $current = Read-ResolveDevManifest $config
    if (-not $current -or -not (Test-ResolveDevProcess -ProcessId ([int]$current.supervisor.pid) -StartedUtc $current.supervisor.startedUtc)) {
        Remove-Item -LiteralPath $paths.Manifest -Force -ErrorAction SilentlyContinue
    }
}
Write-Host 'Stop request complete. Processes reused from the environment remain running.' -ForegroundColor Green
