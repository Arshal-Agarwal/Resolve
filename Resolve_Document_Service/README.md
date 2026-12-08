# Resolve Document Service

Document Service owns document metadata, versions, scan state and private
object-storage keys. It publishes upload events through a transactional
outbox. Every public operation verifies the caller, checks the canonical
permission and authorizes the parent case before reading documents or
generating signed download URLs.

## API

The current public compatibility routes are case-nested and remain owned by
Document Service:

| Method | Path | Permission |
|---|---|---|
| `POST` | `/api/v1/cases/{caseId}/documents` | `DOCUMENT_UPLOAD` |
| `GET` | `/api/v1/cases/{caseId}/documents` | `DOCUMENT_READ` |
| `GET` | `/api/v1/cases/{caseId}/documents/{documentId}` | `DOCUMENT_READ` |
| `GET` | `/api/v1/cases/{caseId}/documents/{documentId}/download` | `DOCUMENT_DOWNLOAD` |
| `POST` | `/api/v1/cases/{caseId}/documents/{documentId}/versions` | `DOCUMENT_UPLOAD` |
| `GET` | `/api/v1/cases/{caseId}/documents/{documentId}/versions` | `DOCUMENT_READ` |
| `GET` | `/api/v1/cases/{caseId}/documents/{documentId}/versions/{versionNumber}/download` | `DOCUMENT_DOWNLOAD` |

`DOCUMENT_MANAGE` is not a canonical permission. No delete route is currently
implemented. Download responses redirect to a 60-second signed URL only
after authorization, tenant-scoped lookup and any enabled clean-scan gate.

See [`openapi.yaml`](./openapi.yaml) for wire schemas and
[`../Resolve_Documentation/Contracts/Document_Service.md`](../Resolve_Documentation/Contracts/Document_Service.md)
for the cross-service authorization contract.

## Authorization

- Authentication: RS256 access-token verification against `JWT_JWKS_URL`,
  issuer/type/expiry/claim validation, and Redis checks for token revocation,
  tenant suspension and membership revocation.
- RBAC: general permission checks plus a record-level check against trusted
  Case relationship facts.
- User & Team: current team membership is read from the caller's own profile
  using the same bearer token.
- Case Management: supplies the parent Case authorization context. The
  endpoint contract is defined, but Case Management must implement it; until
  then, dependent document requests fail closed.
- Any required authorization dependency outage or invalid response denies
  the operation. Missing/inaccessible case IDs return `404`; missing
  operation permission returns `403`.

The exact internal call shapes and required Case response fields are in the
Document Service contract above.

## Configuration

Copy `.env.example` to `.env` and replace placeholders with locally generated
secrets. Do not commit `.env` or expose these values to the browser. The
service requires:

| Variables | Purpose |
|---|---|
| `DATABASE_URL` | Document metadata PostgreSQL |
| `S3_ENDPOINT`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_BUCKET`, `S3_REGION` | Private S3-compatible file storage |
| `JWT_JWKS_URL`, `JWT_ISSUER`, `REDIS_URL` | Access-token verification, revocation and tenant lifecycle checks |
| `INTERNAL_SERVICE_TOKEN` | Service authentication to RBAC and Case Management |
| `RBAC_SERVICE_URL`, `USER_TEAM_SERVICE_URL`, `CASE_MANAGEMENT_SERVICE_URL` | Authorization and relationship dependencies |
| `KAFKA_BOOTSTRAP_SERVERS`, `KAFKA_TOPIC` | Transactional outbox event delivery |
| `MAX_UPLOAD_BYTES`, `BLOCKED_MIME_TYPES`, `ENFORCE_SCAN_GATE` | Upload and download policy |

Timeouts are configurable using `AUTH_SERVICE_TIMEOUT_MS`,
`RBAC_SERVICE_TIMEOUT_MS`, `USER_TEAM_SERVICE_TIMEOUT_MS` and
`CASE_SERVICE_TIMEOUT_MS`.

## Run and validate

```powershell
npm install
npm run migrate
npm start
npm test
```

Node.js 20 or later is required. `/health/live` reports process liveness.
`/health/ready` requires PostgreSQL, object storage and Redis to be available.

The standalone Compose file starts Document Service's local database,
SeaweedFS, Redpanda and scanner. Authentication, RBAC, User & Team and Redis
must also be reachable from the container; its defaults use
`host.docker.internal`. The integrated root Compose file uses internal
service DNS. Case Management is not yet a running Compose service, so uploads,
reads and downloads that require a Case return a dependency-unavailable error
until that service implements the agreed internal endpoint.

## Upload and events

Uploads require `Idempotency-Key`. Replay is checked only after fresh
authorization, and its fingerprint includes tenant, caller, case and file
checksum. File bytes are uploaded to S3; document metadata, the first version
and the outbox event are committed together in PostgreSQL. Kafka unavailability
delays event delivery without undoing a committed upload.

The outbox publishes `DocumentUploaded` to `resolve.document.uploaded`. Event
delivery is at-least-once; consumers must deduplicate by `eventId`.
