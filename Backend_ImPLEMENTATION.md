# Resolve Backend Implementation Plan

**Purpose:** exhaustive backend work required to make the current `resolve-web` prototype operate on persistent, shared, server-authoritative data without changing its UI or replacing Resolve's microservice architecture.

**Evidence reviewed:** current frontend routes, state and authorization code; the backend service source/documentation; root service inventory; SRS, contracts, Kafka/event documentation and prototype progress notes. This is a living contract and implementation roadmap; completed backend work is recorded in its service contract and OpenAPI specification.

## 1. Executive decision

**Keep and complete the existing services; do not rewrite the platform.** Authentication, Organization, RBAC, User & Team, Document, Audit, and Case Management establish the intended stack and service boundaries. They should be hardened and contract-aligned, not replaced. The Case Management service now owns persistent case CRUD, assignment, comments, and lifecycle/status history. Workflow/Work Execution and Notification remain missing runnable services; implement those planned services, then connect Document and Audit to them.

This is the smallest architecture-preserving route to the prototype:

1. Keep the existing service-owned databases and REST APIs. Do not combine their databases or put service credentials in the browser.
2. Complete existing service integrations and close their explicitly documented stubs/gaps.
3. Complete the planned **Workflow & Work Execution** and **Notification** domains, and incrementally extend the implemented Case Management domain using the repository's existing Node/Express, PostgreSQL, Redis, Kafka/outbox conventions and OpenAPI contracts.
4. Make all services enforce tenant, permission and record access at the server/data-access layer. Browser-side checks remain useful for UI visibility but are not security controls.
5. Keep UI-facing field names and enum values compatible with `resolve-web`; map them at the API/service boundary rather than changing the prototype.

The root `docker-compose.yml` provisions shared Kafka only. `demo_api/server.py` and its [test_server.py](./demo_api/test_server.py) implement a separate SQLite demo-records CRUD API; it has no Resolve domain model, tenant isolation, auth or RBAC and is **not** a substitute for these services. `data/resolve_demo.db` should likewise not become the product database.

## 2. What the current prototype actually expects

The authoritative behavior is in `resolve-web/src/routes`, `src/lib/resolve-store.tsx`, `src/auth` and `src/services/fileStorageService.ts`. The prototype currently performs localStorage/IndexedDB mutations rather than calling a Resolve service.

| Route / surface | Behavior that must remain available | Backend owner / current gap |
|---|---|---|
| `/login`, protected shell, user switcher | Email/password gate, session identity, role-aware navigation and record filtering | Auth exists, but this login and identity switcher are demo-only; no real session integration |
| `/app` dashboard | Tenant context; case status/priority counts; active workflows, users, approvals and documents; recent cases/activity; health cards | Case, Workflow, Notification and aggregate read APIs missing; current service-status values are seeded |
| `/cases`, `/cases/$id` | Search/filter cases; create/edit/archive; owner/assignment; status and priority; workflow/stage progress; required checklist/gates; stage conviction; comments; case audit timeline; approvals; direct, task and workflow-related files | No Case Management service; no comment API; workflow runtime/approval APIs missing |
| `/workflows`, `/workflows/$id` | Draft/active/archived definitions; stages, order, descriptions, nested task/approval nodes; rename/edit/delete; workflow and node attachments; case counts | Definition API implemented in Workflow Service; runtime instances, attachments and case counts remain outstanding |
| `/tasks` | Cross-case task create/edit/delete/complete; status, priority, assignee/team, due date, dependencies, required-for-stage; task files | Workflow Service runtime tasks and case-linked instances implemented; global task collection currently requires a case filter for visibility |
| `/approvals` and case Approvals tab | Pending/history filters, requester/approver/reason/expiry, decision notes, approve/reject, supporting files | No approval lifecycle API |
| `/organization` | Create organization, select tenant, suspend/reactivate; tenant users, role counts and teams | Organization API exists; UI also expects assembled User/Team/RBAC data |
| `/users`, `/teams`, `/rbac/roles` | User create/status/role/team; team CRUD and membership; custom role permission sets and user role assignment/revocation | Partial services exist; user invitation/status/description/role setup and permission vocabularies need alignment |
| `/documents` and case/workflow/approval file panels | Search and filter documents by case/scan state; upload, preview/download, remove attachment/document; show cross-entity relationships and scan status | Document Service has case-only endpoints, and currently documents fake auth, permission and case-existence adapters |
| `/audit` and case Audit tab | Search actor/action/details/resource type; newest-first global list; chronological per-case human timeline | Audit ingestion/query exists but reads fail closed; query filters do not cover the prototype's free-text search |
| Header notifications and global search | Unread inbox, mark one/all read; search top results across cases, workflows, users, teams, roles and tasks | No Notification service; no cross-domain global search implementation |

### UI-facing data compatibility

The backend response contract must not force UI rewrites. Preserve/map these shapes in public responses:

- Case status: `open`, `in_review`, `blocked`, `resolved`; priority: `low`, `medium`, `high`.
- Workflow status: `draft`, `active`, `archived`; ordered `stages[]` with `id`, `name`, `description`, and ordered/nested `nodes[]` with `id`, `kind` (`task`/`approval`), `title`, `parentId`.
- Case runtime fields: `workflowId`, `stageIndex`, completed workflow-node IDs, optional `stageConviction`.
- Task status: `pending`, `in_progress`, `completed`, `cancelled`; fields include `requiredForStage`, `dependsOnTaskId`, `dueDate`, `completedAt`, user/team assignment.
- Approval status: `pending`, `approved`, `rejected`, `expired`; include requester, approver user/role, reason, decision notes and created/decided/expiry timestamps.
- User UI status `active`/`disabled` must map explicitly to backend `ACTIVE`/`INACTIVE` or `SUSPENDED`; never treat a disabled UI account as active.
- Existing UI roles/permissions are richer and use different identifiers from backend seed roles/codes. Resolve this with a documented mapping, not role-name comparisons or implicit string conversion.
- Continue exposing tenant, creator, assignee, team, role and relationship IDs as stable IDs. Display names may be joined in API responses for existing labels, but must not be stored as authorization facts.
- The UI's `owner`/assignee display strings are not sufficient for authorization. Persist and authorize using user/team/role IDs.

The case lifecycle requires an explicit contract decision before implementation. The SRS specifies `OPEN → ASSIGNED → INVESTIGATION → REVIEW → APPROVED/REJECTED → RESOLVED/REOPENED`, while the current UI displays the four statuses above and separately tracks a workflow `stageIndex`. Since the UI must not change, expose its four status values in the public case DTO, preserve workflow-stage progress separately, and document the allowed transitions/translation. Do not silently substitute the SRS enum or conflate a workflow stage with a case status.

## 3. Existing backend: changes required

| Service | Existing capability | Required work before prototype integration |
|---|---|---|
| Authentication | Login, refresh rotation, logout/revocation, password reset and JWT/JWKS; MFA/TOTP code exists in the service | Connect login to tenant context and real UI user/session; ensure MFA challenge is on the login path for enrolled users; decide safe session/token delivery for TanStack Start; resolve password-reset delivery/invitation channel; validate the real dependency URLs and claims used by every service |
| Organization | Tenant CRUD/status, internal lookup, idempotency and tenant-aware reads | Provision the first tenant administrator/role as an onboarding flow; ensure suspension blocks sign-in and tenant writes across all services; define platform-admin organization-list/switch semantics; audit create/update/suspend/reactivate |
| User & Team | Tenant-scoped user/team CRUD, memberships and internal credential lookups | Align user create/status fields with the UI; implement an invitation/credential-setup path because the UI creates a user without a password; add team `description` (or an API-compatible read/write field); ensure team membership behavior is consistent with the prototype's single `teamId` display and backend membership join table; coordinate create-user + role assignment + team membership; audit changes |
| RBAC | Permission catalog, custom-role CRUD, user-role assignments, internal check/bulk-check, Redis cache invalidation | Add/migrate the full prototype permission/role catalogue and stable mappings; support role/user scoping and role grants for tenant onboarding; enforce role-management permissions consistently; prevent accidental last-tenant-admin self-lockout or define recovery; return effective permissions in a usable session/bootstrap response |
| Document | PostgreSQL/S3 metadata, versions, signed downloads, idempotency, outbox; case-scoped routes | Replace fake JWT identity, always-allow permission check and always-existing case stub; implement real JWKS/revocation, RBAC, tenant and Case-service checks; add generic entity associations and safe remove/archive; wire scanning, scan-state events and scan-gated downloads; add integration tests |
| Audit | Kafka ingestion, append-only PostgreSQL records and tenant-scoped paginated GET | Replace `auditAuthorizationUnavailable` (always false) with approved `AUDIT_READ` enforcement; make each business service emit required events; add free-text actor/action/details filtering or an equivalent documented query contract; provide per-case activity view/query while preserving immutable raw events |
| Kafka infrastructure | Shared Redpanda/Kafka and topic provisioning scripts/contracts | Confirm topic names, partitions, ACLs, retention and DLQs against the current event contract; ensure producers use outboxes and consumers are idempotent; verify all services use compatible local/production broker configuration |

### 3.1 Authentication and the trust boundary

The prototype has a local demo credential check, a `sessionStorage` user selector and a frontend `AuthorizationService` that filters lists and buttons. Replace those as the source of identity with the actual Authentication Service session. The user selector may exist only in a demo environment; it must not select another production identity.

Required backend behavior:

- Issue/verify an access identity containing stable user ID, tenant ID, issuer, expiry and token type; downstream services must reject expired, revoked or wrong-type tokens.
- Ensure all public service routes consistently validate JWTs using the real JWKS and enforce `tenantId` from the verified token. Never trust a request-body/query tenant ID as authority.
- Ensure logout/revocation checks are consistent across Organization, User & Team, RBAC, Document, Audit and new services.
- Decide the browser session pattern (prefer secure HTTP-only cookie/BFF session for refresh credentials where supported); never log or expose refresh tokens, MFA secrets or internal service credentials.
- Implement reset/invitation delivery or clearly return a non-success delivery state. Current password reset can generate/store tokens but has no real email/notification delivery path.
- Confirm actual code, README and OpenAPI agree on MFA login behavior. Service documentation currently contains differing statements about MFA status and login challenge integration.

### 3.2 RBAC and record-level access

The prototype's frontend RBAC is explicitly a demo, but it expects more than the current backend's two system roles and roughly two dozen seeded uppercase permissions. Add a migration—not a destructive reseed—for equivalent permission groups:

- Dashboard/search visibility.
- Organization view/create/edit/suspend and platform-level organization administration.
- User view/create/edit/status and team view/create/edit/delete/membership.
- Role view/manage and user-role grant/revoke.
- Case view/create/edit/assign/archive and case transition.
- Task view/create/edit/assign/complete/delete.
- Workflow view/create/edit/manage/archive and runtime progression.
- Approval view/request/approve/reject.
- Document view/upload/download/delete and scan-state visibility.
- Audit view.

Map all prototype strings (`cases.view`, `case_tasks.complete`, `workflows.manage`, `approvals.reject`, `documents.download`, etc.) to canonical permission codes. Avoid a one-to-one mapping that grants broader powers unintentionally (e.g. existing `DOCUMENT_READ` currently describes listing and downloading; the prototype separates view and download). Persist role permission IDs/codes and assignments; do not rely on frontend role labels.

Implement fail-closed record access in each owning domain service using verified tenant plus explicit creator, user/team/role assignment and related-resource rules. Parent visibility is required for case tasks, approvals and case-associated documents. Use documented administrative/auditor exceptions only. Cover direct ID reads, list/search, download, update and delete equally; hiding a row in the frontend is not sufficient. The current backend RBAC hot-path is permission-based and does not implement the prototype's record-level ownership policies.

Prototype role inventory to map/seed: Platform Super Administrator, Organization Administrator, Security Operations Analyst, Case Manager, Workflow Manager, Approval Manager, Compliance Analyst, Auditor and Standard Employee. Seed and grant only in demo/test fixtures; production onboarding must not auto-grant platform-wide roles.

## 4. Missing domain services to implement

Workflow/Work Execution and Notification do not yet have runnable services. Case Management now has its own PostgreSQL schema, REST/OpenAPI, JWT/RBAC middleware, tenant-scoped repositories, migrations, tests, and health/readiness. The Workflow service remains required for stage runtime, task and approval ownership; documentation alone does not supply those runtime behaviors.

### 4.1 Case Management Service

Own cases, case assignment, case status history, case-side comments and case search. Do not store workflow definitions, role catalogs, file bytes or audit records here.

**Minimum UI-compatible API surface** (final paths/contracts must be frozen in OpenAPI):

```text
GET    /api/v1/cases                         list/filter/search
POST   /api/v1/cases                         create
GET    /api/v1/cases/{caseId}                detail
PATCH  /api/v1/cases/{caseId}                edit title/summary/priority
PUT    /api/v1/cases/{caseId}/assignments    assign/reassign user/team/role
POST   /api/v1/cases/{caseId}/transitions    validated case lifecycle transition
POST   /api/v1/cases/{caseId}/block          block; DELETE to unblock
GET    /api/v1/cases/{caseId}/history        case activity history
GET    /api/v1/cases/{caseId}/assignment-history
GET    /api/v1/cases/{caseId}/status-history
GET    /api/v1/cases/{caseId}/comments       chronological thread
POST   /api/v1/cases/{caseId}/comments       add comment/reply
POST   /api/v1/cases/{caseId}/workflow-instance/stage-advance
```

List search/filter must cover reference, title, summary/description, status, priority, workflow, assignee/team and allowed sort fields. The UI creates a case with title, summary, workflow, priority and owner; the service supplies ID/reference, initial `open` status, creator, tenant, timestamp and initial workflow runtime link. Return enough display data to render owner/workflow labels without treating names as IDs.

**Data and invariants:**

- `cases`: tenant, unique human-readable reference, title, summary, priority, UI-facing status, workflow/version link, creator, assignee user/team/role IDs, timestamps, optimistic `version`, archive marker.
- `case_status_history` and assignment history: actor, previous/new values, reason/conviction, timestamp and request/trace IDs.
- `comments`: case, author ID, body, optional `parent_id`, create/edit timestamps and edit marker; validate parent belongs to the same case and tenant. Prototype currently adds comments and supports threaded display; mentions are not currently entered by the comment form.
- Archive cases rather than hard-delete. Preserve audit/history and document associations. From the UI, an archived case disappears from the normal list; do not physically cascade case data.
- Every write must be tenant-scoped, permission-checked and transactionally recorded; use idempotency for create/stage-advance and optimistic locking (`409` on stale version).
- Validate active same-tenant user/team assignments through User & Team and role references through RBAC; do not rely on browser-supplied owner strings.

**Transition behavior:** the Case service implements the documented lifecycle graph and projects it to the UI's four status values. Stage progression is a separate idempotent Case-to-Workflow command requiring a conviction note; the service persists an operation ID and fails closed if Workflow is unavailable. The Workflow service must still implement runtime eligibility checks for required tasks and approval gates. A client-side button disable is not enforcement.

### 4.2 Workflow & Work Execution Service

Own workflow definitions/versions, ordered stages and nested nodes, case workflow instances, task lifecycle/dependencies and approval lifecycle. Align ownership with the documented Kafka map: Workflow produces `TaskCreated`, `TaskCompleted`, `ApprovalRequested` and `ApprovalCompleted`, and consumes relevant case events. Keep case core status in Case Management.

**Definition API:**

```text
GET/POST       /api/v1/workflows
GET/PATCH      /api/v1/workflows/{workflowId}
DELETE         /api/v1/workflows/{workflowId}       archive/delete policy
POST/PATCH/DELETE /api/v1/workflows/{workflowId}/stages[/{stageId}]
POST/PATCH/DELETE /api/v1/workflows/{workflowId}/stages/{stageId}/nodes[/{nodeId}]
```

The API must preserve ordered stages, ordered nested nodes (`parentId`), node kind and workflow status. Validate unique IDs, parent belongs to the same stage, no cycles, and only task/approval kinds. Support the stage reorder, rename/description, nested subtask, rename/delete and workflow-level document behaviors present in the builder. Deleting a node/stage must remove associations, not shared file binaries.

**Runtime/task API:**

```text
GET/POST       /api/v1/tasks
GET/PATCH/DELETE /api/v1/tasks/{taskId}
POST           /api/v1/tasks/{taskId}/complete
GET            /api/v1/cases/{caseId}/workflow-instance
POST           /api/v1/cases/{caseId}/workflow-instance/stage-advance
```

Tasks include tenant/case/workflow-instance references, title/description, user/team assignment, status, priority, due date, `requiredForStage`, dependencies, completion time and creator. Cross-tenant/cross-case dependencies and cycles are rejected; completion is blocked while dependencies remain incomplete. Independent case tasks remain distinct from workflow-definition nodes; generated runtime tasks link to a template node and version while snapshotting its fields. Runtime instances pin their active definition version. Stage advancement and approval gates remain Task 13/14 work.

**Approval API:**

```text
GET    /api/v1/approvals
GET    /api/v1/approvals/{approvalId}
POST   /api/v1/approvals
POST   /api/v1/approvals/{approvalId}/approve
POST   /api/v1/approvals/{approvalId}/reject
```

Store tenant/case/workflow-stage/node links, requester and assigned approver user/role, reason, state, optional decision notes, created/expiry/decided timestamps and actor. Decisions are one-time, authorized and idempotent; expired requests cannot be decided. Implement expiry handling and audit/outbox events. A workflow approval node must remain blocked until its linked approval is approved; rejecting it follows the documented case transition mapping.

**Cross-service consistency:** case status and workflow runtime live in separate services, so do not claim a distributed database transaction. Define an internal synchronous eligibility/advance contract for the case transition path (the SRS explicitly expects synchronous task/approval validation), use idempotency and an operation ID, and make retries/reconciliation safe. Kafka case events are for downstream projection/rules/notifications, not the sole mechanism for an immediate gate decision. Pin active case instances to an immutable workflow version so editing/archiving a definition cannot silently rewrite already-running cases.

### 4.3 Notification Service

No notification backend exists. Implement the planned in-app inbox (and email delivery only when configured), driven by Kafka events with idempotent consumption:

- Subscribe to case assignment, task creation/assignment, approval requested, case resolved/rejected, and comment mention events if mention support is added.
- Persist recipient, tenant, type, title/body, related resource, creation time, read time/state and delivery state.
- `GET /api/v1/notifications`, `PATCH /api/v1/notifications/{id}/read`, and `POST /api/v1/notifications/read-all`; scope every operation to the signed-in user and tenant.
- Return enough resource metadata for the existing header dropdown and dashboard unread count. Support read/unread filtering and stable newest-first ordering.
- Deduplicate by source event ID; retain failed delivery state and retry without duplicating inbox items.
- Do not claim comment-mention notifications until an `@mention` parsing/input contract exists; current prototype only contains a seeded mention notification.

## 5. Document, audit, search and dashboard integration

### 5.1 Document Service and attachment associations

The current Document Service is case-path-only. The prototype can associate one stored file with `document`, `case`, `case_task`, `workflow_task`, `workflow` and `approval`; it shows case, task and workflow files together, and supporting files on approvals. Its current adapters (`middleware/auth.js`, `permissionClient.js`, `caseClient.js`) are explicit fake/allow-all stubs. Replace them before any live data is exposed.

Required changes:

1. Generalize the API/metadata model so a file can be associated with an allowed entity type and ID, while retaining tenant and parent-case identity. Add a normalized association table (or equivalent) with uniqueness/indexing and authorization-aware list/unlink operations.
2. Support uploads for all UI attachment contexts and keep document metadata distinct from associations. Resolve the parent case/workflow/approval/task internally and verify tenant and record visibility before upload, view, download or unlink.
3. Keep the existing S3 byte storage, checksum, versions, idempotency, size/MIME validation and signed URLs. The browser must not write IndexedDB as the system of record or receive storage credentials.
4. Add a documents list/library query that can filter filename, case, scan state and associated entity; the present API lists only documents for one case.
5. Implement safe unlink versus delete semantics. Unlinking one relationship must not delete a binary shared by another entity. Add a soft-delete/archive endpoint for a document record and a retention/orphan-cleanup policy; current Document Service README lists soft delete as missing.
6. Make backend scan state authoritative (`PENDING`, `CLEAN`, `INFECTED`, `FAILED`) and map to the UI values. Complete ClamAV/virus scanner wiring, persistence of scan results, `DocumentScanned` outbox/event and download gate. `scanService.js` exists, but its existence alone does not prove a worker/event path is connected.
7. Return original filename, MIME, size, uploader, created time, scan status and version information needed by the table/preview/download UX. Make preview/download authorization server-side.

### 5.2 Audit and activity

Connect producer outboxes for all significant organization/user/team/role, case, assignment, task, approval and document mutations. The Audit Service already ingests Kafka but currently denies reads with `auditAuthorizationUnavailable`. Add/confirm the canonical permission code (`AUDIT_READ` or a frozen equivalent), implement it through the real RBAC adapter, and test both allow and deny.

The prototype needs two read experiences:

- Global audit page: tenant/permission-scoped records, newest first, search by actor/action/details/resource type and resource-type filter.
- Case timeline: chronological, human-readable activity for one visible case.

Preserve immutable audit storage. Add query support for the fields the UI searches (index searchable payload/actor/action/resource fields, or explicitly support a `q` query); current Audit filters are IDs, event/resource type, actor ID and time range, not free text. Keep raw audit records separate from a friendly timeline projection. Include actor/tenant/resource IDs, old/new values where safe, reason, request ID, trace ID and event ID; never accept an arbitrary client-supplied actor or edit/delete audit history.

### 5.3 Global search

The shell searches case reference/title/summary, workflow name/description, task title, user name/email, team name and role name, then displays at most ten accessible matches. Implement tenant/record-scoped query support across owning services and an API composition/search endpoint (or an equivalent server-side fan-out) that returns one stable result shape and honors result limits. Do not retrieve unbounded tenant data into the browser and filter it there. Case search is already a Must in the SRS; search over other domains must be added to their list APIs or the composition layer. Advanced OpenSearch is not necessary for the first functional version; PostgreSQL query/index support is sufficient.

### 5.4 Dashboard and service health

Dashboard counters must be computed from authorized live data, not the current seed arrays. Provide either a scoped dashboard-summary endpoint or a server-side aggregation that returns case totals/status/priority, active workflows, active users/teams, pending approvals, document totals/pending scans, unread notifications, recent cases and recent activity. Counts must use the same record-level scope as lists; never leak cross-tenant totals.

Replace hard-coded `serviceStatuses` with actual readiness/monitoring data. The six current services expose inconsistent health/readiness paths and may use colliding development ports; configure internal service URLs and health probes centrally. Never expose internal credentials or unfiltered infrastructure details to ordinary users. Missing/unavailable dependencies should be explicit, not converted into “operational” fallback data.

## 6. Cross-cutting implementation requirements

### API contracts and errors

- Publish/freeze OpenAPI for Case Management, Workflow/Work Execution and Notification before wiring clients. Update existing OpenAPI specs for team description, user provisioning, document associations, audit search and permission changes.
- Keep `/api/v1`, camelCase UI DTOs and explicit enum mapping. Standardize validation, authentication, forbidden, not-found, conflict, dependency-unavailable and rate-limit errors with request/trace IDs.
- Existing services use different pagination conventions and list response shapes. Normalize them in their public contracts or a server-side composition layer. The current UI has no pagination controls: the integration must not silently return only the first page and omit records. Use transparent page accumulation/composition or a UI-compatible bounded result contract, with an explicit maximum.
- Require idempotency on create, assignment, stage transition, approval decision and upload operations where retries can duplicate effects. Reuse an idempotency key for retries of one user action.
- Use optimistic concurrency for case/workflow/task mutations where concurrent edits can overwrite each other; return a conflict the caller can surface.
- Validate all references (tenant, user/team, workflow/version, parent node, case/task/approval, document association) on the server.

### Persistence, lifecycle and audit

- Add migrations and tenant indexes for all new records; tenant ID must be on every tenant-owned row and in each repository predicate.
- Use soft archive for cases/workflows/documents where history or references exist; retain audit and shared documents. Deleting a workflow must never cascade-delete cases. The latest prototype progress note specifically records preserving cases and shared files on workflow deletion.
- Treat user/team/role removal as a referential-integrity operation: reject or explicitly detach active assignments, preserve their history and emit audit events.
- Add seed fixtures for realistic demo data across the services with valid cross-service IDs; keep demo/reset tooling out of production startup. Existing prototype seed IDs and browser storage are not a production migration source.
- Do not trust the prototype's hard-coded actor labels (`Ananya Sharma`, `R. Okafor`) or client-generated IDs; actor, timestamps, audit events and public references are server-owned.

### Authorization, tenancy and internal calls

- Apply permission **and record-level scope** to direct reads, lists, search, dashboard counts, mutations, audit and document signed-URL creation.
- Use internal service identities for service-to-service calls; never forward browser credentials as service credentials. Configure TLS/secrets from the deployment environment.
- Keep organization ID from verified claims as the authority; the prototype tenant selector changes local state only. For real organization switching, require an authenticated platform/admin flow that issues or establishes a valid tenant-context session.
- Add negative tests for cross-tenant and unrelated same-tenant IDs, plus tests for platform administrator, organization administrator, assigned user/team/role, related user/role and auditor read-only policy.

### Events and reliability

- Producers write domain state and outbox row in the same DB transaction. Outbox relays retry and route poison events to DLQs; consumers deduplicate event IDs and track processing.
- Implement the documented event set: case created/assigned/status changed/resolved, task created/completed, document uploaded/scanned, approval requested/completed. Audit consumes all relevant events; Workflow consumes case events; Notification consumes user-facing event types.
- Include tenant, actor, resource, timestamp, request/trace IDs and versioned metadata. Partition by aggregate ID where ordering matters.
- A Kafka outage must not make core database writes appear successful without persistence or cause lost events; the outbox keeps writes durable and events eventually delivered.

## 7. Suggested delivery order and exit criteria

### Phase 0 — Contract decisions and inventory

- Reconcile older guides with current source. `FRONTEND_DISCOVERY.md` says there is no frontend, and `resolve-web/RESOLVE_DOCUMENTATION.md` describes a browser-only app; both predate the current expanded prototype. Use current source plus the SRS/contracts as evidence.
- Freeze case status mapping, workflow-vs-case stage ownership, task template/runtime relationship, document association contract, permission mapping, and tenant-switch behavior.
- Confirm one local deployment configuration, service URLs/ports, health checks, environment variable names, Kafka topics and OpenAPI compatibility.

**Exit:** no unresolved enum/ownership mapping; every UI field has a documented API owner and response mapping.

### Phase 1 — Secure existing foundation

- Integrate real Auth/JWKS/revocation and tenant context across services.
- Replace Document fake adapters; connect Document to Case and RBAC; enable Audit RBAC.
- Migrate RBAC permission catalogue/roles; support first tenant administrator; implement User invitation and team description/membership consistency.
- Add integration tests for auth, permissions, tenant boundaries, idempotency and negative cross-service cases.

**Exit:** existing Organization/User/Team/RBAC/Document/Audit surfaces work with real JWTs and no allow-all paths.

### Phase 2 — Case Management

- Implement tenant-owned case schema, CRUD/list/filter/search, same-tenant assignment validation, archive, state/status history, optimistic locking, threaded comments and case history.
- Implement case transitions, blocking, authorization, and idempotent stage-advance coordination with Workflow; avoid client-side-only gate checks.

**Status:** Case CRUD and the Task 10 lifecycle operations are implemented. PostgreSQL integration validation requires `CASE_TEST_DATABASE_URL`; Workflow runtime, task/approval eligibility gates, and actual stage advancement remain blocked on deploying the Workflow service and configuring `WORKFLOW_SERVICE_URL`.

**Exit:** create/edit/assign/search/archive, case details, comments and status/history are persisted and authorization-tested; stage-advance requests fail closed until Workflow is available.

### Phase 3 — Workflow & Work Execution

- Implement versioned workflow definitions/stages/nested nodes, runtime instances, task CRUD/dependencies/completion, approval request/decision/expiry and synchronous gate checks.
- Consume case events idempotently; publish task/approval events via outbox.

**Exit:** existing builder and case conveyor can read/write persistent definitions and runtime state; incomplete required tasks/pending gates cannot be bypassed.

### Phase 4 — Documents and notifications

- Expand Document associations/library and scan lifecycle; implement Notification inbox and read state.
- Connect document/notification event consumers and role-aware document controls.

**Exit:** browser uploads go to the server/S3; association, preview/download, scanning, versions, notifications and read state survive across sessions/users.

### Phase 5 — Audit, search, dashboard and hardening

- Enable audit read authorization, search filters, case timeline; implement global search and dashboard aggregates.
- Add end-to-end integration tests, concurrent-write/idempotency tests, migration checks, load/security checks and operational dashboards.

**Exit:** all prototype pages read live tenant-scoped state, all mutations survive restart and cross-device access, and all actions are audited/permission-enforced.

## 8. Required validation matrix

Before calling the prototype backend-functional, verify at minimum:

- **Authentication:** valid/invalid credentials, tenant context, refresh rotation, logout revocation, inactive user/suspended organization, MFA challenge, reset/invitation delivery state.
- **RBAC:** each prototype action maps to a canonical permission; system-role immutability; custom-role create/edit/delete; assign/revoke; cache invalidation; last-admin recovery policy.
- **Tenant/record access:** direct ID, list, search, dashboard count, audit and signed download all deny an unrelated tenant; assigned/related and administrator/auditor cases follow documented policy.
- **Cases:** create returns stable reference; filter/search/sort; assignment history; status mapping; concurrent update conflict; archive retains history; transitions enforce lifecycle and permission rules; stage advancement requires a conviction note and delegates task/approval gates to Workflow.
- **Workflow/tasks/approvals:** nested node and stage ordering; invalid/cyclic parents/dependencies rejected; workflow version pinning; task assignment/completion/deletion; approval expiry and one-time decisions; pending/rejected gates block advancement.
- **Files:** actual multipart upload and checksum; idempotent retry; type/size reject; scan pending→clean/infected/failed; scan gate; all six association kinds; unlink does not delete shared files; archived document is not downloadable; version download.
- **Audit/events:** every significant mutation yields one immutable record and outbox event; duplicate delivery is harmless; Kafka outage/retry/DLQ works; search and case timeline return correct authorized entries.
- **Notifications/dashboard/search:** event produces one inbox item per intended recipient; read and read-all persist; counts match accessible records; global search returns only authorized matches and no truncated hidden pages.
- **Operations:** all services build/test from clean checkout; migrations apply safely; health/readiness reflects dependencies; logs redact tokens and files; deployment has no browser-visible service secrets.

## 9. Related repository references

- Current prototype behavior: [resolve-web/src/lib/resolve-store.tsx](./resolve-web/src/lib/resolve-store.tsx), [resolve-web/src/auth](./resolve-web/src/auth), [resolve-web/src/routes](./resolve-web/src/routes), [resolve-web/RESOLVE_LOCAL_FILE_STORAGE.md](./resolve-web/RESOLVE_LOCAL_FILE_STORAGE.md)
- Prototype progress and known limitations: [resolve-web/RESOLVE_PROTOTYPE_PROGRESS.md](./resolve-web/RESOLVE_PROTOTYPE_PROGRESS.md), [resolve-web/RESOLVE_FINAL_GAP_AUDIT.md](./resolve-web/RESOLVE_FINAL_GAP_AUDIT.md)
- Product requirements and planned boundaries: [Resolve_Documentation/General/SRS.md](./Resolve_Documentation/General/SRS.md), [Resolve_Documentation/General/Features_Phases.md](./Resolve_Documentation/General/Features_Phases.md), [Resolve_Documentation/kafka.md](./Resolve_Documentation/kafka.md)
- Current service implementations: [Organization-Service](./Organization-Service), [resolve-authentication-service](./resolve-authentication-service), [resolve-rbac-service](./resolve-rbac-service), [Resolve-User_Team_Service](./Resolve-User_Team_Service), [Resolve_Document_Service](./Resolve_Document_Service), [Audit_Service](./Audit_Service)
- Existing backend discovery/readiness guides (use with the staleness caveat above): [FRONTEND_DISCOVERY.md](./FRONTEND_DISCOVERY.md), [resolve-web/FRONTEND_IMPLEMENTATION_GUIDE.md](./resolve-web/FRONTEND_IMPLEMENTATION_GUIDE.md)
