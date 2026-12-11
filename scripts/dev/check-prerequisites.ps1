$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib/common.ps1')
. (Join-Path $PSScriptRoot 'lib/health-checks.ps1')

$errors = [Collections.Generic.List[string]]::new()
$config = Get-ResolveDevConfig
$paths = Get-ResolveDevPaths -Config $config
Write-Host 'Resolve native development preflight' -ForegroundColor Cyan
Write-Host "Repository: $($config.root)"

function Check-File([string]$Label, [string]$Path, [switch]$Optional) {
    $available = $false
    try { $available = [bool]($Path -and (Test-Path -LiteralPath $Path -ErrorAction Stop)) } catch { $available = $false }
    if ($available) { Write-Host "[OK] $Label" -ForegroundColor Green }
    elseif ($Optional) { Write-Host "[CREATE ON START] $Label is missing; no existing data will be overwritten." -ForegroundColor Yellow }
    else { Write-Host "[ERROR] $Label is missing or unreadable." -ForegroundColor Red; $errors.Add("$Label unavailable") }
}

function Check-Executable([string]$Label, [string]$Path) {
    $available = $false
    try { $available = [bool]($Path -and (Test-Path -LiteralPath $Path -PathType Leaf -ErrorAction Stop)) } catch { $available = $false }
    if ($available) { Write-Host "[OK] $Label" -ForegroundColor Green }
    else { Write-Host "[ERROR] $Label is not configured or not found. Set it in scripts/dev/config.local.json or the documented RESOLVE_*_PATH environment variable." -ForegroundColor Red; $errors.Add("$Label unavailable") }
}

try {
    $node = (& node --version 2>$null | Select-Object -First 1)
    if ($node -match '^v(\d+)\.' -and [int]$Matches[1] -ge 20) { Write-Host "[OK] Node.js $node" -ForegroundColor Green }
    else { throw 'Node.js 20 or newer is required.' }
} catch { Write-Host '[ERROR] Node.js 20 or newer is required.' -ForegroundColor Red; $errors.Add('Node.js unavailable') }
try {
    $npm = Get-Command npm.cmd -ErrorAction Stop
    Write-Host '[OK] npm.cmd' -ForegroundColor Green
} catch { Write-Host '[ERROR] npm.cmd was not found on PATH.' -ForegroundColor Red; $errors.Add('npm.cmd unavailable') }
$native = $config.native
Check-Executable 'MySQL Server' $native.executables.mysqld
Check-Executable 'PostgreSQL Server' $native.executables.postgres
Check-Executable 'PostgreSQL readiness probe' $native.executables.pgIsReady
Check-Executable 'Redis Server' $native.executables.redisServer
Check-Executable 'Redis CLI' $native.executables.redisCli
Check-Executable 'Java runtime' $native.executables.java
if ($native.executables.java -and (Test-Path -LiteralPath $native.executables.java -PathType Leaf)) {
    $savedErrorActionPreference = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        $javaVersionOutput = @(& $native.executables.java -version 2>&1)
        $javaVersion = $javaVersionOutput -join "`n"
    }
    finally { $ErrorActionPreference = $savedErrorActionPreference }
    $javaVersionMatch = [regex]::Match($javaVersion, '"(?<major>\d+)')
    if ($javaVersionMatch.Success -and [int]$javaVersionMatch.Groups['major'].Value -ge 21) {
        Write-Host "[OK] Java $($javaVersionMatch.Groups['major'].Value)" -ForegroundColor Green
    }
    else { Write-Host '[ERROR] Java 21 or newer is required by the configured Kafka distribution.' -ForegroundColor Red; $errors.Add('Java version is unsupported') }
}
Check-Executable 'Kafka server launcher' $native.executables.kafkaServerStart
Check-Executable 'Kafka broker API probe' $native.executables.kafkaApiVersions
Check-Executable 'SeaweedFS' $native.executables.seaweedfs
Check-Executable 'ClamAV daemon' $native.executables.clamd
Check-Executable 'ClamAV readiness probe' $native.executables.clamdscan
Check-Executable 'Mailpit' $native.executables.mailpit

Check-File 'MySQL configuration' $native.files.mysqlConfig
Check-File 'PostgreSQL data directory' $native.files.postgresData
Check-File 'Kafka configuration' $native.files.kafkaConfig
Check-File 'Kafka data directory' $native.files.kafkaData
if ($native.files.kafkaData -and -not (Test-Path -LiteralPath (Join-Path $native.files.kafkaData 'meta.properties') -PathType Leaf)) {
    Write-Host '[ERROR] Kafka KRaft metadata (meta.properties) is missing. Startup will not format or initialize this data directory.' -ForegroundColor Red
    $errors.Add('Kafka data directory is not initialized')
}
Check-File 'ClamAV configuration' $native.files.clamavConfig
Check-File 'SeaweedFS S3 configuration' $native.files.seaweedS3Config
Check-File 'Redis data directory' $native.directories.redisData
Check-File 'SeaweedFS master directory' $native.directories.seaweedMaster -Optional
Check-File 'SeaweedFS volume directory' $native.directories.seaweedVolume -Optional
Check-File 'SeaweedFS filer directory' $native.directories.seaweedFiler -Optional
if ($native.files.mailpitDatabase) {
    $mailpitDirectory = Split-Path -Parent $native.files.mailpitDatabase
    if (Test-Path -LiteralPath $mailpitDirectory -PathType Container) { Write-Host '[OK] Mailpit data directory' -ForegroundColor Green }
    else { Write-Host '[ERROR] Mailpit data directory is missing.' -ForegroundColor Red; $errors.Add('Mailpit data directory unavailable') }
}

foreach ($service in $config.services) {
    $directory = Get-ResolveDevServicePath -Config $config -Service $service
    $manifestPath = Join-Path $directory 'package.json'
    $envPath = Join-Path $directory '.env'
    if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf)) {
        if ($service.optional) {
            Write-Host "[WARN] Optional $($service.name): package.json missing; service will be skipped." -ForegroundColor Yellow
        } else {
            Write-Host "[ERROR] $($service.name): package.json missing." -ForegroundColor Red
            $errors.Add("$($service.name) package manifest missing")
        }
        continue
    }
    if ($service.id -ne 'frontend') {
        if ($service.optional) {
            Write-Host "[INFO] $($service.name) is optional; missing environment settings will not block startup." -ForegroundColor Yellow
        } elseif (-not (Test-Path -LiteralPath $envPath -PathType Leaf)) {
            Write-Host "[ERROR] $($service.name): .env is missing. Copy its .env.example and configure local values." -ForegroundColor Red
            $errors.Add("$($service.name) .env missing")
        } else {
            $values = Read-ResolveEnvFile -Path $envPath
            $serviceErrorCount = $errors.Count
            foreach ($key in $service.requiredEnv) {
                $value = $values[$key]
                if (-not $value -or $value -match '^(CHANGE_ME|replace_me|your_)') {
                    Write-Host "[ERROR] $($service.name): required variable $key is blank or still a placeholder." -ForegroundColor Red
                    $errors.Add("$($service.name) missing configuration: $key")
                }
            }
            if ($service.id -eq 'organization') {
                $algorithm = $values['JWT_ALGORITHM']
                if ($algorithm -eq 'rs256') { $authKey = 'JWT_JWKS_URL' } else { $authKey = 'JWT_SECRET' }
                if (-not $values[$authKey] -or $values[$authKey] -match '^(CHANGE_ME|replace_me|your_)') {
                    Write-Host "[ERROR] Organization: $authKey is required for the configured JWT_ALGORITHM." -ForegroundColor Red
                    $errors.Add("Organization missing configuration: $authKey")
                }
            }
            if ($service.id -eq 'user-team' -and -not $values['JWT_JWKS_URL'] -and -not $values['JWT_SECRET']) {
                Write-Host '[ERROR] User-Team: configure JWT_JWKS_URL or JWT_SECRET.' -ForegroundColor Red
                $errors.Add('User-Team JWT verification configuration missing')
            }
            if ($errors.Count -eq $serviceErrorCount) { Write-Host "[OK] $($service.name) environment file and required settings" -ForegroundColor Green }
        }
    }
    $package = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
    $scriptName = ($service.script -split '\s+')[0]
    if (-not ($package.scripts.PSObject.Properties.Name -contains $scriptName)) {
        if ($service.optional) {
            Write-Host "[WARN] Optional $($service.name): npm script '$scriptName' is absent; service will be skipped." -ForegroundColor Yellow
        } else {
            Write-Host "[ERROR] $($service.name): npm script '$scriptName' is absent." -ForegroundColor Red
            $errors.Add("$($service.name) npm script missing")
        }
    }
}

foreach ($component in $config.infrastructure) {
    $health = Test-ResolveInfrastructureProbe -Component $component -Config $config
    if (-not $health.Ready) { Start-Sleep -Milliseconds 300; $health = Test-ResolveInfrastructureProbe -Component $component -Config $config }
    if ($health.Ready) { Write-Host ('[READY/REUSE] {0} ({1}) - {2}' -f $component.name, $component.port, $health.Detail) -ForegroundColor Green }
    elseif (Test-ResolveTcpPort '127.0.0.1' $component.port) {
        Write-Host ('[ERROR] {0} port {1} is occupied but its readiness probe failed; no process will be stopped.' -f $component.name, $component.port) -ForegroundColor Red
        $errors.Add("$($component.name) port conflict")
    } else { Write-Host ('[START] {0} ({1})' -f $component.name, $component.port) -ForegroundColor Yellow }
}
foreach ($service in $config.services) {
    $health = Test-ResolveReadyEndpoint -Service $service
    if (-not $health.Ready) { Start-Sleep -Milliseconds 300; $health = Test-ResolveReadyEndpoint -Service $service }
    if ($health.Ready) { Write-Host ('[READY/REUSE] {0} ({1})' -f $service.name, $service.port) -ForegroundColor Green }
    elseif (Test-ResolveTcpPort '127.0.0.1' $service.port) {
        if ($service.optional) {
            Write-Host ('[WARN] Optional {0} port {1} is occupied but readiness failed; the occupant will be left untouched.' -f $service.name, $service.port) -ForegroundColor Yellow
        } else {
            Write-Host ('[ERROR] {0} port {1} is occupied but readiness failed; no process will be stopped.' -f $service.name, $service.port) -ForegroundColor Red
            $errors.Add("$($service.name) port conflict")
        }
    } else { Write-Host ('[START] {0} ({1})' -f $service.name, $service.port) -ForegroundColor Yellow }
}

if ($errors.Count) {
    Write-Host ("`nPreflight failed ({0} issue(s)). Fix the named configuration or port conflict and rerun npm run dev:check." -f $errors.Count) -ForegroundColor Red
    exit 1
}
Write-Host "`nPreflight passed. Healthy running components will be reused; existing database and object-store contents will not be initialized or reset." -ForegroundColor Green
