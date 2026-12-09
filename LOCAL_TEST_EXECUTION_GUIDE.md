# Resolve — Local Test Execution Guide

All commands below are native/local and Docker-free. Run database-backed tests only after starting their required local databases and setting the test-specific environment variables. The first result table is historical from Task 25; the current change results are recorded at the end.

## Fresh test results

| Service / component | Command | Result |
|---|---|---|
| Frontend API client | `npm exec -- vitest run src/services/backendApi.test.ts` from `resolve-web` | Passed: 3 tests. |
| Frontend API client lint | `npm exec -- eslint src/services/backendApi.ts src/services/backendApi.test.ts` from `resolve-web` | Passed. |
| Frontend build | `npm run build` from `resolve-web` | Passed: client, SSR and Nitro outputs built. |
| Authentication redaction | `npm test -- --runTestsByPath tests/unit/errorHandler.redaction.test.js` from `resolve-authentication-service` | Passed: 1 test. |
| RBAC unit suite | `npm run test:unit` from `resolve-rbac-service` | Passed after the permission-map fix: 7 suites, 28 tests. |
| RBAC integration/full suite | `npm test` from `resolve-rbac-service` | Failed because the integration suite connected as PostgreSQL user `test`, whose password was rejected by the local server. The process did not exit after the failure and was stopped. |
| User & Team | `npm test` from `Resolve-User_Team_Service` | Passed: 3 suites, 32 tests. |
| Organization | `npm test` from `Organization-Service` | Passed: 10 files / 79 tests; 3 integration files / 24 tests skipped. |
| Case Management | `npm test` from `Resolve_Case_Management_Service` | Historical: 35 tests passed; 1 PostgreSQL integration test skipped. Latest: 39 passed, 1 PostgreSQL integration test skipped. |
| Workflow DB integration | `npm test -- tests/workflows.repository.integration.test.js` from `Resolve_Workflow_Service` | Passed: 1 database integration test. |
| Document | `npm test` from `Resolve_Document_Service` | Passed: 37 tests; 1 database integration test skipped. |
| Audit | `npm test` from `Audit_Service` | Historical: 12 suites / 107 tests passed; 8 tests and 1 suite skipped. Latest: 12 suites / 110 tests passed; 8 tests and 1 suite skipped. |
| Notification | `npm test` from `Notification_Service` | Passed: 9 tests. |
| API Composition | `npm test` from `Api_Composition_Service` | Passed: 8 tests. |
| Frontend typecheck | `npx tsc --noEmit` from `resolve-web` | Latest: passed. Package has no `typecheck` script. |

## Run focused suites

```powershell
Set-Location 'D:\Frontend\Resolve\resolve-web'
npm exec -- vitest run src/services/backendApi.test.ts
npm exec -- eslint src/services/backendApi.ts src/services/backendApi.test.ts
npm run build
```

```powershell
Set-Location 'D:\Frontend\Resolve\resolve-authentication-service'
npm test -- --runTestsByPath tests/unit/errorHandler.redaction.test.js
```

```powershell
Set-Location 'D:\Frontend\Resolve\resolve-rbac-service'
npm run test:unit
npm run migrate:up
```

```powershell
Set-Location 'D:\Frontend\Resolve\Resolve-User_Team_Service'
npm test
```

```powershell
Set-Location 'D:\Frontend\Resolve\Resolve_Case_Management_Service'
npm test
```

```powershell
Set-Location 'D:\Frontend\Resolve\Resolve_Workflow_Service'
$databaseLine = Get-Content '.env' | Where-Object { $_ -match '^DATABASE_URL=' } | Select-Object -First 1
$env:WORKFLOW_TEST_DATABASE_URL = $databaseLine.Substring('DATABASE_URL='.Length)
npm test -- tests/workflows.repository.integration.test.js
```

```powershell
Set-Location 'D:\Frontend\Resolve\Resolve_Document_Service'
npm test
```

```powershell
Set-Location 'D:\Frontend\Resolve\Audit_Service'
npm test
```

```powershell
Set-Location 'D:\Frontend\Resolve\Notification_Service'
npm test
```

```powershell
Set-Location 'D:\Frontend\Resolve\Api_Composition_Service'
npm test
```

## Required follow-up validation

Passing unit tests do not establish full-stack acceptance. Before declaring completion:

1. Configure a dedicated RBAC integration-test database/user and rerun `npm test`.
2. Configure and run the skipped Organization, Case and Document database/API integration suites.
3. Run all service tests from a clean database state and save exact exit codes/output.
4. Execute browser CRUD and retry checks across Dashboard, Cases, Workflow Builder, Tasks, Approvals, Documents, Audit, Organizations, Users, Teams, Roles, Search and Notifications.
5. Execute and assert the complete case lifecycle across the actual APIs and databases.
6. Exercise real upload, S3 persistence, ClamAV clean/infected outcomes, event/outbox delivery, audit and notifications.
7. Test restart recovery, duplicate events, retry/DLQ paths, concurrency, idempotency and cross-tenant denials.
8. Use the service-specific contract/OpenAPI tests and verify no browser action silently falls back to prototype data.

Do not treat skipped tests, unit tests or service readiness as evidence that these end-to-end criteria passed.

## Current implementation change checks

Results after adding server-side Audit case authorization and durable initial workflow-instance provisioning:

| Service / command | Current result |
|---|---|
| Audit focused: npm test -- --runTestsByPath tests/unit/audit-api.test.ts tests/unit/audit.authorization.test.ts | Passed: 2 suites / 22 tests. |
| Audit full: npm test | Passed: 12 suites / 110 tests; 8 tests and 1 suite skipped. |
| Audit TypeScript: npm run typecheck | Passed. |
| Case Management: npm test | Passed: 39 tests, 1 PostgreSQL integration test skipped. |
| Workflow: npm test | Passed: 32 tests, 1 PostgreSQL integration test skipped. |
| Frontend TypeScript: npx tsc --noEmit from resolve-web | Passed after correcting strict index-signature accesses in provisioning status handling. |
| Frontend production build: npm run build from resolve-web | Passed; client, SSR and Nitro outputs built. |

These are unit/API tests and frontend build checks. They do not verify cross-service provisioning with live services, a browser session, or recovery after a process/database restart. On 2026-12-10 all documented native dependencies and application readiness endpoints passed; Case migration 005 applied at startup. No full lifecycle scenario was run because this checkout has no installed browser E2E harness or configured end-to-end fixture.

## Native orchestrator checks

Results from the one-command startup implementation:

| Command/check | Result |
|---|---|
| `npm run dev:check` | Passed against current local configuration: Node/npm/Java, paths, all service environment files, native readiness probes, and all backend/frontend health endpoints. |
| `npm run dev` | Passed in reuse mode: all 10 native dependencies and 11 app endpoints were healthy and reused; frontend URL printed. No duplicate service processes were started. A clean cold-start of dependencies was not attempted because those data-bearing services were already running. |
| `npm run dev:status` | Passed; reported supervisor state, process ownership and component readiness. After stop, healthy pre-existing services appeared as external and remained running. |
| Duplicate `npm run dev` | Passed; detected the active supervisor and exited without starting duplicates. |
| `npm run dev:stop` | Passed in reuse mode; stopped the supervisor and left externally owned services healthy. |
| `npm run dev:test:process` | Passed; verified Job Object descendant cleanup, verified owned-tree stop, unrelated process preservation, and log secret redaction. |
| Preflight missing-executable injection | Passed; a command-scoped nonexistent MySQL path was reported by variable/path and returned nonzero. The override was removed after the check. |
| PowerShell parse checks | Passed for all orchestrator scripts. |

Port-conflict simulation was not performed because all configured ports were occupied by their intended healthy services. The process-manager tests cover owned process-tree cleanup without touching application ports or data. For the one-command end-to-end run, all services were already running, so automatic cold-start arguments for MySQL/PostgreSQL/Kafka/SeaweedFS/ClamAV/Mailpit still require verification on a stopped but safely preserved native environment.
