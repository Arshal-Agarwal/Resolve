# Resolve Case Management Service

The Case Management Service owns tenant-scoped case records, stable references,
case history, and create-request idempotency. PostgreSQL is its system of record.
Workflow definitions and runtime stages/tasks remain owned by Workflow; this
service stores only the workflow reference and case lifecycle state.

## Run locally

From the repository root, copy `.env.example` to `.env`, set the required
credentials, and start the integrated services:

```powershell
docker compose up --build case-management-service
```

The Case API is available at `http://localhost:3003`, with Swagger UI at
`/api-docs`. Root Compose runs its PostgreSQL database on host port `5436`.
Alternatively, run this directory's standalone Compose file when the
Authentication, RBAC, User & Team, and Redis services are already available on
the host:

```powershell
docker compose -f Resolve_Case_Management_Service/docker-compose.yml up --build
```

For native development, copy this directory's `.env.example` to `.env`, make
sure PostgreSQL, Redis, Authentication, RBAC, and User & Team are reachable,
then run:

```powershell
npm ci
npm run migrate
npm test
npm start
```

For the PostgreSQL-backed repository integration test, set
`CASE_TEST_DATABASE_URL` to a disposable PostgreSQL database URL and run
`npm run test:integration`. It creates and removes a uniquely named test schema.

The process also applies pending migrations at startup. The standalone
`case-migrate` service is an explicit Compose prerequisite; startup migration
is idempotent and provides the same behavior for native execution.

## API contract

The machine-readable contract is [`openapi.yaml`](./openapi.yaml).
The service ownership, status mapping, authorization and current scope
limitations are documented in the
[Case Management contract](../Resolve_Documentation/Contracts/Case_Management_Service.md).

- Public paths are under `/api/v1/cases`; they require a verified access token,
  active tenant membership, the matching canonical RBAC permission, and
  record-level authorization where the operation reads an existing case.
- Tenant identity is derived exclusively from the verified token.
- `POST` requires `Idempotency-Key`. Replaying an equivalent request returns
  the original case; using the same key for a different request returns `409`.
- `PATCH` and `DELETE` require the current strong `If-Match` version. A stale
  version returns `409`; edits do not create a new version when no values
  changed.
- `PUT /api/v1/cases/{caseId}/assignments` owns assignment changes. It requires
  `CASE_ASSIGN`, record-level access, and `If-Match`; User & Team and RBAC
  resolve active same-tenant users, teams, and roles before persistence.
- Lifecycle transitions, blocking, and unblocking are explicit commands with
  action-specific permissions and `If-Match`. They atomically append case and
  status history; `OPEN → ASSIGNED` requires an assignment, and lifecycle
  states that require workflow progression require a workflow reference.
- Comments and threaded replies use `/comments`; a reply parent must belong to
  the same tenant and case. Comment creation requires `CASE_UPDATE`; reads
  require `CASE_READ`. Assignment and status histories have separate paginated
  read endpoints.
- `POST /api/v1/cases/{caseId}/workflow-instance/stage-advance` requires a
  non-empty `convictionNote`, `Idempotency-Key`, `If-Match`, and `CASE_UPDATE`.
  The Case service records an operation before calling Workflow. Retries reuse
  the same operation ID; pending operations prevent conflicting case writes.
  Retrying the same request reconciles an uncertain upstream outcome with
  Workflow's durable operation record.
  The service returns `503 WORKFLOW_UNAVAILABLE` instead of simulating success
  when the Workflow service is missing or unavailable.
- `DELETE` archives rather than destroys the case. Case snapshots and history
  remain available in storage; archived cases are omitted from normal lists
  and detail reads.
- Case creation, edits, assignments, lifecycle changes, blocking, resolution,
  and archive write versioned events to `case_event_outbox` in the same
  PostgreSQL transaction as the mutation. The Kafka relay retries and
  dead-letters failed deliveries; a Kafka outage does not roll back a case
  command.
- List authorization is evaluated across tenant-scoped candidates before the
  service returns visible records, totals, or pages.
- Case lifecycle and UI status are distinct. UI status is projected from
  lifecycle/block state; a raw UI status patch is rejected. Lifecycle changes
  use the transition endpoint and its canonical state machine.
- `ownerUserId` is the authoritative owner reference. `owner` is currently a
  compatibility projection of that ID; resolving a display name remains
  dependent on the User & Team profile-projection contract.

Document Service calls
`GET /internal/v1/cases/{caseId}/authorization-context` using both the shared
internal service token and the delegated caller access token. The Case Service
verifies the token and derives tenant scope from its claims; missing and
cross-tenant IDs return `404`. The response contract is also recorded in
[`Document_Service.md`](../Resolve_Documentation/Contracts/Document_Service.md).

## Required configuration

`DATABASE_URL`, `JWT_JWKS_URL`, `JWT_ISSUER`, `REDIS_URL`,
`INTERNAL_SERVICE_TOKEN`, `INTERNAL_JWT_SECRET`, `RBAC_SERVICE_URL`, and
`USER_TEAM_SERVICE_URL` are required. `WORKFLOW_SERVICE_URL` is optional at
startup; stage-advance requests fail closed while it is unset. Dependency URLs
must be reachable from the service container. Shared secrets must be at least
32 characters and match the corresponding internal-service configuration.
`.env.example` contains placeholders only.

`/health` and `/health/live` are liveness probes. `/health/ready` returns
`200` only when PostgreSQL and Redis are available.
