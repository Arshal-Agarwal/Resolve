# Case Management Service

## 1. Ownership

Case Management is the system of record for cases, stable human-readable
references, assignments/relationships, soft archival, optimistic versions,
idempotent creation, threaded case comments, lifecycle/status history, and
immutable case history snapshots. It does not own workflow definitions,
workflow runtime stages/tasks, user/team profiles, or authorization policy.

The service uses a dedicated PostgreSQL database and runs its numbered SQL
migrations at startup. The independent database prevents coupling to another
service's schema. Case references are generated from a PostgreSQL sequence;
case UUIDs and references remain stable after creation.

## 2. Public API

The complete OpenAPI 3 contract is
[`Resolve_Case_Management_Service/openapi.yaml`](../../Resolve_Case_Management_Service/openapi.yaml).
Public routes require a verified RS256 access token. The tenant is always
derived from its verified `tenantId` claim.

| Method and path | Permission | Behavior |
| --- | --- | --- |
| `POST /api/v1/cases` | `CASE_CREATE`; also `CASE_ASSIGN` when assignment fields are present | Creates a case; requires `Idempotency-Key`. |
| `GET /api/v1/cases` | `CASE_READ` | Tenant-scoped filtering/search and record-authorized pagination. |
| `GET /api/v1/cases/{caseId}` | `CASE_READ` | Returns only a visible, non-archived case. |
| `PATCH /api/v1/cases/{caseId}` | `CASE_UPDATE` | Updates title, summary, priority, or workflow reference using required `If-Match`. |
| `DELETE /api/v1/cases/{caseId}` | `CASE_ARCHIVE` | Soft-archives the case using required `If-Match`; never destroys case history. |
| `GET /api/v1/cases/{caseId}/history` | `CASE_READ` | Returns history only after record-level authorization. |
| `PUT /api/v1/cases/{caseId}/assignments` | `CASE_ASSIGN` | Resolves active tenant-local users, teams, and roles; records assignment history; requires `If-Match`. |
| `GET /api/v1/cases/{caseId}/assignment-history` | `CASE_READ` | Returns paginated assignment changes after record-level authorization. |
| `POST /api/v1/cases/{caseId}/transitions` | Action-specific lifecycle permission | Applies the canonical transition graph and records lifecycle/UI-status history; requires `If-Match`. |
| `POST` / `DELETE /api/v1/cases/{caseId}/block` | `CASE_BLOCK` | Blocks or unblocks a case, records status history, and requires `If-Match`. |
| `GET` / `POST /api/v1/cases/{caseId}/comments` | `CASE_READ` / `CASE_UPDATE` | Lists paginated threaded comments or adds a comment/reply. Parent comments must belong to the same case and tenant. |
| `GET /api/v1/cases/{caseId}/status-history` | `CASE_READ` | Returns paginated lifecycle and UI-status transitions. |
| `POST /api/v1/cases/{caseId}/workflow-instance/stage-advance` | `CASE_UPDATE` | Idempotently coordinates a stage advance with Workflow; requires `If-Match`, `Idempotency-Key`, and a conviction note. |

List query parameters are `page` (zero-based), `size` (1–100), `q`, `status`,
`lifecycleState`, `priority`, `workflowId`, `ownerUserId`, `assignedUserId`,
`assignedTeamId`, `createdBy`, `sort`, and `sortDirection`. The response is
`{ content, page, size, totalElements, totalPages }`. Search covers case
reference, title, and summary. Sort columns are selected from a fixed allowlist.

The service applies record-level RBAC decisions before including list records,
page entries, or totals. It obtains current team memberships from User & Team;
membership facts supplied by the browser are never accepted. Invisible and
cross-tenant records are returned as `404`.

## 3. Case representation

Case Management persists:

- Tenant, creator, optional owner, optional workflow reference. Once a workflow
  is assigned, that reference is immutable so existing and future runtime
  instances cannot silently diverge from the case's selected definition.
- Title, summary, canonical priority, lifecycle state, and optional blocking
  facts.
- Assigned user/team/role IDs and explicit related user/role IDs.
- Stable reference, archival timestamp, optimistic version, and timestamps.
- Append-only create/update/archive snapshots with actor and request/trace IDs.

`ownerUserId` is the authoritative owner ID. The current legacy `owner` response
field is a compatibility projection of that ID; a human-readable name requires
a User & Team profile-projection integration and is not yet resolved.
Assignment references are resolved through User & Team and RBAC before they
are persisted. Users and teams must be active in the caller's tenant; roles
must be system roles or roles owned by the caller's tenant. Role names and
IDs are accepted, then persisted as canonical role UUIDs.

Workflow `stageIndex`, completed nodes, and stage conviction are not duplicated
in the Case database. Workflow runtime remains authoritative for those values.

## 4. Lifecycle and UI status

The API returns both canonical `lifecycleState` and a derived UI `status`:

| Lifecycle/block state | UI status |
| --- | --- |
| `OPEN`, `ASSIGNED`, `INVESTIGATION`, `REOPENED` | `open` |
| `REVIEW`, `APPROVED` | `in_review` |
| `REJECTED` or active block | `blocked` |
| `RESOLVED` | `resolved` |

`RESOLVED` takes precedence over block state. CRUD create/update does not accept
the UI status or lifecycle as arbitrary input. Lifecycle changes use the
explicit transition endpoint and its canonical transition graph. `OPEN` cannot
move to `ASSIGNED` without an assignment. The nine canonical states retain
their documented edges; approval/rejection/reopening use `APPROVAL_APPROVE`,
`APPROVAL_REJECT`, and `CASE_REOPEN`. Blocking uses `CASE_BLOCK`.

The stage-advance endpoint requires a non-empty conviction note and delegates
runtime progression to Workflow. It persists an operation ID and idempotency
record before calling the Workflow internal contract. Retried requests reuse
the operation ID; conflicting Case writes are rejected while a command is
pending. Retrying the same request reconciles an uncertain upstream outcome
against Workflow's durable operation record. Workflow definitions and runtime
stages are not copied into Case columns. Workflow checks required task and
approval gates and commits its stage mutation atomically; Case increments its
version and records success only after Workflow confirms the operation.

## 5. Concurrency and request safety

- Create requests require `Idempotency-Key`, scoped by tenant. A matching
  fingerprint returns the original status and case response; reusing the key
  with a different body returns `409 IDEMPOTENCY_KEY_REUSED`.
- The request fingerprint uses canonical JSON object-key ordering.
- Every case has a monotonically increasing integer `version`, returned as a
  strong ETag. Update, assignment, lifecycle, block/unblock, and archive
  requests require `If-Match`; stale versions
  return `409 CASE_VERSION_CONFLICT` with the current version.
- Archive sets `archivedAt`, increments the version, and appends a history
  snapshot. Normal reads and lists exclude archived cases.

## 6. Record authorization and internal Document contract

For existing public case records, the service passes trusted Case relationship
facts and the caller's current team IDs to RBAC's record-check API. List bulk
checks are completed before totals or page results are returned.

Document Service uses:

`GET /internal/v1/cases/{caseId}/authorization-context`

It must send `X-Internal-Service-Token` and the delegated caller's access
`Authorization: Bearer ...` token. Case Management validates both credentials,
derives the tenant from the delegated token, and returns `404` for missing or
cross-tenant cases. The response includes `resourceType`, `resourceId`,
`organizationId`, nullable `workflowId`, `creatorUserId`, nullable
`ownerUserId`, and all assigned and related identity arrays. Workflow uses
`workflowId` to verify that an instance starts from the case's assigned
workflow; it is excluded from the relationship snapshot sent to RBAC.
Document Service remains responsible for applying the appropriate RBAC
permission and parent-case access decision.

## 7. Internal User & Team, RBAC, and Workflow contracts

Before creating or changing assignments, Case Management calls:

- `POST /internal/v1/assignment-targets/resolve` on User & Team with
  `{ organizationId, userIds, teamIds }`. The service JWT must identify
  `case-management-service`; returned users/teams are restricted to that
  organization. Case Management rejects missing, cross-tenant, or inactive
  users/teams.
- `POST /internal/v1/assignment-targets/roles/resolve` on RBAC with
  `{ organizationId, roleReferences }`. The service JWT must identify
  `case-management-service`; RBAC returns only system and current-tenant roles.
  Case Management rejects unresolved/ambiguous references and stores UUIDs.

The public stage-advance command delegates to this Workflow internal contract:

`POST /internal/v1/cases/{caseId}/stage-advance`

with a short-lived HS256 service JWT (`service=case-management-service`,
`type=service`, configured internal issuer), an `Idempotency-Key`, and JSON
`{ operationId, workflowId, caseId, organizationId, requestedBy,
expectedCaseVersion, convictionNote }`. The Workflow response must be
`{ workflowInstanceId, stageId, stageName, advancedAt }`. Workflow owns stage
eligibility and runtime state; it must process an operation ID idempotently and
reject unmet task/approval gates. Case Management records the response and
increments its case version only after Workflow succeeds. A retry with the
same key resumes the recorded operation rather than advancing twice. The
Workflow endpoint accepts only a signed `case-management-service` JWT.

## 8. Errors and operational endpoints

Errors use the standard Resolve shape: `timestamp`, `status`, `code`,
`message`, `path`, `requestId`, and `traceId`, with optional `errors` and
`currentVersion`. Liveness is available at `/health` and `/health/live`;
`/health/ready` returns ready only when PostgreSQL and Redis are available.

The service runs on port `3002` inside Compose and is published as host port
`3003` to avoid conflict with Audit Service. Root Compose publishes its own
PostgreSQL database on host port `5436` to avoid the Audit database's port.
Root Compose provisions the database, runs migrations before startup, and
connects to Authentication, RBAC, User & Team, and Redis services by Compose
DNS.
