# Resolve Project Setup and Agent Handoff

This is the consolidated setup guide for a teammate or coding agent checking out
Resolve on a different Windows computer. It describes the repository as it
exists in this checkout, how to reproduce the validated native-development
topology, an optional Docker Compose topology, and a safe automated setup
workflow.

**Recommended for matching the current local setup:** Windows native processes
with the repository-root `npm run dev` supervisor. Docker Compose is a separate
topology with different ports and data stores; it does not start the frontend.

## 1. What is in this repository

Resolve is a multi-service application. It contains a Vite/React/TypeScript
frontend in `resolve-web`, ten Node.js backend services, supporting scripts and
service-owned SQL databases. The root `package.json` provides Windows
development-supervisor commands; each application has its own `package.json`
and committed `package-lock.json`.

| Component | Directory | Local port | Main data / dependencies |
|---|---|---:|---|
| Resolve Web | `resolve-web` | 5173 | Vite frontend; calls the backend APIs |
| Authentication | `resolve-authentication-service` | 4001 | Redis, signing/JWKS configuration, User-Team, Organization, RBAC, SMTP |
| RBAC | `resolve-rbac-service` | 4300 | PostgreSQL, Redis, Authentication, Kafka |
| Organization | `Organization-Service` | 3000 | MySQL, Redis, Authentication, RBAC, User-Team, Kafka |
| User & Team | `Resolve-User_Team_Service` | 8080 | PostgreSQL, Redis, Authentication, Organization, RBAC, Kafka |
| Case Management | `Resolve_Case_Management_Service` | 3003 | PostgreSQL, Redis, RBAC, User-Team, Workflow, Kafka |
| Workflow | `Resolve_Workflow_Service` | 3004 | PostgreSQL, Redis, RBAC, User-Team, Case Management, Kafka |
| Document | `Resolve_Document_Service` | 3001 | PostgreSQL, S3-compatible storage, Redis, ClamAV, service APIs, Kafka |
| Audit | `Audit_Service` | 3002 | PostgreSQL, Redis, Authentication, Kafka |
| Notification | `Notification_Service` | 3007 | PostgreSQL, Redis, Authentication, RBAC, User-Team, Kafka |
| API Composition | `Api_Composition_Service` | 3008 | Redis and all downstream APIs |

Service-owned databases are kept separate: Organization uses MySQL database
`resolve_organization`; RBAC, User-Team, Case, Workflow, Document, Audit and
Notification each use their own PostgreSQL database. Authentication stores
state in Redis and has no service-owned relational database. API Composition
does not own a relational database.

The former [frontend discovery audit](./FRONTEND_DISCOVERY.md) is a historical
document and contains outdated claims that the frontend, Case Management and
Notification are absent. Do not use its inventory or planned-feature claims as
current setup instructions.

## 2. Choose a launch mode

### A. Native Windows setup — use for parity with this machine

The root `npm run dev` command starts dependencies, services and the frontend
in dependency order, waits for health checks, and stays open as their
supervisor. It uses `scripts/dev/service-config.json` and requires
machine-specific executable/data paths in the ignored
`scripts/dev/config.local.json`.

This is the topology documented in `LOCAL_DEVELOPMENT_GUIDE.md` and was
reported working on this workstation on 2026-12-10. That report is not proof
that a clean clone or a cold start on another computer has been tested. The
supervisor does not create database clusters, databases/users, Kafka storage,
Kafka topics, or the S3 bucket, and it does not run every service migration.

### B. Docker Compose — optional containerized backend

The root `docker-compose.yml` provisions the backend services and their
dependencies, including separate database containers, Kafka-compatible
Redpanda, SeaweedFS and ClamAV. Authentication sends mail through configured
Gmail SMTP. Compose requires SMTP credentials in the ignored root `.env`. It
also has one-shot migration/topic/
bucket setup services. It does **not** contain a `resolve-web` container; run
the frontend separately with Vite.

Compose is not the same environment as native mode: PostgreSQL databases use
separate containers and host ports, the broker is Redpanda rather than the
native Kafka distribution, S3 uses host port 8333 rather than 8334, and the
database versions/configuration differ. Do not run both modes simultaneously:
they share some host ports. Compose startup is included as an available path,
not asserted as a clean-machine test in this audit.

## 3. Native setup on a new Windows machine

### 3.1 Install system prerequisites

Use Windows 10/11 with PowerShell and install the following from trusted
official releases/installers:

- Git for Windows.
- Node.js 24 with npm 11 to match the version used for the documented local
  validation. Service manifests and the supervisor require Node.js 20 or
  newer.
- Java 21 or newer for Kafka 4.4.0 in KRaft mode. ZooKeeper is not used.
- MySQL 8, PostgreSQL 17, a Redis-protocol-compatible server, Kafka 4.4.0,
  SeaweedFS and ClamAV.
- Sufficient disk space for separate database, Kafka, Redis and object-store
  data directories. Do not point these at existing valuable databases or
  shared storage.

The Windows supervisor expects the executables and config/data paths named in
`scripts/dev/config.local.example.json`. Exact paths vary by installation.
Node/npm and service packages alone are not enough to start the full stack.
The native Redis-compatible implementation on the validation machine was a
Windows Redis fork; that substitution is local-development-only, not a
production compatibility guarantee.

Ports required by native mode:

| Dependency | Address / port |
|---|---|
| MySQL | `127.0.0.1:3307` |
| PostgreSQL | `127.0.0.1:5433` |
| Redis | `127.0.0.1:6379` |
| Kafka | `127.0.0.1:9092` |
| SeaweedFS master / volume / filer / S3 | `9333 / 8083 / 8888 / 8334` |
| ClamAV | `127.0.0.1:3310` |
| Gmail SMTP | `smtp.gmail.com:587` (outbound TLS) |

Check for port conflicts before setup. Do not stop or kill an unknown process
because it owns a required port.

### 3.2 Clone and configure machine-local executable paths

From PowerShell:

```powershell
git clone <repository-url> Resolve
Set-Location .\Resolve
Copy-Item .\scripts\dev\config.local.example.json .\scripts\dev\config.local.json
```

Edit `scripts/dev/config.local.json` on that machine. Set `nativeRoot` and/or
the specific absolute `executables`, `files` and `directories` paths for the
local installs. The example is a template, not a working config. Do not copy
another developer's `config.local.json`: it contains machine-specific paths.
The `.gitignore` excludes this local file.

The supervisor expects existing MySQL, PostgreSQL, Kafka and Redis data
locations. In particular, Kafka's KRaft directory must already have
`meta.properties`; the startup supervisor will not format it. Create new
disposable local data directories using the database/server vendor's
documented initialization procedures, or use a clean Compose setup instead.
SeaweedFS master/volume/filer directories may be created empty by the
supervisor; existing object data must be preserved.

### 3.3 Create private service environment files

Each backend's `.env.example` is authoritative for that service's variable
names. Create a private `.env` only when it does not already exist. Never
overwrite a teammate's existing file:

```powershell
$services = @(
  'resolve-authentication-service',
  'resolve-rbac-service',
  'Organization-Service',
  'Resolve-User_Team_Service',
  'Resolve_Case_Management_Service',
  'Resolve_Workflow_Service',
  'Resolve_Document_Service',
  'Audit_Service',
  'Notification_Service',
  'Api_Composition_Service'
)
foreach ($service in $services) {
  $example = Join-Path $service '.env.example'
  $local = Join-Path $service '.env'
  if ((Test-Path $example) -and -not (Test-Path $local)) {
    Copy-Item $example $local
    Write-Host "Created $local; fill in its local settings."
  }
}
```

Do not leave `CHANGE_ME` values, blank required secrets or placeholder
credentials in files used to start the services. Configure local connection
values to match the native ports above. In particular, point all seven
PostgreSQL-backed services at `127.0.0.1:5433` and Organization at
`127.0.0.1:3307`; some `.env.example` defaults use port 5432 and are not the
validated native setup. Use database names and credentials for the correct
service owner. Configure Redis, Kafka, service URLs, JWT issuer/JWKS settings,
internal service credentials, S3 credentials/bucket, ClamAV and Gmail SMTP as
required by each example and `scripts/dev/service-config.json`.

For Gmail SMTP, create an App Password after enabling 2-Step Verification.
Set `SMTP_USER`, `SMTP_PASSWORD`, and `EMAIL_FROM` in the ignored root `.env`
for Compose and in `resolve-authentication-service/.env` for native startup.
Port 587 uses mandatory STARTTLS; port 465 uses SSL. Do not commit credentials.

Also:

- Set `WEB_ORIGINS` to permit both `http://127.0.0.1:5173` and
  `http://localhost:5173` where the service uses browser CORS.
- Keep JWT issuer/JWKS values and internal-service credentials consistent
  across services. Generate fresh development credentials for this checkout;
  never reuse or paste private keys/tokens from another machine.
- Create the configured S3 bucket before Document readiness can pass. The
  native supervisor does not create it.
- The native supervisor starts Kafka but does not initialize its event topics.
  Provision topics from `Resolve_Documentation/Contracts/kafka.md` before
  testing event delivery. The Compose `kafka-init` service provisions topics
  only in Compose mode.
- No local `.env`, private signing key, S3 identity config or database
  credential belongs in Git or this document.

### 3.4 Install JavaScript dependencies

Every application directory has its own lockfile. Run `npm ci` in each
application; do not use `npm install` to rewrite lockfiles during setup:

```powershell
$packages = @(
  'resolve-authentication-service',
  'resolve-rbac-service',
  'Organization-Service',
  'Resolve-User_Team_Service',
  'Resolve_Case_Management_Service',
  'Resolve_Workflow_Service',
  'Resolve_Document_Service',
  'Audit_Service',
  'Notification_Service',
  'Api_Composition_Service',
  'resolve-web'
)
foreach ($package in $packages) {
  Push-Location $package
  npm ci
  if ($LASTEXITCODE -ne 0) { throw "npm ci failed in $package" }
  Pop-Location
}
```

### 3.5 Provision databases and apply first-run migrations

The native topology uses one MySQL database and seven PostgreSQL databases.
Create the databases and least-privilege users using local credentials before
starting the services. Do not use the same schema for multiple service owners.
Do not reset or drop an existing database to make setup pass.

Use these service-owned migrations after setting the corresponding `.env`:

| Service | First-run migration / schema setup |
|---|---|
| RBAC | `npm run migrate:up` in `resolve-rbac-service` |
| Organization | `npm run prisma:generate`, then `npm run prisma:deploy` in `Organization-Service` |
| Audit | `npm run prisma:generate`, then `npm run prisma:deploy` in `Audit_Service` |
| Document | `npm run migrate` in `Resolve_Document_Service` |
| User & Team, Case, Workflow, Notification | Their existing numbered SQL migrations run during application startup |
| Authentication, API Composition | No service-owned relational migrations |

These are not interchangeable with Compose migration jobs. Review new
migrations before applying them to any database containing useful data.

### 3.6 Preflight, start, operate and stop

From the repository root:

```powershell
npm run dev:check
npm run dev
```

When startup succeeds, use `http://127.0.0.1:5173/`. The supervisor first
checks readiness and reuses healthy services. A process using a required port
but failing the expected probe is reported as a conflict and left untouched.

Useful operations, also from the root:

```powershell
npm run dev:status
npm run dev:stop
npm run dev:restart
npm run dev:test:process
```

`npm run dev` remains in the current terminal. Stop it with Ctrl+C or
`npm run dev:stop`. The supervisor only stops processes it started; healthy
pre-existing processes are treated as external. Logs and ownership state are
under ignored `logs/dev/`. Inspect component-specific stdout/stderr logs there
if a readiness probe fails. The supervisor does not automatically restart a
failed service.

Expected application readiness endpoints are `GET /health/ready`:

```powershell
$ports = 4001, 4300, 3000, 8080, 3003, 3004, 3001, 3002, 3007, 3008
foreach ($port in $ports) {
  try {
    $result = Invoke-RestMethod "http://127.0.0.1:$port/health/ready" -TimeoutSec 5
    "$port`: $($result.status)"
  } catch {
    "$port`: NOT READY"
  }
}
Invoke-WebRequest 'http://127.0.0.1:5173/' -UseBasicParsing
```

A port listening is not sufficient proof of service readiness. A frontend
HTTP 200 and healthy APIs prove startup only, not a complete user workflow.

## 4. Optional Docker Compose setup

Use Docker Desktop with Compose v2. From the repository root:

```powershell
Copy-Item .\.env.example .\.env
```

Replace all required `CHANGE_ME` values in root `.env` with fresh local
development values. The root `.env.example` is specifically for Compose; it
is not a replacement for the ten service `.env.example` files used by native
mode. For the required User-Team organization service token, first configure
`INTERNAL_JWT_SECRET` and `INTERNAL_JWT_ISSUER` in the root `.env`, then run:

```powershell
Push-Location .\Resolve-User_Team_Service
npm ci
Pop-Location
$token = (& node .\Resolve-User_Team_Service\generate-internal-token.js | Out-String).Trim()
if ($LASTEXITCODE -ne 0 -or -not $token) { throw 'Could not generate the User-Team service token.' }
$envPath = (Resolve-Path .\.env).Path
$lines = Get-Content -LiteralPath $envPath
$matched = $false
for ($i = 0; $i -lt $lines.Count; $i++) {
  if ($lines[$i] -match '^USER_TEAM_ORGANIZATION_SERVICE_TOKEN=') {
    $lines[$i] = "USER_TEAM_ORGANIZATION_SERVICE_TOKEN=$token"
    $matched = $true
  }
}
if (-not $matched) { Remove-Variable token; throw 'The expected token assignment is missing from .env.' }
Set-Content -LiteralPath $envPath -Value $lines -Encoding utf8
Remove-Variable token
```

This captures the token without echoing its value and writes it into the
ignored root `.env` as `USER_TEAM_ORGANIZATION_SERVICE_TOKEN`. The template
must still contain that assignment line. Do not copy the token into chat,
terminal transcripts or documentation. Validate Compose's resolved
configuration and start the backend stack from the repository root:

```powershell
docker compose config --quiet
docker compose up --build
```

Once APIs are healthy, open a second PowerShell window at the repository root,
then install and start the frontend:

```powershell
Set-Location .\resolve-web
npm ci
npm run dev -- --host 127.0.0.1 --port 5173
```

Open `http://127.0.0.1:5173/`. Stop the frontend with Ctrl+C. Stop Compose
services with `docker compose down`; this preserves named volumes. Do not use
`docker compose down -v` as routine cleanup: it deletes the Compose database,
Kafka, Redis and object-store volumes.

Compose binds host ports locally and provisions named data volumes. Confirm
that the requested host ports are free first. Do not point native services at
Compose databases or combine native and Compose configuration values.

## 5. Tests and confidence limits

Run tests from each package directory, using the existing script:

```powershell
Push-Location .\resolve-web
try {
  npm exec -- vitest run
  if ($LASTEXITCODE -ne 0) { throw 'Frontend tests failed.' }
  npx tsc --noEmit
  if ($LASTEXITCODE -ne 0) { throw 'Frontend typecheck failed.' }
  npm run build
  if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed.' }
} finally {
  Pop-Location
}
```

```powershell
$packages = @(
  'resolve-authentication-service',
  'resolve-rbac-service',
  'Organization-Service',
  'Resolve-User_Team_Service',
  'Resolve_Case_Management_Service',
  'Resolve_Workflow_Service',
  'Resolve_Document_Service',
  'Audit_Service',
  'Notification_Service',
  'Api_Composition_Service'
)
$failed = @()
foreach ($package in $packages) {
  Push-Location $package
  npm test
  $testExitCode = $LASTEXITCODE
  Pop-Location
  if ($testExitCode -ne 0) { $failed += $package }
}
if ($failed.Count -gt 0) { throw "Tests failed in: $($failed -join ', ')" }
```

Some package suites require service-specific test databases/credentials; do
not aim them at valuable development databases. The historical
`LOCAL_TEST_EXECUTION_GUIDE.md` records skipped integration tests and a prior
RBAC full-suite failure caused by the local PostgreSQL test user's rejected
password. Treat those as unresolved until rerun on this machine. Unit tests,
builds, health checks and the documented prior startup are not a full
end-to-end acceptance run. The browser case lifecycle, document scanning and
storage, event delivery/recovery and cross-tenant behavior still need explicit
integration validation.

## 6. GitHub and secret-safety checklist

The repository `.gitignore` excludes `.env`, `.env.*` except `.env.example`,
`scripts/dev/config.local.json`, `logs/dev/`, and generated local demo
databases. Ignore rules do not remove a file that has already been committed.
Before pushing, check tracked filenames without printing any secret contents:

```powershell
git status --short
git ls-files | Where-Object {
  (($_ -match '(^|/)\.env($|\.)') -and ($_ -notmatch '(^|/)\.env\.example$')) -or
  ($_ -match '(^|/)config\.local\.json$|(^|/)private\.pem$|(^|/)logs/')
}
```

If a real credential or private key was ever committed, removing the file from
the latest commit is not sufficient: revoke/rotate the credential and follow
the repository's secret-removal procedure. Do not add local database data,
signing keys, S3 credentials, generated service tokens, `node_modules`, or
machine-specific config to GitHub.

## 7. Agent runbook (automate setup without damaging local data)

Give the teammate's coding agent this task:

> Set up this Resolve checkout using `PROJECT_SETUP_AND_AGENT_GUIDE.md` as the
> handoff. First identify Windows/PowerShell, Node/npm, Java and the available
> database/storage executables. Use native mode to match the documented local
> setup unless I explicitly choose Docker Compose. Inspect package scripts,
> `.env.example` files, `scripts/dev/service-config.json` and the machine-local
> path template before running anything. Create only missing ignored local
> `.env` files; never overwrite existing files or print their contents. Set
> up fresh development credentials and local data/config paths. Install npm
> packages with each package's `npm ci`, then run `npm run dev:check` before
> starting services. Apply only the first-run migrations listed here after
> verifying the intended database names and endpoints. Do not format existing
> Kafka/database storage, drop/reset databases, delete Compose volumes, kill
> unknown port owners, or change application code to bypass a missing
> prerequisite. Provision Kafka topics and the Document bucket only for the
> selected mode and only after verifying their configuration. Start with
> `npm run dev`, confirm each `/health/ready` endpoint and the frontend URL,
> run relevant tests/builds, and report exact commands, successes, failures,
> skipped validations and remaining manual inputs. If a credential or
> destructive/data-ownership decision is needed, stop and ask instead of
> guessing.

### Agent completion report should include

1. Selected mode and OS/tool versions.
2. Which prerequisites were present/missing (never credential values).
3. Package installation and migration results.
4. Preflight, service health, frontend reachability, test and build results.
5. Any required manual credential/path/bucket/topic action.
6. Confirmation that no existing process, database, storage volume or
   non-agent-owned local configuration was overwritten or stopped.

## 8. Repository references

- [LOCAL_DEVELOPMENT_GUIDE.md](./LOCAL_DEVELOPMENT_GUIDE.md) — validated native
  startup, dependency order, migrations and troubleshooting.
- [LOCAL_ENVIRONMENT_CONFIGURATION.md](./LOCAL_ENVIRONMENT_CONFIGURATION.md)
  — native port map, environment variable groups and data safety.
- [LOCAL_TEST_EXECUTION_GUIDE.md](./LOCAL_TEST_EXECUTION_GUIDE.md) — historical
  test results and outstanding acceptance checks.
- [scripts/dev/service-config.json](./scripts/dev/service-config.json) — actual
  service commands, required environment-variable names and readiness probes.
- [scripts/dev/config.local.example.json](./scripts/dev/config.local.example.json)
  — machine-local native path template.
- [docker-compose.yml](./docker-compose.yml) and [.env.example](./.env.example)
  — optional containerized backend topology and Compose-only environment.
- [Resolve_Documentation/Contracts/kafka.md](./Resolve_Documentation/Contracts/kafka.md)
  — Kafka event/topic contract.
