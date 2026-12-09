# Resolve — Final Acceptance Report

**Verdict: NOT ACCEPTED — full functional acceptance has not been run.**  
**Report date:** 2026-12-10  
**Environment:** All documented native dependencies and application services started and reported ready on their configured local ports. Case migration 005 applied at Case service startup to the configured isolated `resolve_case` database; no database reset was performed.

## Acceptance evidence

| Criterion | Result | Evidence |
|---|---|---|
| Native dependencies running | Passed | MySQL 8 reported ready on 3307; PostgreSQL 17 `pg_isready` accepted on 5433; Redis CLI returned PONG; Kafka broker API probe succeeded on 9092; SeaweedFS master/filer returned HTTP 200 and document readiness confirmed object storage; ClamAV returned PONG; Mailpit API returned HTTP 200. |
| Required service health/readiness | Passed | Auth, RBAC, Organization, User-Team, Document, Audit, Case, Workflow, Notification and API Composition all returned `status=ready`; frontend returned HTTP 200 on port 5173. |
| Migrations | Partial | Case migration 005 applied at service startup. Other existing schemas were already populated; no other migrations were applied in this session. No database was reset. |
| Frontend authentication | Not run | Selected sign-in/invitation flows are documented in the earlier Task 25 acceptance report only. |
| Case/workflow creation and recovery | Unit-tested only | Case worker and Workflow internal endpoint tests pass. No live cross-service call, ambiguous timeout, DB persistence, outage or restart test was run. |
| Full lifecycle and workflow gates | Not run | No case-to-resolution scenario with required tasks and approvals was executed. |
| Document upload/scanning/download | Not run | Task 25 did not perform product-level upload; no current run performed one. |
| Audit and notifications | Unit-tested only | Audit current suite passed after timeline authorization changes. No real Kafka lifecycle events, Audit assertions, recipient checks or notification persistence run occurred. |
| Search and dashboard | Not run | No live frontend route acceptance. |
| Basic authorization / tenant isolation | Partly unit-tested | New Audit route denial and Case record authorization code have tests; no integrated multi-tenant allow/deny matrix was run. |
| Browser/service restart persistence | Not run | No browser E2E harness was installed or exposed, and no process/database restart acceptance was run. |
| Event retry, duplicate delivery, concurrency | Not run end-to-end | Existing service unit tests cover some local logic; no live fault injection or concurrent API acceptance. |

## Current-source test results

- Audit: 110 passed, 8 skipped, 1 suite skipped; TypeScript typecheck passed.
- Case Management: 39 passed, 1 PostgreSQL integration test skipped.
- Workflow: 32 passed, 1 PostgreSQL integration test skipped.
- resolve-web TypeScript check: passed after correcting strict index-signature accesses.
- resolve-web production build: passed (client, SSR and Nitro outputs).
- Native dependency/service readiness: all documented services returned ready after startup; Case logged successful application of migration 005.
- Browser automation availability: no Playwright/Puppeteer package is installed in resolve-web and no browser automation tool is exposed in this session.
- Case and Workflow OpenAPI YAML parsing: passed.

The skipped database tests are not counted as passes. These results do not substitute for service integration or browser acceptance.

## Prior Task 25 evidence retained as historical

TASK_25_FINAL_ACCEPTANCE_REPORT.md reports ten backend APIs ready, frontend HTTP 200, and selected browser setup/invitation flows successful on its validation machine. It also states the full case lifecycle, product document lifecycle, cross-tenant authorization, restart recovery, Kafka retry/deduplication and full screen acceptance were not completed. This report does not promote that historical evidence to current acceptance.

## Final decision

**Resolve is not functionally accepted.** The full native stack is running and reports ready, and Case migration 005 applied successfully. Two source-level P0 gaps (Audit case-record authorization and durable initial Case/Workflow provisioning) have implementation and unit-test coverage. The complete browser scenario, document upload/scan/download assertions, cross-service audit/notification assertions, tenant-isolation matrix, and restart/recovery scenarios remain unexecuted because no browser automation harness is available and no end-to-end test account/fixture is configured. Readiness and unit tests are not substitutes for these acceptance checks.
