# Task 20 Acceptance Report

**Assessment:** NOT ACCEPTED — integration and deployment readiness remain incomplete.

This report records checks run in the current working tree on 2026-12-09. It distinguishes isolated unit/build validation from acceptance criteria that require running infrastructure or fully API-backed frontend screens.

## Acceptance summary

| Category | Result | Evidence / limitation |
|---|---|---|
| Functional frontend | **FAIL / partial** | Global search and dashboard use the API Composition Service; the notification dropdown calls Notification Service. Case, workflow, task, approval, document, audit, user, team, organization, and role pages still consume `useResolve()` from `resolve-web/src/lib/resolve-store.tsx`. Their state is browser-local rather than authoritative service data. |
| Persistence | **NOT VERIFIED; frontend criterion fails** | The frontend store reads/writes `localStorage`; document prototype attachments use browser-local storage. No live service restart/persistence test was possible. |
| Authentication | **UNIT TESTED; E2E NOT VERIFIED** | Authentication unit tests passed. No browser login/refresh/logout flow was exercised against a running stack. |
| RBAC / record access / tenant isolation | **UNIT TESTED; full endpoint matrix NOT VERIFIED** | Relevant service authorization tests passed in isolated suites. No cross-service live-token and multi-tenant acceptance run was performed. |
| Workflow, approvals, documents, audit, notifications | **UNIT TESTED; live integration NOT VERIFIED** | Focused tests cover progression, authorization, scan/download gates, outbox/retry, and notification deduplication. No running Kafka, databases, object storage, scanner, or end-to-end UI flow was available. |
| Reliability / concurrency | **PARTIAL** | Isolated retry, idempotency, duplicate-consumption, and concurrency-oriented tests ran in selected suites. Broker/database failure and recovery were not exercised end to end. |
| Contracts | **PARTIAL** | Composition/owner API unit tests passed. OpenAPI files were not updated for the newly added case summary, task search, approval summary, document summary, and role search operations; the new composition API also has no OpenAPI specification. |
| Clean migration and deployment | **NOT VERIFIED** | Compose syntax/configuration validated with placeholder values, but Docker Engine was unavailable. Clean database migrations, image builds, service startup/readiness, persistence across restart, and clean-checkout reproduction were not run. |
| Logging, secret redaction, load/security testing | **NOT VERIFIED** | No dedicated redaction audit, load test, or live security test was run. Isolated authentication and authorization tests are not substitutes for these checks. |

## Checks completed

| Check | Result |
|---|---|
| API Composition Service `npm test` | **8 passed** |
| Case Management `npm test` | **30 passed, 1 skipped** (PostgreSQL integration test) |
| Workflow Service `npm test` | **27 passed, 1 skipped** (PostgreSQL integration test) |
| Document Service `npm test` | **37 passed, 1 skipped** (PostgreSQL integration test) |
| RBAC role-service unit test | **6 passed** |
| Authentication `npm run test:unit` | **21 passed** |
| Organization `npm run test:unit` | **77 passed** |
| Audit Service `npm test` | **106 passed, 8 skipped** |
| Notification Service `npm test` | **9 passed** |
| User & Team `npm test` | **Blocked by unavailable PostgreSQL during migration/setup**; 12 passed and 20 failed with database connection errors |
| `resolve-web` production build | **Passed** |
| Organization Service build | **Passed** |
| Audit Service build | **Passed** |
| Root `docker compose config --quiet` | **Passed with required-variable placeholders** |
| `git diff --check` | **Passed** (line-ending warnings only) |
| Docker Engine availability | **Unavailable**; Docker API pipe did not exist |

## Frontend integration gaps

`resolve-web/src/lib/resolve-store.tsx` persists application state to `localStorage` and creates local demonstration attachment content. The following routes still call `useResolve()` and must be moved to their owning service APIs before the functional and persistence criteria can pass:

- Cases: `src/routes/cases.index.tsx`, `src/routes/cases.$id.tsx`
- Workflows and tasks: `src/routes/workflows.index.tsx`, `src/routes/workflows.$id.tsx`, `src/routes/tasks.index.tsx`
- Approvals and audit: `src/routes/approvals.index.tsx`, `src/routes/audit.index.tsx`
- Documents: `src/routes/documents.index.tsx` (the screen still labels version metadata as mock; uploads use browser-local attachment storage)
- Identity and administration: `src/routes/organization.tsx`, `src/routes/users.index.tsx`, `src/routes/teams.index.tsx`, `src/routes/rbac.roles.index.tsx`

The dashboard, global search, and notification dropdown have API calls, but that does not make the remaining CRUD and workflow interactions server-backed.

## Deployment and contract gaps

1. Start Docker Desktop/Engine and provide real local secrets/configuration before attempting a clean Compose build, migration, and startup. Do not use the placeholders used for syntax-only validation as runtime credentials.
2. Run clean migrations and service readiness checks against fresh databases; then repeat after restart and verify persisted records, outbox delivery, scan results, and notification read state.
3. Run browser-based acceptance flows with real authentication, role boundaries, multiple tenants, and representative CRUD/workflow/document operations.
4. Update owner-service OpenAPI documents and add a composition API specification; validate request/response shapes against the implementations.
5. Add and run live failure/recovery, concurrency, load, and log-redaction checks before claiming reliability or deployment acceptance.
6. Remove or explicitly isolate the remaining prototype `resolve-store` screens and browser-local file path so production routes cannot silently appear successful without server persistence.

## Final decision

The isolated implementation checks are encouraging, and the dashboard/search composition work builds and passes its focused tests. Task 20 is **not complete**: the frontend still has broad browser-local prototype behavior, and live integration/deployment validation could not be performed in this environment. Do not treat this checkout as having passed final acceptance.
