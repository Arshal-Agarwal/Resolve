# Resolve — Local Test Execution Guide

All commands below are native/local and Docker-free. Run database-backed tests only after starting their required local databases and setting the test-specific environment variables. Results below are from the Task 25 validation session on 2026-12-09.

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
| Case Management | `npm test` from `Resolve_Case_Management_Service` | Passed: 35 tests; 1 PostgreSQL integration test skipped. |
| Workflow DB integration | `npm test -- tests/workflows.repository.integration.test.js` from `Resolve_Workflow_Service` | Passed: 1 database integration test. |
| Document | `npm test` from `Resolve_Document_Service` | Passed: 37 tests; 1 database integration test skipped. |
| Audit | `npm test` from `Audit_Service` | Passed: 12 suites / 107 tests; 8 tests and 1 suite skipped. |
| Notification | `npm test` from `Notification_Service` | Passed: 9 tests. |
| API Composition | `npm test` from `Api_Composition_Service` | Passed: 8 tests. |
| Frontend typecheck | `npm run typecheck` from `resolve-web` | Not available: package has no `typecheck` script. Do not report this as a passing typecheck. |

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
