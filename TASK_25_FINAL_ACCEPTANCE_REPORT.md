# Task 25 — Resolve Local Full-Stack Validation and Final Acceptance

**Validation date:** 2026-12-09  
**Environment:** Windows, native services; Docker was not used.  
**Decision:** **NOT ACCEPTED — local services are available, but mandatory end-to-end acceptance remains incomplete.**

## Executive summary

The application can be started locally against native databases, Redis-compatible storage, Kafka, S3-compatible storage, ClamAV and Mailpit. At the final readiness check, all ten APIs returned `ready` from `/health/ready`, and the frontend returned HTTP 200 on port 5173. Database migrations had been applied in the preceding validation work; the new RBAC migration for approval-request permissions was also applied during this run.

Browser-driven checks established authentication, tenant creation and initial-user provisioning, workflow creation with a stage and task node, team creation, user creation, invitation delivery and invitation acceptance. The API client was corrected to send the browser-client header required by Authentication Service. The browser displayed explicit missing-permission errors for the approval-manager account on administrative screens; this is consistent with the account's narrower role, but the complete authorization matrix was not tested.

The required case-to-resolution lifecycle was **not** completed. Full CRUD coverage of all screens, real document upload and scan, audit/notification verification for a complete case, tenant-isolation scenarios, restart recovery, concurrency, retries and end-to-end idempotency remain unverified. Therefore the application cannot be declared functionally complete from this evidence.

## Service and dependency status

The following status reflects the final readiness probe in this session, not a guarantee that services remain running after the current local processes stop.

| Component | Port(s) | Final status | Evidence / notes |
|---|---:|---|---|
| Authentication Service | 4001 | Ready | `GET /health/ready` returned `ready`; browser sign-in and invitation acceptance were exercised. |
| RBAC Service | 4300 | Ready | `GET /health/ready` returned `ready`; RBAC migration 0009 applied. |
| Organization Service | 3000 | Ready | `GET /health/ready` returned `ready`; organization and initial admin were provisioned through the UI. |
| User & Team Service | 8080 | Ready | `GET /health/ready` returned `ready`; team and user creation were exercised. |
| Document Service | 3001 | Ready | `GET /health/ready` returned `ready` after the S3 bucket was created. |
| Audit Service | 3002 | Ready | `GET /health/ready` returned `ready`; Kafka consumer joined its group. |
| Case Management Service | 3003 | Ready | `GET /health/ready` returned `ready`. |
| Workflow Service | 3004 | Ready | `GET /health/ready` returned `ready`; workflow UI creation and DB integration test succeeded. |
| Notification Service | 3007 | Ready | `GET /health/ready` returned `ready`; Kafka consumer joined its group. |
| API Composition Service | 3008 | Ready | `GET /health/ready` returned `ready`. |
| resolve-web | 5173 | HTTP 200 | Vite development server served the application. |
| MySQL | 3307 | Listening | Isolated local instance; existing port 3306 was left untouched. |
| PostgreSQL | 5433 | Listening | Isolated local instance; existing port 5432 was left untouched. |
| Redis-compatible server | 6379 | Listening | Windows Redis-compatible fork used because the Memurai installer failed with MSI error 1603. |
| Kafka | 9092 | Listening | Native Kafka 4.4.0, KRaft mode. |
| SeaweedFS | 9333, 8083, 8888, 8334 | Listening | Master, volume, filer and S3 gateway were started separately. |
| ClamAV | 3310 | Listening | Native ClamAV daemon; an EICAR stdin scan had succeeded in the preceding validation segment. |
| Mailpit | 1025, 8025 | Listening | SMTP and local mail UI; invitation email delivery was observed. |

### Migrations

The preceding Task 25 validation segment reported successful migrations for Organization, RBAC, User-Team, Case, Workflow, Document, Audit and Notification databases. During this segment, `resolve-rbac-service` ran `npm run migrate:up`: migration `1700000000009_grant-approval-request-to-roles` applied successfully, and a second run reported no pending migrations. Notification's migration and repository SQL quote PostgreSQL's reserved `"offset"` identifier.

The Document Service initially reported its object-storage check as down after restart because its configured bucket did not exist in the newly started SeaweedFS filer. The bucket was created using the service's configured AWS SDK client, after which Document Service readiness returned `ready`. No document was uploaded through the product UI during this validation.

## Browser and business-operation evidence

| Area | Observed operation | Result |
|---|---|---|
| Authentication | Platform and tenant administrator sign-ins | Previously succeeded in the Task 25 session. |
| Organization | Create acceptance tenant, provision initial administrator and accept invitation | Succeeded through browser UI and Authentication Service. |
| Workflow builder | Create workflow, add stage and required task node | Succeeded. A controller/repository `addStage` argument mismatch was fixed and its database integration test passed. |
| Teams | Create Acceptance Review Team | Succeeded; persisted team appeared in the UI. |
| Users | Create an approval-manager user assigned to the team; request invitation | User persisted. The first invitation attempt failed because the shared frontend API client omitted `X-Resolve-Client`; after adding the header, retry succeeded and Mailpit received the invitation. |
| Invitation acceptance | Set a password for the approval-manager user | Authentication endpoint returned HTTP 200; the application loaded under that user's restricted role. |
| Authorization UI | Approval-manager visited the application | Administrative reads displayed explicit `ROLE_READ`, `WORKFLOW_READ`, user and team permission errors. This was not an authorization bypass. |
| Cases, task execution and approvals | Full case lifecycle | Not completed. |
| Documents | Product upload, version history, association, download and scan | Not completed. Dependency readiness and prior isolated S3/ClamAV smoke checks do not prove the product upload flow. |
| Audit and notifications | Verify lifecycle events and inbox state for a completed case | Not completed. Consumers were ready, but lifecycle event and notification assertions were not made. |
| Dashboard, search, roles, audit, notifications and remaining CRUD screens | Full browser acceptance | Not completed screen-by-screen. |

## Reliability, persistence and authorization

| Requirement | Status |
|---|---|
| Browser refresh/new session persistence | Some created organization/workflow/team/user data reappeared from backend services; a systematic refresh/new-session acceptance run was not completed. |
| Database/service restart recovery | Not tested. |
| Kafka consumer restart, duplicate delivery, outbox retry/DLQ | Not tested end-to-end. |
| Failed upload retry and scan recovery | Not tested through the application. |
| Concurrent updates and optimistic conflicts | Not tested end-to-end. |
| Approval-decision and workflow-advance idempotency | Unit/integration coverage exists, but live duplicate/concurrent command acceptance was not run. |
| Cross-tenant authorization | Not tested end-to-end. |
| RBAC permission mapping | Unit suite passed after correcting the missing `approvals.request` mapping and role grants. Full RBAC integration suite remains blocked by its test database credentials. |
| Secret redaction | Focused Authentication regression test passed. No comprehensive log/secret audit was performed. |

## Fresh validation commands and results

Commands were run from the named service directory unless noted. These are fresh results from this validation session.

| Component | Command | Result |
|---|---|---|
| Frontend API client | `npm exec -- vitest run src/services/backendApi.test.ts` | Passed: 1 file, 3 tests. |
| Frontend API client lint | `npm exec -- eslint src/services/backendApi.ts src/services/backendApi.test.ts` | Passed. |
| Frontend production build | `npm run build` | Passed: client, SSR and Nitro builds completed. |
| Authentication | `npm test -- --runTestsByPath tests/unit/errorHandler.redaction.test.js` | Passed: 1 suite, 1 test. |
| RBAC unit | `npm run test:unit` | Passed after the permission correction: 7 suites, 28 tests. |
| RBAC full suite | `npm test` | Failed in `tests/integration/rbac.test.js`: the test attempted PostgreSQL user `test` and received password authentication failure. The run did not exit after the failure and was stopped. |
| RBAC migrations | `npm run migrate:up` | Migration 0009 applied; subsequent run reported no migrations to run. |
| User & Team | `npm test` | Passed: 3 suites, 32 tests. |
| Organization | `npm test` | Passed: 10 test files, 79 tests; 3 integration files / 24 tests skipped by suite configuration. |
| Case Management | `npm test` | Passed: 35 tests; 1 PostgreSQL integration test skipped. |
| Workflow | `npm test -- tests/workflows.repository.integration.test.js` with `WORKFLOW_TEST_DATABASE_URL` set from the service's local `.env` | Passed: 1 database integration test. |
| Document | `npm test` | Passed: 37 tests; 1 database integration test skipped. |
| Audit | `npm test` | Passed: 12 suites, 107 tests; 8 tests and 1 suite skipped. |
| Notification | `npm test` | Passed: 9 tests. |
| API Composition | `npm test` | Passed: 8 tests. |
| Frontend typecheck | `npm run typecheck` | Not available: `resolve-web/package.json` defines no `typecheck` script. This is a missing script, not a type-check pass. |

The full RBAC test failure is a test-environment configuration issue observed in this run; it must be corrected and the integration suite rerun before acceptance.

## Changes made during Task 25 validation

- Added `X-Resolve-Client: web` to the shared frontend API client and a regression test. This allows downstream Authentication Service to enforce its browser-origin/client check on invitation requests.
- Aligned RBAC's frontend permission mapping and role seeds for `approvals.request`; added forward migration `1700000000009_grant-approval-request-to-roles` and updated the architecture contract.
- Fixed the Workflow `addStage` repository/controller argument mismatch.
- Added CORS allowlist/credential support across browser-facing services.
- Quoted Notification's PostgreSQL `"offset"` identifier in the inbox migration and repository.
- Prevented Authentication Service error logs from capturing upstream Axios request data and added a redaction regression test.

These changes do not constitute completion of the full acceptance plan.

## Consolidated remaining acceptance blockers

| Priority | Gap | Required evidence to close |
|---|---|---|
| P0 | No real case-to-resolution scenario has been executed through the integrated services. | Create an active workflow, create a case and workflow instance, complete assigned tasks, request and decide approval, advance stages through enforced gates, resolve the case, and assert state/audit/notification consistency. |
| P0 | Product-level document lifecycle not verified. | Upload a real test document through the UI, associate it to the case, verify S3 bytes and version history, exercise clean and infected scan outcomes, and verify download/preview gates. |
| P0 | Basic tenant isolation and record-level access have not been tested end-to-end. | Repeat case/workflow/task/document/audit requests as a different tenant and verify inaccessible data is concealed and mutations denied. |
| P1 | Full frontend acceptance is incomplete. | Exercise list/read/create/update/archive/assignment/filter/retry for each required screen, including dashboard, tasks, approvals, audit, roles, search and notifications. |
| P1 | Reliability acceptance is incomplete. | Restart databases and services, restart Kafka consumers, deliver duplicate events, force outbox retries, and test failed uploads, concurrency, approval idempotency and stage-advance reconciliation. |
| P1 | RBAC integration test credentials do not match the local PostgreSQL test database. | Provide a dedicated test database/user configuration, run the full RBAC suite and record a pass. |
| P1 | Organization/Audit/Case/Document integration tests were skipped. | Configure their documented test databases/dependencies and run the skipped suites. |
| P2 | No clean-checkout setup was reproduced by a second developer. | Follow the local guides on a clean Windows checkout without relying on the current machine's existing `.env` or databases. |

## Final acceptance decision

**Task 25 is incomplete. Resolve is not accepted as functionally complete.** Local native startup/readiness and several cross-service browser operations were demonstrated, and focused unit/integration suites passed. However, the mandatory full browser acceptance, complete business lifecycle, real upload-and-scan flow, restart/recovery, cross-tenant authorization and reliability criteria were not executed. No claim of full application acceptance should be made until every P0 and P1 item above is validated.

See [LOCAL_DEVELOPMENT_GUIDE.md](./LOCAL_DEVELOPMENT_GUIDE.md), [LOCAL_ENVIRONMENT_CONFIGURATION.md](./LOCAL_ENVIRONMENT_CONFIGURATION.md) and [LOCAL_TEST_EXECUTION_GUIDE.md](./LOCAL_TEST_EXECUTION_GUIDE.md) for reproduction details.
