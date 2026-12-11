param([Parameter(Mandatory, Position = 0)][string]$ServiceId)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib\common.ps1')

$config = Get-ResolveDevConfig
$service = $config.services | Where-Object { $_.id -eq $ServiceId } | Select-Object -First 1
if (-not $service) {
    $validIds = ($config.services | ForEach-Object { $_.id }) -join ', '
    throw "Unknown service '$ServiceId'. Choose one of: $validIds."
}

$paths = Get-ResolveDevPaths -Config $config
$manifest = Read-ResolveDevManifest $config
if (-not $manifest) { throw 'Resolve is not running under the development supervisor.' }
if (-not (Test-ResolveDevProcess -ProcessId ([int]$manifest.supervisor.pid) -StartedUtc $manifest.supervisor.startedUtc)) {
    throw 'The Resolve development supervisor is not running.'
}
if (@($manifest.capabilities) -notcontains 'service-restart-v1') {
    throw 'The active supervisor predates per-service restart support. Run npm run dev:restart once to load the updated supervisor.'
}

$item = $manifest.items | Where-Object { $_.id -eq $service.id } | Select-Object -First 1
if (-not $item) { throw "Service '$($service.id)' has not been started by this supervisor." }
if ($item.owner -ne 'orchestrator') {
    throw "Service '$($service.id)' is externally managed and cannot be restarted by the Resolve supervisor."
}
if (Test-Path -LiteralPath $paths.RestartRequest -PathType Leaf) {
    throw 'Another service restart is already in progress.'
}

$request = [pscustomobject]@{
    requestId = [Guid]::NewGuid().ToString('N')
    runId = $manifest.runId
    serviceId = $service.id
}
$temporaryPath = $paths.RestartRequest + '.' + $request.requestId + '.tmp'
try {
    $request | ConvertTo-Json -Compress | Set-Content -LiteralPath $temporaryPath -Encoding ASCII
    Move-Item -LiteralPath $temporaryPath -Destination $paths.RestartRequest

    $deadline = [DateTime]::UtcNow.AddSeconds([int]$service.timeoutSeconds + 45)
    while ([DateTime]::UtcNow -lt $deadline) {
        if (-not (Test-ResolveDevProcess -ProcessId ([int]$manifest.supervisor.pid) -StartedUtc $manifest.supervisor.startedUtc)) {
            throw 'The development supervisor exited while the service restart was in progress.'
        }
        $latest = Read-ResolveDevManifest $config
        $result = $latest.lastServiceRestart
        if ($result -and $result.requestId -eq $request.requestId) {
            if ($result.status -eq 'ready') {
                Write-Host "Service '$($service.id)' restarted and is ready." -ForegroundColor Green
                return
            }
            if ($result.status -eq 'failed') {
                throw "Service '$($service.id)' restart failed: $($result.detail)"
            }
        }
        Start-Sleep -Milliseconds 250
    }
    throw "Timed out waiting for '$($service.id)' to become ready. Check logs/dev/$($service.id)/stderr.log."
} finally {
    if (Test-Path -LiteralPath $temporaryPath) {
        Remove-Item -LiteralPath $temporaryPath -Force -ErrorAction SilentlyContinue
    }
}
