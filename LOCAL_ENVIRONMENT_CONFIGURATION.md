# Resolve — Local Environment Configuration

This is the validated native Windows configuration. It intentionally contains no credential values. Keep local `.env` files, S3 identity files, bootstrap credentials and test-user credentials outside source control.

## Port map

| Component | Local URL / port | Notes |
|---|---|---|
| Frontend | `http://127.0.0.1:5173` | Vite development server. |
| Authentication | `http://127.0.0.1:4001` | Redis-backed session/token service. |
| RBAC | `http://127.0.0.1:4300` | PostgreSQL-owned roles and permissions. |
| Organization | `http://127.0.0.1:3000` | MySQL. |
| User & Team | `http://127.0.0.1:8080` | PostgreSQL. |
| Document | `http://127.0.0.1:3001` | PostgreSQL, S3-compatible object store and ClamAV. |
| Audit | `http://127.0.0.1:3002` | PostgreSQL and Kafka consumer. |
| Case Management | `http://127.0.0.1:3003` | PostgreSQL and Workflow integration. |
| Workflow | `http://127.0.0.1:3004` | PostgreSQL. |
| Notification | `http://127.0.0.1:3007` | PostgreSQL and Kafka consumer. |
| API Composition | `http://127.0.0.1:3008` | Downstream service URLs and Redis. |
| MySQL | `127.0.0.1:3307` | Isolated local database; do not replace existing 3306. |
| PostgreSQL | `127.0.0.1:5433` | Isolated local cluster; do not replace existing 5432. |
| Redis-compatible server | `127.0.0.1:6379` | Local Redis protocol implementation. |
| Kafka broker | `127.0.0.1:9092` | Kafka 4.4.0 KRaft. |
| SeaweedFS master / volume / filer / S3 | `9333 / 8083 / 8888 / 8334` | Local S3 endpoint is `http://127.0.0.1:8334`. |
| ClamAV daemon | `127.0.0.1:3310` | Document scanning dependency. |
| Gmail SMTP | `smtp.gmail.com:587` | Authenticated Gmail delivery using TLS; credentials belong in the ignored Authentication `.env`. |

All service readiness probes use `GET /health/ready`. The frontend API service defaults are defined in `resolve-web/src/services/backendApi.ts`; set explicit `VITE_*_API_URL` values to the `127.0.0.1` URLs above if the local `.env` overrides defaults.

## Service-owned databases and required dependencies

| Owner | Database / store | Required dependencies |
|---|---|---|
| Authentication | Redis keyspace | Redis, Authentication signing/JWKS configuration, User-Team and Organization URLs, authenticated Gmail SMTP for invitations and password resets. |
| Organization | MySQL database `resolve_organization` | Redis, Kafka, User-Team, Authentication, RBAC. |
| RBAC | PostgreSQL database `resolve_rbac` | Redis, Authentication JWKS, Kafka configuration. |
| User & Team | PostgreSQL database `resolve_user_team` | Redis, RBAC, Authentication, Organization, Kafka. |
| Case Management | PostgreSQL database `resolve_case` | Redis, RBAC, User-Team, Workflow, Kafka. |
| Workflow | PostgreSQL database `resolve_workflow` | Redis, RBAC, User-Team, Case Management, Kafka. |
| Document | PostgreSQL database `resolve_document` | S3-compatible storage, Redis, RBAC, User-Team, Case Management, Workflow, Kafka and ClamAV. |
| Audit | PostgreSQL database `resolve_audit` | Redis, Authentication JWKS, Kafka; readiness also checks its authentication dependency. |
| Notification | PostgreSQL database `resolve_notifications` | Redis, Authentication JWKS, RBAC, User-Team and Kafka. |
| API Composition | Redis | Authentication, Organization, RBAC, User-Team, Case, Workflow, Document, Audit and Notification URLs. |

Database users, passwords, JWT secrets, internal-service tokens and S3 credentials are private machine configuration. They must be provided through service-local `.env` files or an approved secret store and must not be copied into this document.

## Environment variable groups

Use each service's `.env.example` as the authoritative list of required variables; names have service-specific differences.

| Group | Common variables | Configuration requirement |
|---|---|---|
| Listener | `PORT` | Match the port map above. |
| PostgreSQL | `DATABASE_URL` | Use `127.0.0.1:5433` and the owning database name. |
| MySQL | `DATABASE_URL`, `MYSQL_DATABASE` | Use `127.0.0.1:3307` for Organization Service. |
| Redis | `REDIS_URL`, optional `REDIS_KEY_PREFIX` | Use `redis://127.0.0.1:6379`. |
| Kafka | `KAFKA_BOOTSTRAP_SERVERS`, `KAFKA_CLIENT_ID`, consumer group/topic settings | Use `127.0.0.1:9092`; create topics expected by consumers before readiness checks. |
| JWT | `JWT_JWKS_URL`, issuer/audience fields | Use `http://127.0.0.1:4001/.well-known/jwks.json`; match issuer configuration across services. |
| Service calls | `*_SERVICE_URL`, `AUTH_SERVICE_URL` | Use the port map and avoid mixing `localhost` and `127.0.0.1` in browser origins. |
| Browser CORS | `WEB_ORIGINS` | Allow `http://127.0.0.1:5173` and `http://localhost:5173`; never use wildcard origin with credentials. |
| Document storage | `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` | Endpoint `http://127.0.0.1:8334`; bucket must exist before `/health/ready` succeeds. |
| Document scanning | `CLAMAV_HOST`, `CLAMAV_PORT`, scan timeout/retry settings | Host `127.0.0.1`, port `3310`; retain `SCAN_STALE_AFTER_MS > SCAN_TIMEOUT_MS`. |
| Email | `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `EMAIL_FROM` | Gmail `smtp.gmail.com:587`, mandatory STARTTLS. Use port 465 with `SMTP_SECURE=true` for implicit SSL. Store a Gmail App Password only in an ignored `.env`; never commit it. |
| Browser API URLs | `VITE_AUTH_API_URL`, `VITE_ORGANIZATION_API_URL`, `VITE_RBAC_API_URL`, `VITE_USER_TEAM_API_URL`, `VITE_CASE_API_URL`, `VITE_WORKFLOW_API_URL`, `VITE_DOCUMENT_API_URL`, `VITE_AUDIT_API_URL`, `VITE_NOTIFICATION_API_URL`, `VITE_API_COMPOSITION_URL` | Point each at its local service URL; keep the frontend origin consistent with CORS configuration. |

The browser API client sends `X-Resolve-Client: web`; all configured service CORS allowlists must include this header together with `Authorization` and `Content-Type`.

## Native implementation notes

- Existing databases on default ports 3306 and 5432 were deliberately left untouched; the validation cluster uses 3307 and 5433.
- The Redis-compatible Windows fork is not a production equivalence guarantee. Memurai installation failed with MSI error 1603 on the validation machine.
- SeaweedFS S3 credentials are held in a native config file outside Git. Bucket creation is a separate first-run step; the Document Service does not turn a missing bucket into a ready state.
- Kafka 4.4.0 ran in KRaft mode; no ZooKeeper dependency was used.
- Docker, container builds and Compose are out of scope.

## One-command orchestrator

`package.json` at the repository root provides `npm run dev`, `dev:check`, `dev:status`, `dev:stop`, `dev:restart`, and `dev:test:process`. Machine-specific executable/data locations belong in ignored `scripts/dev/config.local.json`; see `scripts/dev/config.local.example.json`. The orchestrator reads service `.env` files without printing secret values, and redacts recognized secrets from captured process logs. It stores logs and the ownership manifest in ignored `logs/dev/`.

The process manifest records whether each ready dependency/service is managed by this supervisor or reused from the environment. The stop command only stops manifest entries it owns. A listener on a documented port that fails that component's readiness probe is reported as a conflict and is left running. Case Management, Workflow, User-Team and Notification retain their existing versioned migration-on-start behavior; the orchestrator does not invoke a separate migration/reset command. Database/Kafka data directories must already exist; missing data is never initialized by the orchestrator.

Historical startup check (2026-12-10): MySQL 8, PostgreSQL 17, Redis, Kafka, SeaweedFS, ClamAV, Mailpit, all application APIs and the frontend started on the documented ports. Email delivery has since been switched to Gmail SMTP. All application readiness endpoints returned ready. Case migration 005 applied to the configured `resolve_case` database; no database reset was performed. See `RESOLVE_FINAL_ACCEPTANCE_REPORT.md` for the remaining functional acceptance work.

Audit case timeline access also requires CASE_SERVICE_URL=http://127.0.0.1:3003 and the same private INTERNAL_SERVICE_TOKEN used by Case Management and Workflow. Audit forwards the user's verified access token to Case Management for record-level CASE_READ authorization; missing dependencies fail closed.

## Safe configuration checks

Check presence and shape without printing values:

```powershell
Get-ChildItem 'D:\Frontend\Resolve' -Directory |
  ForEach-Object {
    $envFile = Join-Path $_.FullName '.env'
    if (Test-Path $envFile) { "$($_.Name): .env present" }
  }
```

Never paste complete `.env` output, S3 configuration, invitation/reset URLs, bearer tokens or local test passwords into tickets, reports or chat.
