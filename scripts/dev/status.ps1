$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib/common.ps1')
. (Join-Path $PSScriptRoot 'lib/health-checks.ps1')
. (Join-Path $PSScriptRoot 'lib/process-manager.ps1')
$config = Get-ResolveDevConfig
$manifest = Read-ResolveDevManifest $config
$items = @()
if ($manifest) { $items = @($manifest.items) }

Write-Host 'Resolve local development status' -ForegroundColor Cyan
if ($manifest) {
    $managerAlive = Test-ResolveDevProcess -ProcessId ([int]$manifest.supervisor.pid) -StartedUtc $manifest.supervisor.startedUtc
    if ($managerAlive) { Write-Host "Orchestrator: RUNNING (PID $($manifest.supervisor.pid)); state=$($manifest.state); started=$($manifest.startedUtc)" }
    else { Write-Host "Orchestrator: not running (stale manifest); last state=$($manifest.state); started=$($manifest.startedUtc)" -ForegroundColor Yellow }
    if ($manifest.failure) { Write-Host "Last failure: $($manifest.failure)" -ForegroundColor Red }
} else { Write-Host 'Orchestrator: not managing a session' }

function Get-ResolveDevManagedProcessLabel($Item) {
    if (-not (Test-ResolveDevProcess -ProcessId ([int]$Item.pid) -StartedUtc $Item.startedUtc)) { return 'PROCESS EXITED' }
    if ([int]$Item.servicePid -gt 0) {
        $tree = @(Get-ResolveDevProcessTree -ProcessId ([int]$Item.servicePid))
        if (@($tree | Where-Object { $_.pid -eq [int]$Item.pid }).Count -gt 0) {
            return "MANAGED $($Item.serviceProcessName) PID $($Item.servicePid) (launcher $($Item.pid))"
        }
    }
    return "MANAGED launcher PID $($Item.pid)"
}

$rows = [Collections.Generic.List[object]]::new()
foreach ($component in $config.infrastructure) {
    $item = $items | Where-Object id -eq $component.id | Select-Object -First 1
    $health = Test-ResolveInfrastructureProbe $component $config
    $processState = 'NOT RUNNING'
    if ($item -and $item.owner -eq 'orchestrator') { $processState = Get-ResolveDevManagedProcessLabel $item }
    elseif (($item -and $item.owner -eq 'external') -or (-not $item -and $health.Ready)) { $processState = 'EXTERNAL' }
    $healthDetail = if ($item -and $item.state -eq 'failed') { $item.detail } else { $health.Detail }
    $rows.Add([pscustomobject]@{ Name=$component.name; Process=$processState; Health=$healthDetail; Ready=[bool]$health.Ready; Optional=[bool]$component.optional; Port=$component.port })
}
foreach ($service in $config.services) {
    $item = $items | Where-Object id -eq $service.id | Select-Object -First 1
    $health = Test-ResolveReadyEndpoint $service
    $processState = 'NOT RUNNING'
    if ($item -and $item.owner -eq 'orchestrator') { $processState = Get-ResolveDevManagedProcessLabel $item }
    elseif (($item -and $item.owner -eq 'external') -or (-not $item -and $health.Ready)) { $processState = 'EXTERNAL' }
    $healthDetail = if ($item -and $item.state -eq 'failed') { $item.detail } else { $health.Detail }
    $rows.Add([pscustomobject]@{ Name=$service.name; Process=$processState; Health=$healthDetail; Ready=[bool]$health.Ready; Optional=[bool]$service.optional; Port=$service.port })
}
$rows | Format-Table Name, Process, Health, Port -AutoSize
if ($manifest -and $manifest.state -eq 'ready' -and (@($rows | Where-Object { -not $_.Ready -and -not $_.Optional }).Count -eq 0)) {
    Write-Host "Frontend: $($config.frontendUrl)" -ForegroundColor Green
    Write-Host 'S3 bucket connectivity is included in Document readiness; bucket creation is never performed by status or startup.'
}
