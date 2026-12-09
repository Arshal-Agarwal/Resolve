# RESOLVE — Comprehensive Development Status Audit

**Review scope:** Tasks 1–20, current frontend integration, end-to-end business lifecycle, local non-Docker execution, and test evidence.  
**Method:** Read-only source, migration, test, API-contract, and configuration review. No service was started; no build, test, migration, database, Docker, or environment-changing command was run for this audit.

## Section 1 — Executive Summary

### Actual project status

Resolve has persistent implementations for most of its domain services, and the current frontend worktree has moved substantially beyond the browser-local prototype described by older reports. Production domain reads and writes in the principal screens now use authenticated service APIs; the prior `localStorage` domain store and IndexedDB document service are not present in `resolve-web/src`. The services include database schemas/migrations, record authorization, event outboxes/consumers, document scan gating, workflow version snapshots, a search composition API, and a live dashboard composition API.

That is meaningful implementation progress, but it does **not** establish that the full application works as one system. The application is **not ready for functional acceptance** for two reasons:

1. **Workflow gates can be bypassed.** The Case Management lifecycle-transition API can move a case into gated lifecycle states without asking Workflow Service whether the active stage's tasks and approvals have passed. The protected stage-advance endpoint does perform those checks, but the separate lifecycle API does not enforce them. The case detail UI exposes lifecycle status changes through that API.
2. **A supported non-Docker local full-stack run is not established.** There are individual service scripts and a Docker Compose stack, but no verified native startup path. Environment examples contain conflicting listener ports, mismatched dependency ports, missing service examples, and an Authentication example that enables mocks and points to nonstandard service ports.

### Major implemented areas

- Authentication, organizations, user/team management, RBAC, tenant-scoped case CRUD and lifecycle storage.
- Workflow definitions, immutable active-version snapshots, runtime tasks, approval records, idempotent stage-advance operations, and gate evaluation.
- Generic document associations, S3-compatible storage, checksum/version records, scan-state persistence, and scan-gated download handlers.
- Transactional outbox relays, Audit ingestion/query APIs, Notification inbox/consumer, global search, dashboard aggregation, and service-health reporting.
- Frontend API clients and API-backed operations across the main application routes; centralized load errors and retry are surfaced in the authenticated shell.

### Major incomplete or unverified areas

- Server-enforced lifecycle/workflow consistency across *all* case mutation endpoints.
- Reliable initial case + workflow-instance creation and automatic recovery from cross-service partial failure.
- Workflow builder support for node configuration and node reordering; it currently captures node title/type but not task/approval configuration.
- Audit UI use of server-side filters and the per-case timeline API.
- Some identity/organization operations in the UI and complete frontend version/association management.
- Native local stack bootstrapping, runtime health, real authentication against all services, persistence across restart, Kafka delivery/recovery, scanner behavior, and full browser acceptance.

### Overall functional readiness

**Assessment: Partially implemented; not functionally accepted; local full-stack readiness unverified.** Source tests and builds are supporting evidence for individual modules only. There is no current live-service/browser evidence for the end-to-end case lifecycle, and a source-visible workflow-gate bypass currently conflicts with Task 13 and Task 20 acceptance requirements.

Older reports, including [TASK_20_ACCEPTANCE_REPORT.md](./TASK_20_ACCEPTANCE_REPORT.md), [PROJECT_LOOSE_ENDS_AND_GAPS.md](./PROJECT_LOOSE_ENDS_AND_GAPS.md), and [FRONTEND_DISCOVERY.md](./FRONTEND_DISCOVERY.md), are historical references. In particular, the Task 20 report's claim that most application screens still use local prototype state is stale relative to the current frontend source and should not be used as the current frontend status.

## Section 2 — Original 20 Task Assessment

“Implemented” below means that relevant implementation is present in source. It does not imply live integration or acceptance.

| Task | Implementation Status | Evidence | Remaining Work | Validation Status |
|---|---|---|---|---|
| 1. Architecture and Contract Finalization | **Partial** | Per-service API contracts exist, including [Case](./Resolve_Case_Management_Service/openapi.yaml), [Workflow](./Resolve_Workflow_Service/openapi.yaml), and [Document](./Resolve_Document_Service/openapi.yaml); task scope is in [backend_tasks.md](./backend_tasks.md). | API Composition, Notification, and Audit lack an OpenAPI contract; several implemented summary/search endpoints are absent from owner-service specs. Add contract parity and cross-service compatibility checks. | Organization has an OpenAPI contract unit test; no repository-wide generated contract or E2E contract proof was found. |
| 2. Infrastructure Standardization | **Partial** | [docker-compose.yml](./docker-compose.yml) provisions databases, Redis, Redpanda, SeaweedFS, ClamAV, Mailpit, and the services. Service packages expose individual start/migration commands. | The stated priority is a native non-Docker workflow, but no tested local orchestration/bootstrap path was found. Environment examples conflict or are missing; see Section 5. | The historical Task 20 report recorded Compose config parsing only. No local stack was started or checked for this audit. Docker runtime is intentionally out of scope. |
| 3. Authentication Integration | **Implemented in source; integration unverified** | [Authentication Service](./resolve-authentication-service/src), frontend [auth provider](./resolve-web/src/lib/auth.tsx), login, session refresh, logout, MFA, reset, invitation acceptance, and organization switch. | Run actual login/refresh/logout and tenant-switch flows against real Organization/User-Team/RBAC services. Correct the local `.env.example` mock/URL defaults before claiming native integration. | Auth unit/integration suites exist. Historical Task 20 report recorded 21 unit tests passing; no browser/session test was run for this audit. |
| 4. Organization Management | **Implemented in source; UI/API acceptance partial** | [Organization module](./Organization-Service/src/modules/organization), Prisma schema/migrations, organization creation/provisioning, membership routes, status changes, and frontend [organization screen](./resolve-web/src/routes/organization.tsx). | UI supports create and suspend/reactivate but not organization metadata editing; verify provisioning, membership, and tenant switching end to end. | Unit/integration/E2E tests exist. Historical report recorded 77 unit tests passing; not rerun here. |
| 5. User and Team Management | **Implemented in source; UI operation coverage partial** | [User-Team routes](./Resolve-User_Team_Service/src/users/users.routes.js) and [team routes](./Resolve-User_Team_Service/src/teams/teams.routes.js); frontend [users](./resolve-web/src/routes/users.index.tsx) and [teams](./resolve-web/src/routes/teams.index.tsx). | User screen currently creates/invites users and changes status; profile editing is not exposed there. Verify invitation delivery and cross-service role/team membership behavior. | Unit and authorization-target tests exist. Historical Task 20 run was blocked by PostgreSQL setup: 12 passed and 20 failed with database-connection errors. |
| 6. RBAC Permission Management | **Implemented in source; runtime integration unverified** | [RBAC routes](./resolve-rbac-service/src/routes/rbac.routes.js), permission seed migrations, frontend authorization provider and [roles screen](./resolve-web/src/routes/rbac.roles.index.tsx). | Verify actual permission snapshots, permission-map parity, and role assignment across all services and tenants. | Unit/integration tests exist; historical report records six role-service unit tests passing. No current live authorization matrix was run. |
| 7. Record-Level Authorization | **Implemented in source; tenant acceptance unverified** | Case list/detail authorization in [recordAuthorization.js](./Resolve_Case_Management_Service/src/middleware/recordAuthorization.js); corresponding checks in Workflow, Document, Audit, and RBAC modules. | Exercise record access for owner/assignee/team/role and cross-tenant combinations through real tokens across every service; frontend checks are UX only, not a security boundary. | Isolated record-access and authorization tests exist. No live cross-tenant acceptance run. |
| 8. Document Security Integration | **Implemented in source; scanner/storage runtime unverified** | [Document authorization](./Resolve_Document_Service/src/services/documentAuthorizationService.js), controller scan/download guards, and [scan relay](./Resolve_Document_Service/src/workers/scanRelay.js). | Verify real S3 signed redirects, CORS/browser blob handling, pending/infected/failed download denial, and association authorization with the actual stack. | Document authorization and scan tests exist; no live storage/scanner test was run. |
| 9. Case Management Core | **Implemented in source; persistence acceptance unverified** | [Case routes](./Resolve_Case_Management_Service/src/cases/cases.routes.js), repository, migrations, ETags/versions, idempotent case create, comments, histories, assignments, archive. | Validate multi-tenant persistence, concurrency, event relay, and client/server DTO behavior against a running database and services. | Case unit/integration tests exist. Historical report: 30 passed, 1 PostgreSQL integration test skipped. |
| 10. Case Lifecycle Management | **Partial; business-rule enforcement incomplete** | Lifecycle transition graph and persistence in [caseLifecycle.js](./Resolve_Case_Management_Service/src/cases/caseLifecycle.js) and [cases.repository.js](./Resolve_Case_Management_Service/src/cases/cases.repository.js). | Gated lifecycle transitions only require a non-null workflow association; they do not prove the workflow instance has passed stage gates. This is a core gap (G-01). | Lifecycle helper tests exist, but they test the graph/permission helper, not the public endpoint against pending tasks/approvals. |
| 11. Workflow Definition Management | **Implemented in backend; frontend builder partial** | [Workflow repository](./Resolve_Workflow_Service/src/workflows/workflows.repository.js), schema migrations, immutable `workflow_versions`, node tree validation, ordering endpoints, and [builder](./resolve-web/src/routes/workflows.$id.tsx). | Builder currently omits task/approval node configuration and node-order controls; an approval node can be saved without an approver and fail when an instance is created. | Validation and repository integration tests exist. Historical report: 27 passed, 1 DB integration test skipped. |
| 12. Task Execution Engine | **Implemented in source; UI/stack acceptance partial** | [Runtime repository](./Resolve_Workflow_Service/src/runtime/runtime.repository.js), runtime tables, composite case-scoped dependency constraints, cycle checks, assignment and completion logic. | Frontend task editor represents only one dependency at a time; validate team assignment, required-stage tasks, and completion timestamps with a real database. | Runtime/controller/validation tests exist; historical report: 27 Workflow tests passed and 1 DB integration test skipped. |
| 13. Workflow Progression Engine | **Partial; acceptance blocker** | Case command idempotency and [workflow stage progression](./Resolve_Workflow_Service/src/runtime/runtime.repository.js) validate required tasks and approval states; internal endpoint in [progression.routes.js](./Resolve_Workflow_Service/src/runtime/progression.routes.js). | The separate Case lifecycle route bypasses those checks (G-01). Initial instance creation is a separate non-idempotent request; ambiguous failures have no demonstrated automatic reconciler (G-03). | Unit tests cover progression validation and relay/controller paths. No multi-service outage, concurrent browser request, or reconciliation test was run. |
| 14. Approval Lifecycle | **Implemented in source; UI creation path partial** | Approval create/list/decision routes in [runtime.routes.js](./Resolve_Workflow_Service/src/runtime/runtime.routes.js), immutable approval snapshots and outbox events in [runtime.repository.js](./Resolve_Workflow_Service/src/runtime/runtime.repository.js). | Frontend lists and decides workflow-generated approvals, but does not call the standalone create-approval endpoint; confirm whether template-generated requests are the only intended UI path. Test role approvers and expiry end to end. | Approval validation and runtime tests exist; no live authorization/expiry/duplicate-decision run. |
| 15. Document Associations and Library | **Implemented in service; frontend coverage partial** | Generic associations and versions in [Document routes](./Resolve_Document_Service/src/routes/documents.js); frontend [document API](./resolve-web/src/services/documentsApi.ts) and six association types in [file.types.ts](./resolve-web/src/types/file.types.ts). | The library screen filters loaded data client-side and does not expose version history or all association/search operations. Verify upload/unlink for all six types and shared binary safety. | Association and repository tests exist; historical report: 37 passed, 1 PostgreSQL integration test skipped. |
| 16. Document Scanning | **Implemented in source; scanner lifecycle unverified live** | [ClamAV adapter](./Resolve_Document_Service/src/services/scanService.js), persistent [scan worker](./Resolve_Document_Service/src/workers/scanRelay.js), outbox event publication, and download authorization. | Scanner availability, retry timing, failed/infected handling, restart recovery, and event delivery need runtime verification with ClamAV and Kafka. | Scan tests exist; no real ClamAV run or restart test was performed. |
| 17. Events, Audit and Notifications | **Implemented in modules; coverage/integration partial** | Outboxes/relays across business services; [Audit Kafka ingestion](./Audit_Service/src/infrastructure/kafka/client.ts), RBAC-backed `AUDIT_READ`, append-only migrations, and persistent [Notification consumer](./Notification_Service/src/events/kafkaConsumer.js). | No end-to-end delivery/recovery evidence. Workflow-stage advancement has no corresponding event type/producer in the inspected Workflow/Audit event paths; the Audit UI does not use its case timeline API. | Outbox, ingestion, authorization, dedupe, and Notification tests exist. Historical counts are in Section 6; no broker outage/recovery test was run here. |
| 18. Global Search | **Implemented in source; result-scale/live authorization unverified** | Composition [search service](./Api_Composition_Service/src/search/search.service.js) fans out to cases, workflows, tasks, users, teams, roles; frontend [search client](./resolve-web/src/services/globalSearchService.ts). | Confirm downstream query semantics and access filters live. Search explicitly limits its browse window to 100 results and exposes `resultWindowLimited`; prove usable pagination at that boundary. | Composition search unit tests exist; no live multi-service search or record-access test. |
| 19. Dashboard and Health | **Implemented in source; counts/health unverified live** | Composition [dashboard aggregation](./Api_Composition_Service/src/dashboard/dashboard.service.js), [health checks](./Api_Composition_Service/src/health/health.service.js), frontend [dashboard](./resolve-web/src/routes/app.tsx). | Compare each count with persisted tenant-authorized records and verify health when dependencies fail. | Composition dashboard/health tests exist; historical report: 8 Composition tests passed. No live readiness/downstream-failure test. |
| 20. System Integration and Validation | **Not accepted** | Historical [Task 20 report](./TASK_20_ACCEPTANCE_REPORT.md) states NOT ACCEPTED; current source now includes further frontend API integration. | Complete local native startup, cross-service lifecycle, fresh migrations, browser CRUD, restart persistence, and fault/recovery testing. Do not treat source compilation or earlier isolated tests as final acceptance. | No full-stack or browser E2E test was executed for this audit. |

## Section 3 — Frontend Integration Matrix

Current frontend paths use `useResolve()` as an in-memory API-backed provider, not a durable client-side domain database. `getAllPages()` loads at most 10 pages of 100 records and raises an explicit result-size error; mutation handlers reload server state and surface errors through a global alert/toast. This avoids silent seeded-data fallback, but still leaves large-tenant and route-level UX gaps.

| Screen | Operation | API/Service | Implementation Status | Evidence | Remaining Work |
|---|---|---|---|---|---|
| Authentication | Login, MFA, refresh/session bootstrap, logout, password reset, invitation acceptance, tenant switch | Authentication Service | API-backed in source | [auth.tsx](./resolve-web/src/lib/auth.tsx), [login.tsx](./resolve-web/src/routes/login.tsx) | Browser-test cookie behavior, refresh expiry, MFA, invitation and tenant change with real upstream services. The local example enables mocks. |
| Dashboard | Summary, case/status/priority counts, approvals, documents, notifications, activity, service state | API Composition Service | API-backed; live values unverified | [app.tsx](./resolve-web/src/routes/app.tsx), [dashboardService.ts](./resolve-web/src/services/dashboardService.ts) | Live-count comparison and dependency-failure acceptance. Dashboard has loading/error/null-source UI. |
| Cases list | List, search/filter/sort, create, edit, archive, attach files | Case Management + Workflow + Document | API-backed; filtering is over fetched client data | [cases.index.tsx](./resolve-web/src/routes/cases.index.tsx), [resolve-store.tsx](./resolve-web/src/lib/resolve-store.tsx) | Verify server filters, record-level visibility and idempotent retry. Case creation and workflow-instance creation remain separate calls. |
| Case detail | Retrieve, assign, transition status, block/unblock, advance stage, comments/history, archive, upload/download/preview | Case Management + Workflow + Document | API-backed; important lifecycle bypass remains | [cases.$id.tsx](./resolve-web/src/routes/cases.$id.tsx), [cases.controller.js](./Resolve_Case_Management_Service/src/cases/cases.controller.js) | Status dropdown can call the lifecycle endpoint independently of the workflow gate endpoint (G-01). Replace with gate-enforced server progression. |
| Workflow list | List/search, create, activate, edit metadata, archive | Workflow Service | API-backed | [workflows.index.tsx](./resolve-web/src/routes/workflows.index.tsx), [resolve-store.tsx](./resolve-web/src/lib/resolve-store.tsx) | Verify active-version changes and archive behavior against existing instances. |
| Workflow builder | Create/edit/delete/reorder stages; nested task/approval nodes; archive; workflow attachments | Workflow + Document Services | Stage operations and node hierarchy API-backed; node functionality incomplete | [workflows.$id.tsx](./resolve-web/src/routes/workflows.$id.tsx), [workflows.repository.js](./Resolve_Workflow_Service/src/workflows/workflows.repository.js) | UI has no node reorder controls. Node form only captures title and kind, not task/approval config; edits do not persist config. Approval approver cannot be assigned from the builder. |
| Tasks | List/filter, create, edit/assign, complete, delete/cancel, attachments | Workflow + Document Services | API-backed; UI data model is narrower than service | [tasks.index.tsx](./resolve-web/src/routes/tasks.index.tsx), [runtime.routes.js](./Resolve_Workflow_Service/src/runtime/runtime.routes.js) | Editor stores one dependency (`dependsOnTaskId`) rather than a dependency set; assignee filter options omit teams. Validate status/required-stage behavior live. |
| Approvals | List/filter, show supporting files, approve/reject with notes | Workflow + Document Services | API-backed for generated requests and decisions | [approvals.index.tsx](./resolve-web/src/routes/approvals.index.tsx), [resolve-store.tsx](./resolve-web/src/lib/resolve-store.tsx) | No frontend call to standalone `POST /cases/:caseId/approvals`; no approval upload action is exposed on this screen. Confirm intended request workflow and test user/role approvers. |
| Documents | List/filter, upload to case, preview, download, archive, unlink through attachments | Document Service | API-backed for implemented paths | [documents.index.tsx](./resolve-web/src/routes/documents.index.tsx), [documentsApi.ts](./resolve-web/src/services/documentsApi.ts) | Search and filters run on the bounded loaded set. Version list/upload-history UI is absent; validate signed-URL redirect/CORS in browser. Not all six API association contexts have an obvious UI upload path. |
| Audit | List and client-side actor/action/details/resource text filtering | Audit Service | API-backed list; server search/timeline not wired | [audit.index.tsx](./resolve-web/src/routes/audit.index.tsx), [audit.routes.ts](./Audit_Service/src/modules/audit/audit.routes.ts) | Use Audit query parameters rather than filtering a capped provider snapshot. Case detail currently derives counts from the provider snapshot instead of calling `/cases/:caseId/timeline`. |
| Organizations | List, create/provision, suspend/reactivate | Organization Service | API-backed; operation coverage partial | [organization.tsx](./resolve-web/src/routes/organization.tsx), [resolve-store.tsx](./resolve-web/src/lib/resolve-store.tsx) | No organization name/slug edit UI. Verify initial-admin provisioning, membership, and status events. |
| Users | List/search/filter, create/invite, activate/disable, assign initial role/team | User-Team + RBAC | API-backed; operation coverage partial | [users.index.tsx](./resolve-web/src/routes/users.index.tsx), [resolve-store.tsx](./resolve-web/src/lib/resolve-store.tsx) | Existing user profile editing is not exposed in this screen; role reassignment is in a separate screen. Verify invitation email and partial-failure recovery. |
| Teams | List, create, edit, archive/delete, add/remove members | User-Team Service | API-backed | [teams.index.tsx](./resolve-web/src/routes/teams.index.tsx), [resolve-store.tsx](./resolve-web/src/lib/resolve-store.tsx) | Live membership refresh and permissions need acceptance testing. |
| Roles/RBAC | List permissions, create/edit/delete custom role, assign/revoke user role | RBAC + User-Team | API-backed | [rbac.roles.index.tsx](./resolve-web/src/routes/rbac.roles.index.tsx), [rbac.routes.js](./resolve-rbac-service/src/routes/rbac.routes.js) | Verify default/system roles and assignment semantics with actual tenant records. |
| Global search | Search cases, workflows, tasks, users, teams, roles; paginate/rank | API Composition Service | API-backed | [globalSearchService.ts](./resolve-web/src/services/globalSearchService.ts), [search.service.js](./Api_Composition_Service/src/search/search.service.js) | Test live per-source authorization, unavailable source response, and the 100-result search window. |
| Notifications | Inbox/unread count, polling, mark one read, mark all read | Notification Service | API-backed | [Shell.tsx](./resolve-web/src/components/Shell.tsx), [notifications routes](./Notification_Service/src/notifications/routes.js) | Verify recipient correctness, persistence after restart, and duplicate/outage recovery with Kafka. |
| Public/demo | Landing page includes illustrative static product content; a separate demo CRUD route/API remains | Static frontend / demo API | Not a domain-data screen; demo is separate from main API-backed routes | [index.tsx](./resolve-web/src/routes/index.tsx), [demo.crud.tsx](./resolve-web/src/routes/demo.crud.tsx) | Confirm demo route and `demo_api` are excluded from production flows/builds if production deployment is later enabled. |

### Frontend-wide observations

- No `localStorage` or IndexedDB domain persistence references were found under `resolve-web/src`; domain data is loaded through service APIs.
- API failures are collected in `loadErrors` and displayed with a Retry control in [__root.tsx](./resolve-web/src/routes/__root.tsx). Failed service reads can still leave an individual list empty, but the global error banner distinguishes this from a successful empty result.
- Most route components render `null` while authentication/provider data is loading; the dashboard has an explicit loading state, but many other screens do not. This is a user-visible loading-state gap.
- List search/sort/filter is generally client-side over the bounded provider result, not a per-screen server-paginated query. The 1,000-row cap avoids unbounded retrieval but does not provide complete large-tenant screen pagination.
- `BackendEntity` mappings and enum casts are permissive in [resolve-store.tsx](./resolve-web/src/lib/resolve-store.tsx); contract tests do not cover every frontend DTO against live owner-service responses.

## Section 4 — Business Workflow Assessment

| Lifecycle step | Status | Evidence and gap |
|---|---|---|
| 1. User logs in | **Implemented; not E2E tested** | Frontend calls Authentication Service and keeps the access token in memory while using the refresh cookie. Local example configuration uses mock dependencies; no browser flow was run. |
| 2. User creates a case | **Implemented; persistence not live-verified** | Case creation is idempotent and writes through Case Management. Frontend uses the API response and refreshes state. |
| 3. Case links to active workflow | **Partially coordinated** | Case create includes workflow ID, then frontend separately calls Workflow Service to create an instance. A GET is attempted after failure, but there is no cross-service transaction; the instance create endpoint rejects duplicates rather than accepting an idempotency key. A failure can leave a case without its instance until a retry/reconciliation succeeds. |
| 4. Workflow instance pins version and generates work | **Implemented in source** | Instance references an immutable workflow version; tasks and approvals are created from its snapshot. The workflow builder does not configure approval approvers, so instances with those nodes may fail to start. |
| 5. Tasks are assigned and completed | **Implemented in source; UI partial** | Runtime supports assignments, dependencies, due dates, required-for-stage flags, and completion checks. Frontend dependency editing is limited to one dependency at a time. No real DB execution was performed. |
| 6. Approval is requested and decided | **Implemented for workflow-generated approvals** | Instance creation creates approval rows and outbox events; decisions check authorization, expiration and idempotency. UI can decide and view them but has no explicit standalone request-create action. |
| 7. Workflow gate is checked and stage advances | **Critical gap** | Dedicated stage advancement checks required tasks and pending/rejected/expired approvals. However, the Case `POST /:caseId/transitions` path can independently set gated lifecycle states and only checks that a workflow ID exists. It does not query Workflow Service or check task/approval gates. This violates “cannot bypass via direct API calls.” |
| 8. Documents are uploaded and associated | **Implemented in source; runtime/UI coverage partial** | Document Service persists versions/associations, emits upload/scan events, and gates download by archive/scan/access state. Browser signed-URL and all association contexts are unverified. |
| 9. Audit records are ingested | **Implemented in source; coverage partial** | Service outboxes and Audit Kafka ingestion persist events. No `WorkflowStageAdvanced` event was found in the inspected Workflow/Audit event schema/producer paths, so stage advancement is not demonstrated in Audit. |
| 10. Notifications are generated | **Implemented in source; recipient delivery unverified** | Notification Service resolves users/teams/roles, stores inbox entries with event dedupe, retries and DLQ handling. No Kafka integration run was performed. |
| 11. Case is resolved | **Partially implemented; gate can be bypassed** | Case lifecycle supports `RESOLVED`; its separate transition route is not coupled to workflow completion, so an authorized direct API call can resolve while a workflow still has incomplete tasks/approvals. |
| 12. Full cross-service consistency | **Not demonstrated** | There are separate databases, outboxes, version checks, and idempotency records, but no full lifecycle acceptance or persistence-after-restart evidence. |

## Section 5 — Local Environment Assessment

### Services and commands present

Commands below are package scripts found in the repository. They are **not** a validated native startup sequence; each service still requires its own environment, dependencies, and migrations.

| Service | Package command(s) | Persistence / additional dependencies |
|---|---|---|
| Authentication | `npm run dev` | Redis; User-Team, Organization, RBAC; local signing keys; SMTP for invitations/reset flows. |
| Organization | `npm run dev`; `npm run prisma:deploy` | MySQL + Redis; Kafka enabled for integrated audit events. |
| RBAC | `npm run dev`; `npm run migrate:up` | PostgreSQL + Redis + Kafka; Authentication JWKS. |
| User & Team | `npm start` (runs migrations at startup) | PostgreSQL + Redis + Kafka; Organization, RBAC, Authentication. |
| Case Management | `npm run dev`; `npm run migrate` | PostgreSQL + Redis + Kafka; Authentication, RBAC, User-Team, Workflow. |
| Workflow & Work Execution | `npm run dev`; `npm run migrate` | PostgreSQL + Redis + Kafka; Authentication, RBAC, User-Team, Case Management. No `.env.example` found. |
| Document | `npm start`; `npm run migrate` | PostgreSQL + Redis + Kafka + S3-compatible storage + ClamAV; Authentication, RBAC, User-Team, Case, Workflow. |
| Audit | `npm run dev`; Prisma migration scripts | PostgreSQL + Redis; Kafka when ingestion is enabled; Authentication and RBAC. |
| Notification | `npm start` (runs migrations at startup) | PostgreSQL + Redis + Kafka; Authentication, RBAC, User-Team. No `.env.example` found. |
| API Composition | `npm start` | Redis, Authentication/JWKS, and all downstream HTTP APIs. No `.env.example` found. |
| Web frontend | `npm run dev` | Node/Vite and reachable backend URLs; defaults currently align with Compose-published host ports for several services. |

There is no root `package.json` orchestration script. The services use separate PostgreSQL schemas/databases, migrations, and startup scripts. The repository has no verified command that starts and waits for the full native stack.

### Dependencies and host ports documented by the Compose configuration

These are configuration values, not evidence that the services are running:

- HTTP: Organization `3000`; Compose-published Document `3001` (container `3000`); Compose-published Audit `3002` (container `3000`); Compose-published Case `3003` (container `3002`); Workflow `3004`; Notification `3007`; Composition `3008`; Authentication `4001`; RBAC `4300`; User-Team `8080`; frontend Vite typically `5173`.
- Database ports: MySQL Organization `3307`; PostgreSQL RBAC `5432`, User-Team `5433`, Document `5434`, Audit `5435`, Case `5436`, Workflow `5437`, Notification `5438`.
- Shared dependencies: Redis `6379`; Redpanda Kafka host listener `9092`; SeaweedFS S3 `8333`; ClamAV `3310`; Mailpit SMTP `1025` and UI `8025`.

### Native local blockers and inconsistencies

1. **Port collisions with service `.env.example` values:** Organization and Document both use `3000`; Case and Audit both use `3002`. The frontend defaults instead target the Compose-published Case `3003` and Document `3001`. A native run needs explicit coordinated port overrides and matching frontend URLs.
2. **Dependency endpoint mismatch:** Document `.env.example` specifies S3 `localhost:8334`, Kafka `localhost:9093`, and ClamAV `3311`; root Compose publishes S3 `8333`, Kafka `9092`, and ClamAV `3310`. These values require correction or explicit local services/configuration before using that example with the declared stack.
3. **Authentication example selects mocks:** `resolve-authentication-service/.env.example` sets `USE_MOCKS=true` and user/team and organization URLs to ports `4100` and `4200`. The real services and Compose use User-Team `8080` and Organization `3000`; Compose explicitly sets `USE_MOCKS=false`.
4. **Missing service environment examples:** No `.env.example` was found for Workflow, Notification, or API Composition. Their startup validators require multiple database, Redis, auth, internal-token, and upstream URL values.
5. **Root environment is Compose-oriented:** The root [.env.example](./.env.example) contains Compose service/database variables and placeholder secrets. Service examples also contain host/container-specific URLs such as `host.docker.internal`; do not assume they form a native-host profile.
6. **Migration/startup is heterogeneous:** Organization and Audit use Prisma; RBAC uses node-pg-migrate; Case, Workflow, Document, and User-Team have service scripts; Notification migrates during service startup. Fresh-database order and restart persistence are not documented/tested as one native sequence.
7. **Local readiness is unknown:** Readiness routes exist across most services, and Composition probes them, but no native service dependency failure or full readiness run was performed.

**Conclusion:** A manually assembled native environment may be possible, but the repository does not currently establish a reproducible, Docker-independent local run. Do not call the app locally runnable until the environment profile, startup order, migrations, ports, service health, and a complete browser flow are verified. Docker itself was not run or troubleshot, per scope.

## Section 6 — Testing Assessment

### Test inventory and historical execution evidence

The following execution results are copied from historical reports/session records, not rerun against the current worktree. The older Task 20 report predates current frontend API integration, so its frontend conclusion is stale even though its recorded command results remain historical evidence.

| Component | Tests Available | Tests Executed (historical record) | Result | Missing Validation |
|---|---|---|---|---|
| Authentication | Unit and integration suites under `resolve-authentication-service/tests` | `npm run test:unit` | 21 passed (reported in [Task 20 report](./TASK_20_ACCEPTANCE_REPORT.md)) | Browser login, refresh cookie, MFA, invitation, reset, real-service dependencies. |
| Organization | Unit, integration, and E2E suites under `Organization-Service/tests` | `npm run test:unit`; build | 77 unit tests passed; build passed (historical) | Real MySQL/Redis/Kafka provisioning and multi-tenant UI flow. |
| RBAC | Unit and integration suites under `resolve-rbac-service/tests` | Focused role-service unit test | 6 passed (historical) | Full endpoint/tenant/record-visibility matrix with live services. |
| User & Team | `Resolve-User_Team_Service/tests` | `npm test` | Blocked by PostgreSQL setup; 12 passed, 20 failed with database connection errors (historical) | Re-run with database, migration, Redis, Kafka and owner services available. |
| Case Management | Unit tests and repository integration test | `npm test` | 30 passed, 1 skipped (PostgreSQL integration test) (historical) | Real database plus Workflow/RBAC/Auth coordination and gate-bypass regression. |
| Workflow | Runtime/approval/progression/validation tests and repository integration test | `npm test` | 27 passed, 1 skipped (PostgreSQL integration test) (historical) | Full API progression, cross-service outage/retry, case-instance consistency. |
| Document | Auth/association/scanning/outbox tests and repository integration test | `npm test` | 37 passed, 1 skipped (PostgreSQL integration test) (historical) | Real S3, ClamAV, Kafka, browser preview/download, persistence after restart. |
| Audit | Unit and Kafka-ingestion integration tests | `npm test` | 106 passed, 8 skipped (historical) | Live outbox ingestion, `AUDIT_READ` role matrix, case timeline UI, workflow-stage event coverage. |
| Notification | Processor, consumer, recipient, API tests | `npm test` | 9 passed (historical) | Live recipients, Kafka retry/DLQ, restart persistence/read-state. |
| API Composition | Search, dashboard, health and app tests | `npm test` | 8 passed (historical) | Live downstream fan-out, partial failures, record-level access, aggregate count comparisons. |
| Frontend | Auth permission and API client tests; no route-level E2E suite/script was found | Build, `npx tsc --noEmit`, focused tests, targeted ESLint (Task 21 session record) | Build and type-check passed; 12 focused tests passed; ESLint had 0 errors and 6 Fast Refresh warnings (historical) | No actual browser/API flow, page-level CRUD, API DTO contract suite, or persistence-after-refresh test. |
| Compose configuration | Config syntax check in historical Task 20 report | `docker compose config --quiet` | Passed with placeholder values (historical; not a runtime test) | Docker is deferred; no container or local-stack acceptance is claimed. |

### This audit's execution record

- No tests, builds, linters, migrations, services, databases, or Docker commands were run for this report.
- No test result in this report should be interpreted as a fresh run against the current worktree.
- No full-stack API acceptance, browser E2E, clean-database migration, persistence-after-restart, concurrency, Kafka outage/recovery, scanner, or cross-tenant acceptance result was found.

## Section 7 — Consolidated Gap Register

### G-01 — [P0] Public case lifecycle transitions bypass workflow gates

- **Description:** Case lifecycle logic defines gated states, but repository enforcement only requires `workflow_id`; it does not verify active workflow instance state, current stage, required tasks, or approval decisions. The separate stage-advance API does perform those checks. The case detail status selector calls the lifecycle transition API.
- **Affected service/files:** [Case lifecycle](./Resolve_Case_Management_Service/src/cases/caseLifecycle.js), [Case repository](./Resolve_Case_Management_Service/src/cases/cases.repository.js), [Case routes](./Resolve_Case_Management_Service/src/cases/cases.routes.js), [case detail UI](./resolve-web/src/routes/cases.$id.tsx).
- **Impact:** An authorized direct API caller can enter `REVIEW`, `APPROVED`, `REJECTED`, or `RESOLVED` without satisfying Workflow gates. This undermines the core approval/task rules.
- **Dependencies:** Case Management + Workflow Service contract and canonical lifecycle transition policy.
- **Recommended resolution:** Make every gated lifecycle mutation use the same server-enforced workflow eligibility operation, or reject direct gated transitions unless the workflow service confirms the gate. Ensure the UI cannot take a separate bypass path.
- **Validation criteria:** Public API attempts to approve/resolve with required task incomplete, approval pending, rejected, expired, missing instance, and a direct forged request all fail; a fully eligible case advances once under retries/concurrency.

### G-02 — [P0] No verified native local full-stack startup path

- **Description:** Individual scripts exist, but no tested native orchestration/bootstrap sequence. Listener conflicts, mismatched Document dependency ports, missing Workflow/Notification/Composition env examples, and Authentication mock defaults make a copied local configuration unreliable.
- **Affected service/files:** Root [.env.example](./.env.example), [frontend `.env.example`](./resolve-web/.env.example), service `.env.example` files, [docker-compose.yml](./docker-compose.yml), service package scripts.
- **Impact:** The highest-priority outcome—reproducibly running Resolve locally without Docker—has not been established.
- **Dependencies:** Native PostgreSQL/MySQL/Redis/Kafka/S3/ClamAV/SMTP availability, per-service env, migrations, and startup/readiness ordering.
- **Recommended resolution:** Define and verify a Docker-independent local profile, including unique host ports, real service URLs, required secrets, migrations, dependency startup, and shutdown. Keep Docker support separate and intact.
- **Validation criteria:** Fresh machine with documented native dependencies can configure and launch every service and web app; all readiness checks pass; one authenticated browser lifecycle succeeds and data survives service restarts.

### G-03 — [P1] Case and workflow-instance creation are not one reliable operation

- **Description:** Frontend creates the case and then creates its workflow instance in a second service call. A GET reconciliation is attempted after an error, but the create endpoint has no idempotency contract; failures may leave an orphan case with no instance.
- **Affected service/files:** Frontend [createCase](./resolve-web/src/lib/resolve-store.tsx), [Workflow instance creation](./Resolve_Workflow_Service/src/runtime/runtime.repository.js), Case API.
- **Impact:** User retries and service outages can leave partially created business records and uncertain UI state.
- **Dependencies:** Case and Workflow services, operation IDs/idempotency and reconciliation policy.
- **Recommended resolution:** Make instance creation idempotent and define a durable cross-service create/reconciliation strategy; expose pending/failed state instead of relying only on a synchronous UI retry.
- **Validation criteria:** Simulate Workflow unavailable before/after commit and lost response; retries must converge to exactly one case and one matching instance, with no silent orphan.

### G-04 — [P1] Stage-advance reconciliation is not demonstrated

- **Description:** Case and Workflow maintain operation/idempotency records, which can recover a repeated request. No background reconciliation process or fault-injection evidence was found for the case where Workflow commits but Case fails before recording completion.
- **Affected service/files:** [Case advance controller](./Resolve_Case_Management_Service/src/cases/cases.controller.js), Case command repository, [Workflow progression repository](./Resolve_Workflow_Service/src/runtime/runtime.repository.js).
- **Impact:** An ambiguous timeout or process crash may leave case/workflow state divergent until a caller retries the same command.
- **Dependencies:** Shared operation ID, retry policy, persisted command state and service availability.
- **Recommended resolution:** Specify and implement automatic reconciliation or a documented durable retry mechanism for in-progress operations; expose operation status to callers.
- **Validation criteria:** Kill/fail each service between workflow commit and case commit; after recovery, retries/reconciliation converge once, and no advancement is lost or duplicated.

### G-05 — [P1] Workflow builder cannot define complete runtime nodes

- **Description:** Builder UI only captures node title and type; it does not expose task config, assignment, due date, required flag, approval approver (user/role), reason requirement, or expiry. Existing node edits persist title/type but not config. There are no node-order controls.
- **Affected service/files:** [Workflow builder](./resolve-web/src/routes/workflows.$id.tsx), [node config validation](./Resolve_Workflow_Service/src/workflows/validation.js), [workflow API](./Resolve_Workflow_Service/src/workflows/workflows.routes.js).
- **Impact:** Backend definition features are not fully operable through the product UI; approval nodes without approvers can make workflow-instance creation fail.
- **Dependencies:** Workflow node DTO/config contract and API validation.
- **Recommended resolution:** Add complete config editing and ordering controls and preserve existing node config on edit; validate required approver/config before activation or instance start.
- **Validation criteria:** Create/edit/reorder nested task and approval nodes in UI; activate/start workflow; verify generated runtime assignments, due dates, required gates, approvers and immutable snapshots.

### G-06 — [P1] Frontend operation and scale coverage is incomplete

- **Description:** Organization UI has create/status but no metadata edit; user UI creates/invites and changes status but does not edit profile; approvals UI has no standalone create request; document UI has no version-history path; task editor supports one dependency; many list filters operate on a capped client snapshot.
- **Affected service/files:** [Organization](./resolve-web/src/routes/organization.tsx), [Users](./resolve-web/src/routes/users.index.tsx), [Approvals](./resolve-web/src/routes/approvals.index.tsx), [Documents](./resolve-web/src/routes/documents.index.tsx), [Tasks](./resolve-web/src/routes/tasks.index.tsx), [backend API client](./resolve-web/src/services/backendApi.ts).
- **Impact:** Task 21's “all CRUD operations” and completeness for larger tenants are not met; some data beyond the 1,000-record provider limit is unavailable in screens.
- **Dependencies:** Owner-service endpoint support, per-screen DTOs, and product decisions about supported CRUD.
- **Recommended resolution:** Close the operation matrix for the product scope; move filtering/pagination to APIs and make supported create/update/archive paths explicit.
- **Validation criteria:** Exercise every supported screen operation and multi-dependency/large-list cases; assert response values and persistence after reload.

### G-07 — [P1] Audit UI does not use server filtering or case timeline API

- **Description:** Audit Service supports actor/action/details/resource/date filtering and `/cases/:caseId/timeline`; frontend fetches a capped global page set and filters it in memory. Case detail derives audit count/activity from that provider snapshot.
- **Affected service/files:** [Audit UI](./resolve-web/src/routes/audit.index.tsx), [Audit routes](./Audit_Service/src/modules/audit/audit.routes.ts), [Audit query schema](./Audit_Service/src/modules/audit/audit-query.schema.ts), [case detail](./resolve-web/src/routes/cases.$id.tsx).
- **Impact:** Audit search/timeline can miss records beyond the loaded window and does not verify the intended server-side timeline access path.
- **Dependencies:** Audit pagination/filter DTOs and frontend authentication.
- **Recommended resolution:** Wire list filters and case timeline to Audit Service query endpoints; handle pagination and inaccessible/unavailable responses explicitly.
- **Validation criteria:** Seed >1,000 events and verify actor/action/details/date filters and full case timeline pagination without omissions.

### G-08 — [P1] API contract parity is incomplete

- **Description:** Composition, Notification, and Audit do not have a service OpenAPI file. Implemented operations such as case summary, task search, approval summary, document summary, and RBAC role search are not represented in their owner-service specs.
- **Affected service/files:** [Composition API](./Api_Composition_Service/src), [Notification Service](./Notification_Service/src), [Audit Service](./Audit_Service/src), owner `openapi.yaml` files.
- **Impact:** Frontend/backend DTO drift and unvalidated contracts are more likely; build success cannot establish request/response compatibility.
- **Dependencies:** Current route schemas and response DTOs.
- **Recommended resolution:** Publish missing service specs and update owner specs from actual route contracts; add automated implementation/spec conformance checks.
- **Validation criteria:** Every frontend-used endpoint has a request/response schema test; API contract checks pass against live or contract-test servers.

### G-09 — [P1] Cross-service event and acceptance evidence is incomplete

- **Description:** Outbox and consumer implementations exist, but no complete failure/recovery test was run. No `WorkflowStageAdvanced` event appears in the inspected producer/Audit schemas; user-visible audit may omit a major workflow mutation.
- **Affected service/files:** Service event outboxes, [Workflow runtime repository](./Resolve_Workflow_Service/src/runtime/runtime.repository.js), [Audit event schema](./Audit_Service/src/modules/audit/audit-event.schema.ts), [Notification consumer](./Notification_Service/src/events/kafkaConsumer.js).
- **Impact:** Audit completeness and reliable event delivery remain unproven; business users may not have a durable stage-advance audit record.
- **Dependencies:** Standard event envelope, Audit schema and topic provisioning, outbox commit semantics.
- **Recommended resolution:** Define expected audit/event coverage for stage advancement and verify all outbox producers/consumers with broker outages, duplicate deliveries, and restart recovery.
- **Validation criteria:** Each significant mutation, including stage advancement, yields one immutable audit record; duplicate events do not duplicate effects; outages recover without data loss.

### G-10 — [P1] Full-stack and browser acceptance has not been run

- **Description:** Current evidence is isolated unit/build testing plus historical reports. No current all-service browser flow or cross-tenant acceptance run is recorded.
- **Affected service/files:** Entire repository; especially [resolve-web](./resolve-web), all service migrations, [Task 20 report](./TASK_20_ACCEPTANCE_REPORT.md).
- **Impact:** API availability, actual persistence, CORS, token forwarding, DTO compatibility, service ordering, and cross-service consistency remain unknown.
- **Dependencies:** G-01 through G-09, local environment profile, seeded test identities/tenants.
- **Recommended resolution:** Build a repeatable, non-Docker integration acceptance suite and browser scenario; report blocked dependencies distinctly.
- **Validation criteria:** Run the full lifecycle, unauthorized/cross-tenant attempts, service outage/retry, and restart persistence on a clean local environment with recorded outputs.

### G-11 — [P2] Loading and route-level feedback is inconsistent

- **Description:** Many routes return `null` while provider/auth data is loading; only dashboard clearly shows loading. The root displays global failures/retry, but operation feedback is often `alert()` and lists may appear blank while loading.
- **Affected service/files:** [__root.tsx](./resolve-web/src/routes/__root.tsx), `resolve-web/src/routes/*.tsx`.
- **Impact:** Users may perceive a stalled or empty page during a slow startup or API response.
- **Dependencies:** Frontend route state and API operation lifecycle.
- **Recommended resolution:** Add consistent visible loading/empty/error/retry states without fallback to fake data.
- **Validation criteria:** Simulate slow, empty, unauthorized, unavailable, and recoverable responses on each primary screen.

## Section 8 — Recommended Remaining Implementation Tasks

1. **Enforce workflow gates at the Case API boundary.** Remove or guard lifecycle paths that can set gated states without Workflow eligibility. Make stage completion and lifecycle state changes one canonical server-controlled operation.
2. **Establish native local development.** Specify supported native dependencies, host ports, secrets, URLs, migrations, and startup/readiness order. Correct mock defaults and missing configuration examples. Verify it without relying on Docker.
3. **Finish workflow builder and frontend operation parity.** Expose node configuration/reordering; complete the agreed organization/user/approval/document/task operations; move large list filtering and pagination to service APIs.
4. **Harden cross-service consistency.** Make case-instance creation idempotent and define durable reconciliation for initial create and stage advancement, including ambiguous timeouts.
5. **Complete audit/event integration.** Wire server-side Audit filtering/timeline into the UI and ensure all significant lifecycle operations produce canonical outbox events and immutable records.
6. **Close API contract drift.** Add missing OpenAPI specs and endpoint definitions; test actual DTOs against all frontend-used APIs.
7. **Run full functional acceptance.** Use a clean local database setup and real authentication to test cross-tenant boundaries, every primary CRUD operation, stage gates, documents/scanning, audit/notifications, and persistence after restarts.

## Section 9 — Final Acceptance Assessment

Resolve can be declared functionally complete for the stated local-development priorities only when all of the following are true:

- A documented, reproducible **non-Docker** setup launches every service and the frontend on non-conflicting ports, applies clean migrations, and passes readiness checks.
- The frontend authenticates against real services and every supported production screen operation reads/writes persistent backend data; no route reports false success or silently substitutes sample data.
- Case creation and workflow-instance start converge safely under retries/outages, and all direct lifecycle APIs enforce the same task/approval gates as workflow progression.
- Required tasks, dependencies, approval user/role authorization, expiry, rejection, and concurrent/retried stage advancement are verified through public APIs and the UI.
- Workflow definitions can be fully built/edited in the UI, including nested nodes, assignment/configuration, ordering, and archive/version behavior; existing instances stay pinned to immutable versions.
- Documents can be uploaded, associated, previewed, downloaded, versioned and unlinked in every supported context; scan states persist and pending/infected/archived documents cannot be downloaded.
- Audit and notifications reflect significant business events, enforce authorization/tenant boundaries, deduplicate events, and recover after Kafka/service outages; case timeline pagination is complete.
- Global search, dashboard counts and health are verified against actual tenant-authorized records and correctly represent unavailable dependencies.
- Tests cover service APIs, migrations, frontend interactions, full business lifecycle, cross-service failures, retries/concurrency, and persistence after service restart. Results are captured from the current worktree and distinguish pass/fail/blocked/not-run.

### Three highest-priority areas

1. Enforce workflow task/approval gates on every Case lifecycle path.
2. Establish and verify the Docker-independent local full-stack startup path.
3. Complete cross-service lifecycle reconciliation and run browser-based end-to-end acceptance.
