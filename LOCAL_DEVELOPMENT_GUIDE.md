# Resolve — Native Local Development Guide

This guide describes the validated Windows development topology. It uses native processes only; Docker is not required or covered.

## Prerequisites

- Windows PowerShell.
- Node.js 24 and npm 11.
- Java 21 for Kafka.
- Native PostgreSQL 17, MySQL 8, Kafka 4.4.0, a Redis-compatible server, SeaweedFS, ClamAV and Mailpit.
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

### ClamAV and Mailpit

```powershell
& 'C:\Program Files\ClamAV\clamd.exe' `
  --config-file='D:\ResolveNative\clamav\clamd.conf'
```

Refresh ClamAV signature data before a first run and whenever the database is stale. The Mailpit command used by the validated instance was:

```powershell
& '<path-to-mailpit.exe>' --database 'D:\ResolveNative\mailpit\mailpit.db' `
  --listen 127.0.0.1:8025 --smtp 127.0.0.1:1025 --disable-version-check
```

Open Mailpit at `http://127.0.0.1:8025/`. SMTP is at `127.0.0.1:1025`.

### Dependency check

```powershell
3307,5433,6379,9092,9333,8083,8888,8334,3310,8025,1025 |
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
