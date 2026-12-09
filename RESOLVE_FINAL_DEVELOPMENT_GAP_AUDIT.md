# Resolve — Final Development Gap Audit

**Audit date:** 2026-12-09  
**Worktree:** master / f152d17 (Task_25_Final_Validation), clean at audit start  
**Method:** Read-only inspection of repository structure, Git history/status, existing reports, service source, migrations, tests, environment examples, and local guides. No service was started and no tests, builds, migrations, or database operations were run for this audit.  
**Scope:** Native local operation and functional completeness. Docker, container builds, and production deployment are excluded.

## Section 1 — Executive Summary

Resolve has a substantial multi-service implementation. The main frontend routes use backend APIs, and all ten backend components have service code, health routes, and local package scripts. Most stateful services include migrations or Prisma schemas. Workflow gates, idempotent workflow-instance creation, case-side stage-advance reconciliation, transactional outboxes, document scan gating, Audit querying, and Notification inbox persistence are implemented in source.

Task 25 recorded a real native local run on 2026-12-09: all ten service readiness endpoints responded ready, the frontend returned HTTP 200, and selected browser flows for sign-in, tenant/user provisioning, workflow setup, team/user creation, and invitation acceptance succeeded. Focused tests also passed. These are meaningful integration results, but they do not amount to full functional acceptance.

**Overall readiness: PARTIAL; not accepted as a fully functional application.** The integrated stack was demonstrated on the validation machine, but the full case-to-resolution lifecycle, real product document upload and scan, end-to-end tenant isolation, restart recovery, and operational reliability scenarios have not been accepted. Task 24 explicitly left initial case/workflow-instance convergence unresolved and Audit case-record authorization incomplete; Task 25 did not close those gaps.

What is supported by evidence:

- The documented native Windows topology was running and ready at the Task 25 final probe. It uses MySQL, PostgreSQL, Redis-compatible storage, Kafka, SeaweedFS S3, ClamAV, and Mailpit; Docker was not used.
- The main service and frontend code has broad CRUD/workflow/document/event implementations, and targeted unit tests passed as listed in the Task 25 report.
- Several real browser operations crossed service boundaries, including invitation delivery and acceptance.

Critical gaps:

- No end-to-end case-to-resolution run with task and approval gates has been performed.
- Initial case creation and workflow-instance creation remain separate service transactions without durable Case-side reconciliation for an ambiguous initial failure.
- Audit APIs scope queries by tenant and permission but do not enforce case-record visibility for the requesting principal.
- Product-level upload, S3 persistence, scan outcomes, and scan-gated download were not exercised; likewise no end-to-end restart, duplicate-event, outbox retry, concurrency, or cross-tenant denial run was completed.
- Several DB-backed test suites remain skipped or blocked; previous reports explicitly state those suites were not run against configured disposable databases.

## Section 2 — Task 25 and Task 24 Reconciliation

Git history establishes the order: a68af86 (final tasks, revised Task 24 work) precedes f152d17 (Task_25_Final_Validation). The current branch is clean and points to the latter. TASK_24_COMPLETION_REPORT.md documents the revised Task 24 changes; TASK_25_FINAL_ACCEPTANCE_REPORT.md documents the later native validation and Task 25 changes. The current files inspected include the corresponding additions from both rounds.

| Area | Revised Task 24 state | Later Task 25 change / evidence | Current assessment |
|---|---|---|---|
| Case lifecycle gates | Added server-side Workflow eligibility checks for gated lifecycle transitions; focused tests passed. | No later report indicates regression; Task 25 did not exercise forged/direct lifecycle transitions against live services. | Implemented, live acceptance pending. Do not count Task 24 tests as a live gate test. |
| Workflow-instance idempotency | Added idempotency key, request fingerprint, and stored response in Workflow DB; DB integration was skipped in Task 24. | Task 25 ran the Workflow repository integration test and reports one pass using its configured local DB URL. Lost-response behavior in the integrated stack remains untested. | Source-backed DB test exists and passed; live ambiguity recovery unverified. |
| Stage-advance retry | Added Case DB pending-command persistence and reconciliation worker; DB and outage validation pending. | Task 25 unit tests passed for Case; no outage/restart reconciliation acceptance was performed. | Implemented; durability under real outage/restart unverified. |
| Workflow builder/runtime | Added task/approval configuration and node ordering. | Task 25 browser-created a workflow with a stage/task node; immutable versions, configuration-to-runtime generation, and approval gate lifecycle were not validated. | Partial acceptance only. |
| Frontend operations | Added multi-dependency editing, org/user edits, approval request, document version UI, and Audit API use. | Task 25 verified a subset of provisioning flows and reran focused frontend client/build checks. Full-screen CRUD, pagination, documents, audit, tasks, approvals, and dashboard acceptance remains open. | Implemented broadly; incomplete browser coverage. |
| Audit | Server-side query and case timeline endpoints added, but Task 24 explicitly says case visibility is not authorization-enforced server-side. | Task 25 did not run a case-level authorization matrix. | Authorization gap remains. Client-side filtering is insufficient. |
| Native environment | Task 24 added/updated examples but did not start the full stack. | Task 25 documented the native stack and reported all ten APIs ready, frontend HTTP 200, and browser smoke operations. | Run demonstrated on one machine; clean-checkout reproducibility is not proven. |
| Events, document scanning, notifications | Task 24 added the Workflow stage event contract/outbox and API specs; no Kafka/scanner live acceptance. | Task 25 readiness showed consumers and scanner dependency available, but did not verify a case lifecycle event chain or product upload/scan. | Source and dependency readiness only; operational flows unverified. |

Task 25-specific fixes present in the current commit include the shared frontend X-Resolve-Client: web header, RBAC approvals.request mapping/grants and migration 0009, a Workflow addStage argument fix, browser-facing CORS allowlists, Notification PostgreSQL offset quoting, and Authentication error-log redaction. Relevant Task 25 focused tests were run after these changes according to its report. Task 24 test outcomes for files changed again in Task 25 should not be treated as final evidence; use later Task 25 results where available.

**Evidence that still needs rerunning or extending against current source:** DB integration tests that were skipped or blocked (especially Case, Workflow full integration, Document, Organization, and RBAC integration); live tests of the Task 24 gate and reconciliation paths; and browser/E2E flows affected by frontend or service contract changes. A prior passing unit test remains useful for its tested logic, but it is not current integration or acceptance evidence. The Task 25 report’s test table is the latest recorded test execution; this audit ran no tests.

## Section 3 — Service-by-Service Status

COMPLETE requires implementation plus required validation evidence. Status reflects current source and recorded tests, not source presence alone.

| Component | Status | Implemented scope and evidence | Main gaps / runtime integration |
|---|---|---|---|
| Authentication Service | PARTIAL | Redis-backed auth/session flows, invitation and password flows, JWT/JWKS, browser-client checks; Task 25 reports browser sign-in and invitation acceptance, plus focused redaction test. | Full auth lifecycle across roles/services is not accepted; reset/invitation expiry and restart/session recovery need broader tests. SMTP is a local dependency for email flows. |
| Organization Service | PARTIAL | Organization lifecycle and initial administrator setup; MySQL/Prisma persistence and migrations; Task 25 reports UI provisioning. Unit suite passed 79 tests; 24 integration tests skipped. | Organization lifecycle/status, membership/roles, partial failures, and DB-backed suites remain incomplete. |
| RBAC Service | PARTIAL | Roles/permissions, frontend mapping, internal authorization API; latest migration grants approvals.request. Task 25 unit suite passed 7 suites/28 tests and migration 0009 applied. | Full integration suite failed because PostgreSQL test-user credentials were rejected. Complete role/permission and tenant enforcement matrix not validated. |
| User & Team Service | PARTIAL | User/team CRUD, membership, invitation integration, relational persistence. Task 25 browser exercised team/user creation and invitation acceptance; 32 tests passed. | End-to-end role/membership changes, team authorization, lifecycle/status edge cases, and restart recovery lack acceptance. |
| Case Management Service | PARTIAL | Case CRUD/history/comments/assignment/status; record authorization; workflow eligibility gate and persisted advance-command reconciliation. 35 tests passed; PostgreSQL integration skipped. | No complete lifecycle test, no initial case/instance convergence mechanism, and no DB-backed retry/concurrency/restart acceptance. |
| Workflow & Work Execution Service | PARTIAL | Definition/stage/node CRUD, versions, runtime tasks/approvals, gate checks, idempotent instance creation and stage progression outbox. Task 25 ran one repository integration test and browser-created a stage/task workflow. | Broader DB integration, approval lifecycle, immutable snapshot semantics, concurrent decisions/advances, and lost-response recovery not proven end-to-end. |
| Document Service | PARTIAL | Six association types in the service model, S3 storage, checksums/versioning, ClamAV scan worker, scan-gated download/preview, archive/unlink APIs, authorization checks. 37 tests passed; one DB test skipped. | No user-facing upload through full stack, no S3 object/version verification. S3 bucket creation is a manual prerequisite; signed URL/browser CORS and infected-file handling unverified. |
| Audit Service | PARTIAL | Kafka event ingestion, persisted records, filters, pagination, case timeline endpoint; Task 25 test report: 107 passed, 8 skipped, one suite skipped. | Case-level record authorization is missing: routes require AUDIT_READ, and repository filters by tenant/case but does not ask whether the user may see that case. Kafka ingestion/dedup/retry not E2E-tested. |
| Notification Service | PARTIAL | Kafka consumer, persistent inbox/read state, recipient resolution/dedup logic; 9 tests passed; schema/repository quote PostgreSQL reserved offset. | No lifecycle-triggered recipient correctness, duplicate/retry/DLQ, read-state restart, or Kafka recovery acceptance. |
| API Composition Service | PARTIAL | Dashboard, global search, health aggregation/composition endpoints; 8 tests passed. | Live downstream degradation behavior, result authorization completeness, large-tenant pagination, and browser dashboard/search acceptance not demonstrated. |
| resolve-web frontend | PARTIAL | API-backed authenticated routes and operations across major modules; selected browser provisioning flows passed. Client tests/lint and production build passed during Task 25. | Full CRUD and operational acceptance incomplete. Lists are generally bounded and client-filtered; complete large-tenant server pagination is absent in several views. No typecheck script is defined (Task 25 report records it unavailable); Task 24 TypeScript compile pass predates Task 25 frontend changes. |

No component meets the strict COMPLETE bar for the requested whole-application acceptance. Task 25 runtime readiness is a point-in-time probe; it does not prove services remain running or recover after restart.

## Section 4 — Business Functionality Assessment

| Capability | Status | Findings |
|---|---|---|
| Case management | PARTIAL | Create/read/update/archive, assignment, history/comments, lifecycle transitions, and stage advance are present. Task 24 added server-side gate enforcement; focused tests support it. The complete task/approval-gated path and direct API deny cases were not run against the integrated stack. |
| Workflow definitions and runtime | PARTIAL | CRUD for definitions/stages/nodes, ordering, activation/archive, version snapshots, instance creation, runtime tasks and approvals are present. Task 25 browser smoke established only workflow/stage/task setup. Runtime generation from all builder configuration and immutable-version behavior remain unaccepted. |
| Tasks | PARTIAL | Creation/editing, multi-dependency support, assignment, required flags, due dates/priority, completion, and deletion are represented. No complete assignment/dependency/gate flow or concurrent completion test was run. |
| Approvals | PARTIAL | Creation, assignment, approve/reject, notes, expiry, duplicate-decision protection, and workflow integration exist in code. Task 25 corrected RBAC grants, but did not exercise the complete approval flow; pending/rejected/expired gating needs DB/live validation. |
| Documents | PARTIAL | Upload/version/association/download/preview/unlink/archive and scan state are implemented. Downloads reject non-clean scan states in the controller. Product UI upload, S3 object/version verification, clean/infected scan, retry/recovery, and browser signed URL behavior were not tested. |
| Audit and notifications | PARTIAL | Audit query filters, pagination, case timeline, event schema and inbox state are implemented. Case-specific authorization is not enforced in Audit itself. No event chain from a completed case to correctly addressed inbox notification has been verified. |
| Organization and administration | PARTIAL | Organization, user/team and role actions exist; selected organization/user/team/invitation flows passed in Task 25. Broader membership, permission, status/invitation lifecycle, and unauthorized cross-tenant actions remain untested. |
| Search and dashboard | PARTIAL | Composition services expose search/dashboard and downstream health data. Unit tests exist for some aggregation behavior. Live filters, degraded-source behavior, authorization, pagination, counts and recent activity are not browser-accepted. |

## Section 5 — Critical Cross-Service Consistency

| Scenario | Current evidence and assessment |
|---|---|
| Case creation then workflow-instance creation | Gap. Frontend calls Case and Workflow separately. Workflow creation is idempotent, but the Case/instance pair is not atomic and there is no durable initial-instance reconciliation after an ambiguous response. A case can remain without a runtime instance until a user/retry path repairs it. |
| Lost response during instance creation | Workflow stores an idempotency key, fingerprint, and original response, so replay with the same key is supported in source. One DB repository integration passed during Task 25. Full browser/network-failure replay and mismatched-key behavior against integrated services were not tested. |
| Workflow outage during stage advance | Case persists pending commands and a reconciler retries with the same operation identity. Unit tests passed, but no actual service outage, process restart, or DB-persisted replay was tested. |
| Pending task blocks progression | Gate logic exists in Workflow. No live DB-backed case with pending task demonstrated rejection through both Workflow advance and Case lifecycle routes. |
| Pending/rejected/expired approval blocks progression | Approval expiration and gate logic are present. No integrated decision/expiry/gate test was executed. |
| Concurrent stage-advance requests | Idempotency and transactional persistence exist in source. No live concurrent request run or race assertion was performed. |
| Duplicate Kafka event delivery | Audit/Notification use event identity and deduplication mechanisms in source. Task 25 did not deliberately redeliver events and inspect persisted outcomes. |
| Audit after mutations | Outboxes/event schemas exist across service paths; Workflow stage event was added. Consumers reached ready in Task 25, but no business lifecycle event-to-Audit assertion was made. |
| Notification generation/read state | Persistent inbox and read endpoints exist. No recipient correctness, duplicate event, or read-state-after-restart test was performed. |
| Document upload and scan | S3 and ClamAV dependencies were available; bucket was created and a prior isolated EICAR stdin scan succeeded. No product upload was performed, so this does not establish object persistence or scan-gated product behavior. |
| Service restart with operation pending | Unverified. Neither pending workflow command, outbox item, scan, nor notification was tested across process restart. |
| Database restart and recovery | Unverified. Task 25 reported migrations and readiness, not a database stop/start persistence run. |

## Section 6 — Native Local Environment

The repository documents and Task 25 reports a native Windows execution profile. This is a meaningful local run, not a portable one-command bootstrap. Dependency install paths, Kafka configuration, SeaweedFS credentials, Redis executable, DB data directories, service-local .env files, and bucket setup are machine-specific. The guides request a second clean-checkout reproduction, which has not been recorded.

| Dependency / service | Configuration in guides and reports | Assessment |
|---|---|---|
| MySQL | 127.0.0.1:3307, resolve_organization | Required by Organization; Task 25 reported listening and migrations. |
| PostgreSQL | 127.0.0.1:5433; separate DBs: resolve_rbac, resolve_user_team, resolve_case, resolve_workflow, resolve_document, resolve_audit, resolve_notifications | Required by seven services; migrations reported applied. RBAC integration test credential mismatch remains. |
| Redis-compatible server | 127.0.0.1:6379 | Auth, cache and service dependencies; Task 25 used a Windows-compatible fork after Memurai installer failure. Local substitution, not production-equivalence evidence. |
| Kafka | 127.0.0.1:9092, KRaft mode | Organization/RBAC/User-Team/Case/Workflow/Document/Audit/Notification use events; Task 25 broker and consumers reported ready. Event delivery/retry not accepted. |
| SeaweedFS S3 | master 9333, volume 8083, filer 8888, S3 8334 | Document dependency; bucket must exist. Task 25 created it after readiness initially failed. No UI upload verified. |
| ClamAV | 127.0.0.1:3310 | Document scan dependency. Isolated EICAR scan succeeded per Task 25; product scan path unverified. |
| SMTP/Mailpit | SMTP 1025, UI 8025 | Invitation/reset email development dependency; invitation email observed during Task 25. |
| APIs | Auth 4001; RBAC 4300; Org 3000; User-Team 8080; Document 3001; Audit 3002; Case 3003; Workflow 3004; Notification 3007; Composition 3008 | Task 25 readiness probes passed at final check. Service-local scripts and dependency startup order are in LOCAL_DEVELOPMENT_GUIDE.md. |
| Frontend | Vite 127.0.0.1:5173 | HTTP 200 in Task 25. Browser CORS and X-Resolve-Client: web changes are present. |

Environment variable groups and migration commands are documented in LOCAL_ENVIRONMENT_CONFIGURATION.md and LOCAL_DEVELOPMENT_GUIDE.md. Each service uses its own .env.example; local credentials remain external. Startup order is documented as dependencies first, then Authentication/RBAC, Organization/User-Team, Case/Workflow, Document/Audit/Notification, Composition, and frontend. Readiness is GET /health/ready. No coordinated shutdown/restart acceptance has evidence in the reports. Docker was not used.

## Section 7 — Test Evidence and Limits

This audit did not execute tests. The following reflects the latest checked-in execution evidence in TASK_25_FINAL_ACCEPTANCE_REPORT.md and LOCAL_TEST_EXECUTION_GUIDE.md.

| Component / command | Test exists / last recorded execution | Result and interpretation |
|---|---|---|
| Frontend API client: npm exec -- vitest run src/services/backendApi.test.ts | Executed Task 25 | Passed: 1 file, 3 tests. Focused API client coverage only. |
| Frontend API lint: npm exec -- eslint src/services/backendApi.ts src/services/backendApi.test.ts | Executed Task 25 | Passed. |
| Frontend production build: npm run build | Executed Task 25 | Passed client, SSR, Nitro. Build is not browser acceptance. |
| Frontend typecheck | npm run typecheck attempted Task 25 | Not available; no typecheck script. Task 24’s earlier npx tsc --noEmit pass predates Task 25 frontend edits and should be rerun for current source if type validation is required. |
| Authentication redaction: npm test -- --runTestsByPath tests/unit/errorHandler.redaction.test.js | Executed Task 25 | Passed one focused test. Task 24’s earlier complete auth suite (66 passed) predates Task 25 changes; Task 25 does not record a complete rerun. |
| RBAC unit: npm run test:unit | Executed Task 25 after permission fix | Passed 7 suites / 28 tests. |
| RBAC full suite: npm test | Executed Task 25 | Failed integration DB auth (test PostgreSQL user password rejected); process stopped. Not a full-suite pass. |
| User & Team: npm test | Executed Task 25 | Passed 3 suites / 32 tests. |
| Organization: npm test | Executed Task 25 | Passed 10 files / 79 tests; 3 integration files / 24 tests skipped. |
| Case: npm test | Executed Task 25 | Passed 35 tests; 1 PostgreSQL integration test skipped. |
| Workflow repository integration: npm test -- tests/workflows.repository.integration.test.js with WORKFLOW_TEST_DATABASE_URL set from local .env | Executed Task 25 | Passed 1 DB integration test. Full suite is not the same as live cross-service acceptance. |
| Document: npm test | Executed Task 25 | Passed 37 tests; 1 DB integration test skipped. |
| Audit: npm test | Executed Task 25 | Passed 12 suites / 107 tests; 8 tests and 1 suite skipped. |
| Notification: npm test | Executed Task 25 | Passed 9 tests. |
| API Composition: npm test | Executed Task 25 | Passed 8 tests. |
| Browser acceptance | Selected flows only, Task 25 | Sign-in, tenant/initial admin, workflow stage/task, team/user, invitation delivered and accepted. Full CRUD and the case lifecycle not run. |
| Live service readiness | Task 25 | Ten APIs ready, frontend HTTP 200 at final probe. Point-in-time availability, not persistence/recovery proof. |

Task 24 recorded additional tests before Task 25, including Case (35 passed/1 skipped), Workflow (30 passed/1 skipped), Document (37 passed/1 skipped), Audit (107 passed/8 skipped), Notification (9), Composition (8), Authentication (66), frontend compile, Audit API test and build. Where Task 25 changed those components, prefer Task 25 results above; where Task 25 did not rerun a suite (notably full Authentication suite), Task 24’s result is historical rather than final-source proof. Neither report records a full end-to-end acceptance run.

## Section 8 — Prioritized Closure Plan

1. **P0 — Complete case-to-resolution E2E:** use a real tenant and active workflow; create case and instance; prove recovery after ambiguous instance creation; complete assigned tasks; create and decide approval; demonstrate pending/rejected/expired gate denial and successful progression; resolve case; assert Case/Workflow/Audit/Notification state.
2. **P0 — Close Audit record authorization:** enforce case access in Audit Service or a trusted authorization boundary before returning case timeline records; test allowed and denied records for same-tenant users and different tenants. Client filtering must not be the control.
3. **P0 — Verify document lifecycle:** upload from UI/API, verify S3 bytes/checksum/version and association, observe ClamAV clean and infected results, assert non-clean download denial and clean preview/download, exercise retry/restart.
4. **P1 — Rerun blocked/skipped database suites safely:** configure disposable test DB users/URLs for RBAC, Organization, Case, Workflow, Document and Audit, then record clean migration and suite output. Do not point tests at non-disposable local data.
5. **P1 — Exercise reliability and consistency:** concurrent/idempotent operations, duplicate Kafka delivery, outbox retry/recovery, consumer restart, stage-advance outage/restart, pending-command reconciliation, and persistence across DB/service restart.
6. **P1 — Complete UI acceptance and authorization:** route-by-route create/read/update/archive/assign/filter/retry, task/approval operations, notification read-state, search/dashboard, tenant-isolation matrix, and record-level permissions.
7. **P2 — Establish reproducibility:** reproduce the documented native setup from a clean checkout with private env files and data directories; report exact dependency/start/migration/readiness/shutdown steps and machine-specific prerequisites. Keep Docker out of scope.
8. **P2 — Contract and scale checks:** compare frontend-used routes/DTOs with owner-service OpenAPI, add or run route-contract checks, and validate list/search behavior beyond current frontend bounds.

**Final decision: NOT ACCEPTED as functionally complete.** Native startup and selected cross-service browser flows were demonstrated; service-level tests provide useful coverage. The P0 business, document, and authorization evidence plus several current-source DB/recovery validations remain outstanding.

## Sources inspected

- TASK_21_TO_23_COMPREHENSIVE_STATUS_AUDIT.md
- TASK_24_COMPLETION_REPORT.md
- TASK_25_FINAL_ACCEPTANCE_REPORT.md
- LOCAL_DEVELOPMENT_GUIDE.md
- LOCAL_ENVIRONMENT_CONFIGURATION.md
- LOCAL_TEST_EXECUTION_GUIDE.md
- Current source in Case Management, Workflow, Audit, Document, Notification, API Composition, Authentication, RBAC, Organization, User & Team, and resolve-web.
- Git status/history: clean worktree at f152d17; parent a68af86 precedes Task 25.
