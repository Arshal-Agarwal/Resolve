# Resolve Project: Loose Ends and Gaps

**Status:** Open — final integration and deployment acceptance has not passed.

This is an actionable gap list based on the Task 20 requirements and the validation recorded in [the Task 20 acceptance report](./TASK_20_ACCEPTANCE_REPORT.md). “Not verified” means there is not enough evidence to claim completion; it does not assert that the underlying service is broken.

## P0 — Required before calling the application backend-functional

### 1. Remove browser-local domain state from production screens

`resolve-web/src/lib/resolve-store.tsx` still seeds domain data and persists state in `localStorage`. The following screens still depend on `useResolve()` rather than their owner APIs:

- Cases and case detail: `resolve-web/src/routes/cases.index.tsx`, `resolve-web/src/routes/cases.$id.tsx`
- Workflow definitions and builder: `resolve-web/src/routes/workflows.index.tsx`, `resolve-web/src/routes/workflows.$id.tsx`
- Runtime tasks and approvals: `resolve-web/src/routes/tasks.index.tsx`, `resolve-web/src/routes/approvals.index.tsx`
- Documents and audit: `resolve-web/src/routes/documents.index.tsx`, `resolve-web/src/routes/audit.index.tsx`
- Organization, users, teams and roles: `resolve-web/src/routes/organization.tsx`, `resolve-web/src/routes/users.index.tsx`, `resolve-web/src/routes/teams.index.tsx`, `resolve-web/src/routes/rbac.roles.index.tsx`

For each screen:

- Replace local reads and mutations with authenticated requests to the owning public API.
- Add loading, empty, error, retry, and permission-denied states; do not make a failed request look like an empty successful result.
- Use bounded server-side filtering and pagination.
- Invalidate or refresh related queries after successful mutations.
- Remove sample IDs, seeded domain records, and `localStorage` persistence from production paths.
- Keep only presentation-only state (for example, open modal or selected tab) in browser memory.

### 2. Replace prototype authorization context

`resolve-web/src/auth/context/AuthContext.tsx` currently builds its authorization snapshot from `useResolve()` data. Replace this with permission/role context derived from the authenticated session or an authenticated RBAC bootstrap API. Keep UI permission checks as presentation controls only; every operation must still be authorized by its owning service.

Validate that:

- Canonical backend permission codes are mapped to UI actions in one documented place.
- The permission set is refreshed when the session or tenant context changes.
- Missing, malformed, or unavailable authorization data fails closed.
- The browser cannot grant access by changing local roles, user IDs, organization IDs, or store contents.

### 3. Replace browser-local document storage

`resolve-web/src/services/fileStorageService.ts` and `resolve-web/src/hooks/useFileAttachments.ts` store binary files in IndexedDB. Replace this production flow with Document Service upload, association, preview, download, version, unlink, and archive APIs.

Acceptance checks:

- All supported association types are created through Document Service.
- Upload retry behavior is idempotent.
- UI reflects scan status and blocks preview/download until the server permits access.
- Unlinking one association never deletes a shared binary.
- Browser code never receives storage credentials or object-storage keys.

### 4. Make workflow execution UI server-authoritative

- Replace local checklist toggles and simulated stage progression with runtime task and workflow-instance APIs.
- Render task completion and approval state from persisted runtime records.
- Advance stages only through the server-enforced Case/Workflow progression operation, including required tasks, approval gates, concurrency/version checks, and idempotency keys.
- Connect case creation to the selected active workflow and create or retrieve its pinned workflow instance.
- Use the workflow definition stage/node endpoints for builder operations, including ordering; do not send a prototype-only whole-stage replacement if the API does not support it.
- Correct workflow delete/archive copy so it does not claim that cases are deleted; preserve existing cases and their pinned versions.

### 5. Replace fake audit writes and activity lists

- Stop creating audit entries in the frontend store.
- Use the Audit API for the global audit view and the authorized case activity/timeline API for case detail.
- Ensure every significant mutation is recorded by its owning service/outbox, not by a client-side follow-up request.
- Verify ordering, pagination, immutable records, and authorization for both global and case-scoped views.

### 6. Connect identity and organization administration

Wire organization, user, team, role, membership, invitation, and role-assignment screens to their respective services. Keep organization context bound to the authenticated session; never treat a browser-selected tenant ID as an authorization boundary.

Confirm canonical status mappings (`ACTIVE|INACTIVE|SUSPENDED` versus UI `active|disabled`), multi-team membership behavior, role assignment/revocation, invitation acceptance, and audit events.

## P1 — Required for complete integration confidence

### 7. Finish and validate API contracts

- Update owner OpenAPI documents for the added Case summary, Workflow task search and approval summary, Document summary, and RBAC role search endpoints.
- Add an OpenAPI specification for the API Composition Service.
- Verify the frontend DTO mappings for case lifecycle state, assignments, task status, approval decisions, document associations, user/team status, and timestamps.
- Document which mutations require `Idempotency-Key`, `If-Match`/ETag, or other concurrency controls.
- Add contract tests that compare the implemented routes and response shapes with the published specifications.

### 8. Complete frontend authentication acceptance

The authentication service has unit coverage and the frontend has an AuthProvider, but an end-to-end browser session was not validated. Verify:

- Login, MFA challenge, refresh rotation, logout/revocation, password setup/reset, and invitation acceptance.
- Refresh credentials stay in the intended secure cookie; access tokens are not persisted in local storage.
- Expired, revoked, suspended-user, and suspended-tenant sessions fail safely.
- Protected routes handle unauthenticated and authentication-service-unavailable states correctly.

### 9. Finish all-screen API and permission coverage

Build a route/action matrix mapping each UI operation to a public owner endpoint, required permission, and record-level access rule. Exercise allow and deny cases, including cross-tenant IDs and records outside the caller’s scope. Include every public endpoint—not only the main CRUD routes—and verify that internal service endpoints are never called by browser code.

### 10. Run live integration and persistence tests

With real local dependencies available:

- Run all migrations against fresh, empty databases in the documented order.
- Start the full stack and confirm every readiness endpoint reflects required dependency failures.
- Perform representative create/update/archive operations and verify records survive service restarts.
- Verify object uploads, scan results, outbox records, audit events, notifications, and read state survive restarts.
- Verify Compose service DNS, ports, credentials, readiness dependencies, and startup ordering.

## P1 — Reliability and security validation

### 11. Exercise failure, retry, and concurrency paths end to end

With Kafka/Redpanda and databases running, test broker outages, consumer restarts, duplicate events, exhausted retries/DLQs, and recovery without duplicate effects. Run concurrent case updates, task decisions, approval decisions, workflow stage advances, and idempotent create retries; verify conflicts are surfaced and state does not silently diverge.

### 12. Verify logging and secret handling

Review structured logs and error responses for access/refresh tokens, cookies, passwords, reset/invitation tokens, service credentials, file contents, storage URLs, and sensitive record details. Add automated redaction tests for representative success and failure paths. Confirm browser bundles and deployment configuration contain no service-only secrets.

### 13. Perform bounded security and load testing

Define test environments, data limits, concurrency/rate targets, and expected outcomes before running tests. Cover authentication/authorization denials, tenant isolation, object access, upload limits and scan gates, request validation, rate limiting, and service degradation. Record commands, environment, measured results, and any residual findings; do not infer production readiness from unit tests.

## P2 — Deployment and operator readiness

### 14. Make a clean deployment reproducible

- Document required environment variables and provide a safe example file containing placeholders only.
- Document secret generation, first-run provisioning, migrations, service startup, health checks, and shutdown.
- Document how to build and serve `resolve-web` alongside the backend services; the current root Compose stack is backend-focused.
- Validate the instructions from a clean checkout with Docker Engine available.
- Document backup/restore expectations for relational data and object storage, plus Kafka/outbox operational recovery.

## Previously verified checks and current blockers

The prior acceptance run recorded passing isolated tests for API Composition, Case Management, Workflow, Document, RBAC, Authentication, Organization, Audit, and Notification, along with successful web, Organization, and Audit builds. Exact counts and commands are in [the acceptance report](./TASK_20_ACCEPTANCE_REPORT.md).

The following checks remain blocked or unverified:

- User & Team full test suite could not connect to PostgreSQL during migration/setup.
- Docker Engine was unavailable, so image builds, clean migrations, Compose startup, live readiness, and restart persistence were not tested.
- No live browser end-to-end, broker/database failure-recovery, load, or dedicated secret-redaction run was completed.

## Definition of done

Task 20 can be marked complete only when:

- [ ] Production screens no longer read or mutate seeded domain data through `resolve-store`.
- [ ] Documents use server storage and server-enforced scan/access gates.
- [ ] Workflow/task/approval state and stage advancement are server-authoritative.
- [ ] Audit, notifications, and identity/administration screens use their owning APIs.
- [ ] API specifications and frontend DTO mappings match deployed implementations.
- [ ] Authenticated allow/deny and cross-tenant tests pass across the route/action matrix.
- [ ] Fresh migrations, full Compose startup, health checks, and persistence-after-restart pass.
- [ ] Event retry/DLQ/recovery and concurrent-operation tests pass without duplicate or divergent state.
- [ ] Log/secret-redaction, bounded load, and security checks have recorded results.
- [ ] A clean-checkout deployment can be built and started using the documented procedure.
