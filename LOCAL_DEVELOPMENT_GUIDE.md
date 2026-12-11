# Resolve — Native Local Development Guide

## One-command start

From the repository root, run:

```powershell
npm run dev
```

The first time on another machine, configure native executable/data paths in the ignored `scripts/dev/config.local.json`. Start from `scripts/dev/config.local.example.json`; set `nativeRoot` and any executable paths that are not on `PATH`. The current workstation already has its local file. Keep this file and every service `.env` out of Git.

The orchestrator runs preflight, starts dependencies and APIs in dependency order, waits for readiness, then starts Vite at **http://localhost:5173**. It reuses a service only when its actual readiness probe succeeds. If a port is occupied by a process that does not pass that service's readiness probe, startup stops and leaves that process alone.

Use these commands from the repository root:

```powershell
npm run dev:check    # configuration, tools, ports, and readiness
npm run dev:status   # process ownership and current readiness
npm run dev:stop     # stop only processes started by this supervisor
npm run dev:restart  # request stop, then start again
npm run dev:restart:service -- document # restart one managed app service
npm run dev:test:process # process-tree and log-redaction checks
```

Use the service IDs shown by `/health/services` (for example `document`, `case`, or `workflow`) with `dev:restart:service`. The command safely stops and restarts only a service owned by the active supervisor and waits for its readiness probe. It does not restart infrastructure components or services marked external.

`npm run dev` stays in the current PowerShell window as the supervisor. Press Ctrl+C or run `npm run dev:stop` to stop. Healthy processes that existed before the supervisor started are marked external and are never stopped by it. Logs and the process manifest are under the ignored `logs/dev/` directory, split by component; the supervisor redacts secret values read from service `.env` files and the SeaweedFS S3 config before writing captured output.

The supervisor uses a Windows Job Object for owned child processes. On normal stop it first asks Windows to close each owned tree, waits briefly, and force-stops only remaining owned processes. If the supervisor exits unexpectedly, closing its job handle cleans up descendants. It does not repeatedly restart failed services.

While `npm run dev` is running, the local supervisor exposes a loopback-only JSON health endpoint at **http://127.0.0.1:5174/health/services**. It reports every configured infrastructure component and service with its latest readiness state. A runtime service failure is reported there and in `dev:status`; other services and the supervisor remain running so the failure can be inspected. Startup readiness failures still stop startup.

## Configuration and data safety

- Keep existing service `.env` files. If one is missing, copy that service's `.env.example`, configure it locally, then rerun `npm run dev:check`. Preflight reports variable names only and never displays values.
- The local path file is `scripts/dev/config.local.json` and is ignored by Git. It can also be configured through `RESOLVE_NATIVE_ROOT`, `RESOLVE_MYSQLD_PATH`, `RESOLVE_MYSQLADMIN_PATH`, `RESOLVE_POSTGRES_PATH`, `RESOLVE_PG_ISREADY_PATH`, `RESOLVE_REDIS_SERVER_PATH`, `RESOLVE_REDIS_CLI_PATH`, `RESOLVE_JAVA_PATH`, `RESOLVE_SEAWEEDFS_PATH`, `RESOLVE_CLAMD_PATH`, and `RESOLVE_CLAMDSCAN_PATH`.
- MySQL/PostgreSQL/Kafka data directories and existing Redis storage must already exist. The orchestrator never formats databases or Kafka storage and never resets/deletes data. It may create missing, empty SeaweedFS master/volume/filer directories only.
- Case Management, Workflow, User-Team, and Notification already run their numbered SQL migrations from their existing service startup code. The orchestrator does not run migration commands or reset schemas separately. Review newly added migrations before starting services against any valuable data.
- S3 bucket creation is not automatic. Document readiness checks the configured object store/bucket. If that check fails for a missing bucket, first verify the configured bucket name and that the local S3 account has the intended ownership; then create only that bucket with an S3-compatible admin tool using the credentials from the private local configuration. Do not recreate storage or overwrite an existing bucket.

## Dependency order

1. MySQL, PostgreSQL, Redis, Kafka, SeaweedFS master/volume/filer/S3 and ClamAV.
2. Authentication, RBAC, Organization, User-Team.
3. Case Management, Workflow, Document, Notification, API Composition. Audit starts in the background when available and is optional.
4. Resolve Web.

For Kafka, the broker API is probed. PostgreSQL uses `pg_isready`; Redis uses `PING`; MySQL must return a MySQL protocol handshake, then Organization readiness verifies its configured database access. SeaweedFS HTTP readiness is checked and Document readiness validates its configured S3 connection. Each backend must return `status=ready`; the frontend must return HTTP 200.

## Troubleshooting

- **Missing executable/config:** run `npm run dev:check`; set the named path in the local config. Do not put passwords or tokens in that file.
- **Port conflict:** `dev:status` shows service health. If a port responds but the expected readiness probe fails, inspect the owning process yourself; the orchestrator will not kill it.
- **Runtime service failure:** open `http://127.0.0.1:5174/health/services` or run `npm run dev:status` for each service's status and last probe detail. The supervisor leaves remaining services running and does not automatically restart the failed process.
- **Database connection failure:** check the service `.env` endpoint/credentials and verify the existing native database process. The orchestrator does not initialize a missing database directory.
- **Kafka failure:** inspect `logs/dev/kafka/stderr.log` and `stdout.log`; verify Java 21, the configured broker properties, and existing KRaft `meta.properties`. It will not format Kafka storage.
- **SeaweedFS/S3 failure:** inspect each `logs/dev/seaweed-*` directory. Confirm master/filer addresses, S3 config and the configured bucket. Bucket creation is a deliberate manual step.
- **ClamAV failure:** inspect `logs/dev/clamav`; verify the daemon config and signature database, then check the scanner ping. A memory-allocation error followed by “Malformed database” can indicate load-time memory pressure rather than a corrupt signature file; the orchestrator starts ClamAV before Kafka and SeaweedFS to reduce peak usage.
- **Audit unavailable:** Audit is optional in local development. The application starts without it; audit history and dashboard recent-activity data are unavailable until the service is healthy.
- **Service readiness timeout:** inspect that service's stdout/stderr logs. The startup stops and cleans up only processes it started; it does not restart a failing service indefinitely.

## Run one service independently

Use the service's own command when you are developing just one component. Run its required dependencies first:

| Service | Directory | Command |
|---|---|---|
| Authentication | `resolve-authentication-service` | `npm run dev` |
| RBAC | `resolve-rbac-service` | `npm run dev` |
| Organization | `Organization-Service` | `npm run dev` |
| User-Team | `Resolve-User_Team_Service` | `npm run dev` |
| Case Management | `Resolve_Case_Management_Service` | `npm run dev` |
| Workflow | `Resolve_Workflow_Service` | `npm run dev` |
| Document | `Resolve_Document_Service` | `npm start` |
| Audit | `Audit_Service` | `npm run dev` |
| Notification | `Notification_Service` | `npm start` |
| API Composition | `Api_Composition_Service` | `npm start` |
| Resolve Web | `resolve-web` | `npm run dev -- --host 127.0.0.1 --port 5173` |

This guide describes the validated Windows development topology. It uses native processes only; Docker is not required or covered.

## Prerequisites

- Windows PowerShell.
- Node.js 24 and npm 11.
- Java 21 for Kafka.
- Native PostgreSQL 17, MySQL 8, Kafka 4.4.0, a Redis-compatible server, SeaweedFS and ClamAV.
- Repository at `D:\Frontend\Resolve` for the commands below. Adjust paths if the checkout is elsewhere.
- Each service's local `.env` populated from its `.env.example`; do not commit `.env` files or credentials.
- Service dependencies installed with `npm ci` in each service directory when setting up a clean checkout.

The sample machine used isolated MySQL/PostgreSQL data directories under `D:\ResolveNative`; the existing database listeners on ports 3306/5432 were not modified. The Redis implementation is a Windows Redis-compatible fork because the Memurai MSI installation failed. This substitution is local validation only.

## Start native dependencies

Start each dependency in its own PowerShell window and wait for its listener before starting APIs.

### MySQL

```powershell
& 'C:\Program Files\MySQL\MySQL Server 8.0\bin\mysqld.exe' `
  --defaults-file='D:\ResolveNative\mysql\my.ini' `
  --port=3307 --bind-address=127.0.0.1 --console
```

### PostgreSQL

```powershell
& 'C:\Program Files\PostgreSQL\17\bin\postgres.exe' `
  -D 'D:\ResolveNative\postgres\data' -h 127.0.0.1 -p 5433
```

### Redis-compatible service

Use the native Redis-compatible fork installed for the local machine. The validated instance used:

```powershell
& '<path-to-redis-server.exe>' --bind 127.0.0.1 --port 6379 `
  --dir 'D:\ResolveNative\redis' --appendonly yes `
  --maxmemory 256mb --maxmemory-policy noeviction
```

The `redis-server.exe` path is user-installation-specific; locate it with `Get-Command redis-server.exe` or the package manager used to install the fork.

### Kafka

The validated KRaft configuration is `D:\ResolveNative\kafka\server.properties` (advertised broker `127.0.0.1:9092`, data under `D:\ResolveNative\kafka-data`).

```powershell
Set-Location 'D:\ResolveNative\kafka_2.13-4.4.0'
.\bin\windows\kafka-server-start.bat 'D:\ResolveNative\kafka\server.properties'
```

For a new local data directory, format KRaft storage once using the Kafka 4.4.0 `kafka-storage.bat` utility and the same properties file before starting the broker. Do not format an existing data directory.

### SeaweedFS S3

Run the four native components in separate windows. The master reports its advertised local host address; substitute that address for `<master-ip>` in the volume/filer commands. The validated address on the sample machine was `172.16.0.2`.

```powershell
& 'D:\ResolveNative\seaweedfs\weed.exe' master `
  '-port=9333' '-mdir=D:\ResolveNative\seaweedfs\master'
```

```powershell
& 'D:\ResolveNative\seaweedfs\weed.exe' volume `
  '-port=8083' '-dir=D:\ResolveNative\seaweedfs\volume' `
  '-mserver=<master-ip>:9333'
```

```powershell
Set-Location 'D:\ResolveNative\seaweedfs'
& 'D:\ResolveNative\seaweedfs\weed.exe' filer `
  '-master=<master-ip>:9333' '-port=8888' `
  '-defaultStoreDir=D:\ResolveNative\seaweedfs\filer'
```

```powershell
Set-Location 'D:\ResolveNative\seaweedfs'
& 'D:\ResolveNative\seaweedfs\weed.exe' s3 `
  '-filer=<master-ip>:8888' '-port=8334' `
  '-config=D:\ResolveNative\seaweedfs\s3-config.json'
```

Create the configured S3 bucket once before Document Service readiness can pass. The bucket name and credentials must match `Resolve_Document_Service/.env`; keep the S3 identity configuration outside Git.

### ClamAV and SMTP email

```powershell
& 'C:\Program Files\ClamAV\clamd.exe' `
  --config-file='D:\ResolveNative\clamav\clamd.conf'
```

Refresh ClamAV signature data before a first run and whenever the database is stale.

Authentication sends invitation and password-reset emails using Gmail SMTP.
Configure `SMTP_USER`, `SMTP_PASSWORD`, and `EMAIL_FROM` in the ignored
`resolve-authentication-service/.env` file. Use a Gmail App Password, never
the account password. Port 587 uses mandatory STARTTLS (`SMTP_SECURE=false`);
port 465 uses SSL (`SMTP_SECURE=true`). See the Authentication Service README
for the exact settings.

### Dependency check

```powershell
3307,5433,6379,9092,9333,8083,8888,8334,3310 |
  ForEach-Object {
    $listener = Get-NetTCPConnection -LocalPort $_ -State Listen -ErrorAction SilentlyContinue
    if ($listener) { "$_: listening" } else { "$_: NOT LISTENING" }
  }
```

## Apply database migrations

Set each service's `.env` before running migrations. Do not share or commit those files.

| Service | Command |
|---|---|
| RBAC | `Set-Location .\resolve-rbac-service; npm run migrate:up` |
| Organization | `Set-Location .\Organization-Service; npm run prisma:generate; npm run prisma:deploy` |
| User & Team | `Set-Location .\Resolve-User_Team_Service; npm run migrate` |
| Case Management | `Set-Location .\Resolve_Case_Management_Service; npm run migrate` |
| Workflow | `Set-Location .\Resolve_Workflow_Service; npm run migrate` |
| Document | `Set-Location .\Resolve_Document_Service; npm run migrate` |
| Audit | `Set-Location .\Audit_Service; npm run prisma:generate; npm run prisma:deploy` |
| Notification | Apply `Notification_Service/migrations/001_notification_inbox.sql` to its configured PostgreSQL database using `psql`. |
| Authentication / API Composition | No service-owned relational migrations. Authentication uses Redis; Composition calls owner services. |

The clean database migrations succeeded for the listed services in the preceding Task 25 validation segment. RBAC migration 0009 was applied during this run.

## Start APIs and frontend

Open one PowerShell window per service. Use the existing script in each package:

| Directory | Command |
|---|---|
| `resolve-authentication-service` | `npm run dev` |
| `resolve-rbac-service` | `npm run dev` |
| `Organization-Service` | `npm run dev` |
| `Resolve-User_Team_Service` | `npm run dev` |
| `Resolve_Case_Management_Service` | `npm run dev` |
| `Resolve_Workflow_Service` | `npm run dev` |
| `Resolve_Document_Service` | `npm start` |
| `Audit_Service` | `npm run dev` |
| `Notification_Service` | `npm start` |
| `Api_Composition_Service` | `npm start` |
| `resolve-web` | `npm run dev -- --host 127.0.0.1 --port 5173` |

Start Authentication/RBAC first, then Organization and User-Team, followed by Case and Workflow, then Document, Audit and Notification, then API Composition and the frontend. Kafka consumers may connect after the broker is ready. API health checks should be polled; a process listening on a port is not sufficient proof of readiness.

## Readiness and browser smoke check

```powershell
$ports = 4001,4300,3000,8080,3001,3002,3003,3004,3007,3008
foreach ($port in $ports) {
  try {
    $health = Invoke-RestMethod "http://127.0.0.1:$port/health/ready" -TimeoutSec 5
    "$port`: $($health.status)"
  } catch {
    "$port`: NOT READY"
  }
}
Invoke-WebRequest 'http://127.0.0.1:5173/' -UseBasicParsing
```

Use `http://127.0.0.1:5173/` consistently for browser testing. Set `WEB_ORIGINS` in each browser-facing service to include both `http://127.0.0.1:5173` and `http://localhost:5173`. Browser APIs must send `X-Resolve-Client: web`; the shared frontend API client now does so.

## Current acceptance limitation

This guide documents a working local startup configuration, not a claim that the entire product has passed functional acceptance. See the [Task 25 report](./TASK_25_FINAL_ACCEPTANCE_REPORT.md) for executed tests and unverified lifecycle/reliability criteria.

In the 2026-12-10 implementation session, MySQL, PostgreSQL, Redis, Kafka, SeaweedFS, ClamAV and Mailpit started successfully. That historical run used Mailpit; current email delivery uses Gmail SMTP as configured above. Auth, RBAC, Organization, User-Team, Document, Audit, Case, Workflow, Notification and API Composition returned ready; the frontend returned HTTP 200. Case startup applied migration 005 to the configured isolated `resolve_case` database without resetting it. The full browser lifecycle was not run. Confirm test fixtures and data safety before running mutating acceptance scenarios.

Case Management migration 005_workflow_instance_provisioning.sql stores initial Workflow instance work in the same transaction as case creation. Its worker retries the Workflow request with a stable key after timeouts or restarts; the browser request uses the same key. The authorized Case route /api/v1/cases/{caseId}/workflow-instance/provisioning exposes current state.

Audit case timelines delegate case record authorization to Case Management using the user's access token and the shared internal service credential. Set CASE_SERVICE_URL to the Case Management URL in Audit's local .env. The request is denied if the caller cannot read the case and fails closed when Case/RBAC/User-Team authorization dependencies are unavailable.
