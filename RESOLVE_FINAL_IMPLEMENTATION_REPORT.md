# Resolve — Final Implementation Report

**Status:** In progress; P0 source fixes implemented and unit-validated, but full local acceptance remains incomplete.  
**Date:** 2026-12-10
**Baseline:** f152d17 (Task_25_Final_Validation).  
**Scope:** Preserve the existing UI and microservice boundaries; native local execution only.

## Verified checklist

| Workstream | Status | Evidence / remaining work |
|---|---|---|
| Verify the development gap audit | Done | Rechecked the Audit authorization and initial Case/Workflow consistency findings against current routes, controllers, repositories and frontend call paths. |
| Case lifecycle gates | Existing implementation retained | Case transitions into gated lifecycle states call Workflow eligibility and fail closed. Case unit coverage passed; live service deny/allow scenario still required. |
| Audit case-level authorization | Implemented in source | Audit timeline now delegates CASE_READ record authorization to Case Management, which uses the same team and RBAC record check as the Case API. Denied/missing cases return 404 before Audit repository access; dependency errors fail closed. Tests and Audit typecheck passed. |
| Durable initial Case/Workflow creation | Implemented in source | Case insert and provisioning command commit in one Case DB transaction. A Case worker retries transient failures with the same tenant/case idempotency key. Workflow accepts that operation only from a signed Case Management service token and persists/replays the original idempotent response. The browser uses the same key. Tests passed. |
| Workflow definitions, tasks and approvals | Existing implementation retained | Task 24/25 code includes node configuration, ordering, dependencies, runtime generation and approval operations. Full DB-backed and browser acceptance remains outstanding. |
| Documents, Kafka events, notifications, search/dashboard, administration | Existing implementations retained | No broad rewrites were made. Real product flows, outage recovery, recipient correctness, complete pagination and route-by-route browser acceptance remain open. |
| Native dependency availability | Passed | MySQL, PostgreSQL, Redis, Kafka, SeaweedFS (master/volume/filer/S3), ClamAV and Mailpit started. All application services and the frontend returned ready/HTTP 200. |
| Migrations | Case migration applied | Case service startup reported successful application of migration 005 to the configured isolated `resolve_case` database. No databases were reset. Other schemas already contained tables and were not migrated in this session. |
| Browser E2E | Not run | No full browser lifecycle is recorded in this run; the web package has no Playwright/Puppeteer dependency or E2E suite. |

## Changes made

### Audit authorization

- Added a Case Management read-access endpoint protected by both a verified user access token and the internal service token.
- Added Audit's delegated case authorization client and CASE_SERVICE_URL configuration.
- Audit case timeline calls now authorize the case before querying tenant-scoped audit rows. Global Audit still requires AUDIT_READ.
- Added allow/deny/unavailable coverage and route tests.

### Durable initial workflow provisioning

- Added 005_workflow_instance_provisioning.sql; the command row is committed atomically with case creation and stores workflow ID, actor, approval reasons, request metadata and a stable idempotency key.
- Added claim, completion, retry, failure and status repository operations.
- Added a Case Management reconciliation worker with bounded exponential backoff and stale-claim recovery after process loss.
- Added a signed internal Workflow provisioning endpoint with case/path validation, required approval-reason validation, assignment/role resolution and Workflow idempotency.
- Updated the frontend Case create request to persist approval reasons with the Case command and use the same deterministic key when it immediately requests instance creation. The durable worker handles timeouts/outages if the browser call fails.
- Added an authorized Case provisioning-status endpoint for observing pending/completed/failed state.

## Files changed

- Audit: Audit_Service/.env.example; src/config/env.ts; src/middleware/authentication.ts; src/modules/audit/audit.authorization.ts; src/modules/audit/audit.routes.ts; src/security/auth.types.ts; src/server.ts; src/types/express.d.ts; unit tests for API, authorization and app dependencies.
- Case Management: new migrations/005_workflow_instance_provisioning.sql; src/cases/cases.controller.js; src/cases/cases.repository.js; src/cases/cases.routes.js; src/cases/cases.validation.js; src/cases/workflowInstanceProvisioner.js; src/security/workflowClient.js; src/server.js; controller, validation and provisioner tests; openapi.yaml.
- Workflow: src/runtime/progression.controller.js; src/runtime/progression.routes.js; src/runtime/progression.validation.js; src/runtime/runtime.controller.js; progression controller/validation tests; openapi.yaml.
- Frontend: resolve-web/src/lib/resolve-store.tsx.
- Local documentation: LOCAL_DEVELOPMENT_GUIDE.md; LOCAL_ENVIRONMENT_CONFIGURATION.md; LOCAL_TEST_EXECUTION_GUIDE.md.

## API and data changes

- Case create optionally accepts workflowApprovalReasons; Case Management stores these values with its provisioning command.
- Case Management exposes GET /api/v1/cases/{caseId}/workflow-instance/provisioning.
- Case Management exposes an internal delegated GET /internal/v1/cases/{caseId}/read-access decision for Audit.
- Workflow exposes an internal POST /internal/v1/cases/{caseId}/workflow-instance, authenticated with a Case Management service JWT and an idempotency key.
- Audit requires CASE_SERVICE_URL for timeline record checks; it forwards the caller's bearer token plus the configured internal service token.
- OpenAPI files for Case Management and Workflow were updated and parsed successfully.

## Tests and validation run

| Command | Result |
|---|---|
| Audit_Service: npm test | Passed 12 suites / 110 tests; 8 tests and 1 suite skipped. |
| Audit_Service: npm run typecheck | Passed. |
| Resolve_Case_Management_Service: npm test | Passed 39 tests; 1 PostgreSQL integration test skipped. |
| Resolve_Workflow_Service: npm test | Passed 32 tests; 1 PostgreSQL integration test skipped. |
| resolve-web: npx tsc --noEmit | Passed after correcting strict index-signature accesses in provisioning status handling. |
| resolve-web: npm run build | Passed; client, SSR and Nitro outputs built. |
| Case and Workflow node --check on changed JavaScript | Passed. |
| Parse Case and Workflow OpenAPI YAML using each service's YAML parser | Passed. |

The service startup applied migration 005 to the configured Case database and the Case readiness check passed. The unit suites do not exercise the new repository SQL against that database, HTTP provisioning across Case and Workflow, persistence/replay after a process restart, or browser behavior.

## Remaining P0/P1 work

- Add a browser E2E harness and dedicated test account/fixtures, then run the end-to-end lifecycle, product document scanning, tenant-isolation, event delivery, and restart/recovery scenarios against the ready stack.
- Exercise migration 005's claim/retry/status SQL against a dedicated disposable Case database and retain the configured database's existing data.
- Run a live Case create while Workflow is unavailable, restore Workflow, and prove worker recovery after an ambiguous response and Case restart.
- Execute full case lifecycle with task dependencies, approval decisions/expiry, both eligible and ineligible gates, stage advancement, resolution and assertions across persisted Case/Workflow/Audit/Notification data.
- Upload actual files through the product path; assert S3 bytes, checksums, versions, clean/infected scan results, signed preview/download and scan-state rejection.
- Validate cross-tenant and record-level allow/deny behavior, duplicate Kafka delivery, outbox retry/DLQ, recipient selection, inbox read state and persistence across restart.
- Complete browser CRUD/operation coverage, server-side pagination/filtering beyond current bounds, contract parity and API contract tests across production routes.
- Rerun blocked/skipped disposable-database suites (RBAC, Organization, Case, Workflow, Document and Audit as configured).

**Implementation verdict:** Two critical source gaps are now addressed with tests. Native dependencies and APIs are running, and Case migration 005 applied. Resolve remains not accepted as complete until browser E2E, database-backed provisioning/recovery, document lifecycle, tenant-isolation and event-delivery evidence passes.
