# User & Team Service — Resolve Task 5

This service owns user profiles/status, teams, and memberships. Administrative
changes are recorded in a transactional audit outbox and relayed asynchronously
to the Audit Service through Kafka.

## Run locally

```powershell
Copy-Item .env.example .env -ErrorAction SilentlyContinue
npm install
docker compose up -d
npm test
```

The default local DB URL uses the Compose credentials. Integration tests delete rows from `users`, `teams`, and `team_members`; use only a disposable test database.

## Public API and auth

Public routes under `/api/v1` require an Authentication Service access JWT. Tenant scope comes only from its `tenantId` claim; query/body organization values do not set tenant scope. Effective permissions are retrieved from RBAC using the caller's bearer token, not trusted from JWT claims. User operations use `USER_CREATE`, `USER_READ`, `USER_UPDATE`, and `USER_ARCHIVE`; team operations use `TEAM_MANAGE` and `TEAM_READ`. RBAC outages fail closed with 503. Cross-tenant resources return 404. Self profile reads are allowed; self PATCH may change only `fullName`. User hard delete and public password changes are not exposed. All creating POSTs require an Idempotency-Key.

Team deletion is archival: the team and its historical membership records are
preserved. `teamId` in a user response is the primary active team and `teamIds`
contains all active memberships. The first team membership becomes primary;
removing or archiving a primary team promotes the oldest remaining membership.
Provisioning does not send an invitation; `POST /api/v1/users/{id}/invitations`
explicitly delegates invitation delivery to Authentication. Role assignments
remain RBAC-owned and are proxied only after tenant-scoped user validation.

## Dependencies and internal routes

Before creating users/teams, the service calls Organization Service at `ORGANIZATION_SERVICE_URL/internal/v1/organizations/{organizationId}` and proceeds only when status is ACTIVE. Configure its service token. The service also requires `RBAC_SERVICE_URL` to retrieve effective permissions on authenticated requests. Missing/unavailable dependencies fail closed.

Internal `/internal/v1` routes require a verified mTLS client certificate or an internal signed JWT containing a `service` claim. Never forward the end-user bearer token. Credential endpoints accept plaintext only on the protected service channel, hash/compare using bcrypt, and never return hashes.

## Local install note

The project uses jose 6 (ESM). The service loads its JWT helpers with dynamic imports for CommonJS compatibility. `package-lock.json` must stay committed in sync with `package.json`; use `npm ci` on clean checkouts.
