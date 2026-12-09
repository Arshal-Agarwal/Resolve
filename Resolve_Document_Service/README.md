# Resolve Document Service

Document Service owns document metadata, immutable versions, scan state,
private object-storage keys and normalized typed associations. Every public
operation verifies the caller, checks the canonical permission and authorizes
an associated resource before returning metadata or generating signed URLs.

## API

The canonical library API is:

| Method | Path | Permission |
|---|---|---|
| `POST` | `/api/v1/documents` | `DOCUMENT_UPLOAD` |
| `GET` | `/api/v1/documents` | `DOCUMENT_READ` |
| `GET` | `/api/v1/documents/{documentId}` | `DOCUMENT_READ` |
| `POST` | `/api/v1/documents/{documentId}/associations` | `DOCUMENT_UPLOAD` |
| `DELETE` | `/api/v1/documents/{documentId}/associations/{associationId}` | `DOCUMENT_DELETE` |
| `GET` | `/api/v1/documents/{documentId}/preview` or `/download` | `DOCUMENT_DOWNLOAD` |
| `POST` | `/api/v1/documents/{documentId}/versions` | `DOCUMENT_UPLOAD` |
| `GET` | `/api/v1/documents/{documentId}/versions` | `DOCUMENT_READ` |
| `DELETE` | `/api/v1/documents/{documentId}` | `DOCUMENT_DELETE` (soft archive) |

`GET /api/v1/documents` supports filename search, pagination, archive listing,
and an optional `resourceType` + `resourceId` association filter. A document
appears only when at least one associated resource is visible to the caller.
Supported association types are `document`, `case`, `case_task`,
`workflow_task`, `workflow` and `approval`. Uploads and association changes
verify that target exists in the authenticated tenant; task and approval
visibility is additionally checked through its parent case.

The existing `/api/v1/cases/{caseId}/documents/**` endpoints remain
case-scoped compatibility aliases. `DOCUMENT_MANAGE` is not a canonical
permission. Preview and download redirect to a 60-second signed URL only
after authorization, tenant-scoped lookup, archive checks and a mandatory
clean scan of the requested version. Pending, scanning, infected and failed
versions are never downloadable.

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
- Case Management: supplies the parent Case authorization context. Requests
  fail closed if this dependency or its context endpoint is unavailable.
- Workflow & Work Execution: resolves tenant-bound task, workflow and
  approval targets. Task and approval records return their parent case so
  Document Service can apply the case record-access policy.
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
| `INTERNAL_SERVICE_TOKEN` | Service authentication to RBAC, Case Management and Workflow |
| `RBAC_SERVICE_URL`, `USER_TEAM_SERVICE_URL`, `CASE_MANAGEMENT_SERVICE_URL`, `WORKFLOW_SERVICE_URL` | Authorization and association-owner dependencies |
| `KAFKA_BOOTSTRAP_SERVERS`, `KAFKA_TOPIC`, `KAFKA_SCANNED_TOPIC` | Transactional outbox event delivery |
| `MAX_UPLOAD_BYTES`, `BLOCKED_MIME_TYPES` | Upload policy |
| `CLAMAV_HOST`, `CLAMAV_PORT` | ClamAV daemon endpoint |
| `SCAN_TIMEOUT_MS`, `SCAN_POLL_INTERVAL_MS`, `SCAN_MAX_ATTEMPTS`, `SCAN_RETRY_BASE_MS`, `SCAN_STALE_AFTER_MS` | Scanner timeout, worker polling, retries and abandoned-claim recovery |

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
authorization; keys are tenant-, user- and operation-scoped, and concurrent retries are serialized
transactionally. File bytes are stored in S3; a new document's metadata,
normalized association, first immutable version, idempotency response and
upload outbox event commit together in PostgreSQL. New versions update the
document and version history transactionally. Unlinking or archiving never
deletes S3 objects or versions. Kafka unavailability delays event delivery
without undoing a committed upload.

The scan relay claims immutable versions with `FOR UPDATE SKIP LOCKED`,
downloads each version from private storage and streams its bytes to ClamAV.
Scan status and signatures persist per version; retryable scanner failures
persist their error and next-attempt time. Terminal results and the
`DocumentScanned` outbox event commit together. Scanner outages retry with
bounded exponential backoff; after `SCAN_MAX_ATTEMPTS`, the version becomes
`FAILED` and remains blocked from download. Abandoned claims are recovered after
`SCAN_STALE_AFTER_MS`. New versions are scanned independently, and historical
version downloads use that version's own result.

The outbox publishes `DocumentUploaded` to `resolve.document.uploaded` and
`DocumentScanned` to `resolve.document.scanned`. Event delivery is
at-least-once; consumers must deduplicate by `eventId`.
