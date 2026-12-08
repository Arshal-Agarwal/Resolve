# Document Service Contract

## 1. Ownership

Document Service owns document metadata, versions, scan state, object-storage
keys and typed resource associations. Case Management remains authoritative
for cases and their visibility. Document metadata and bytes are only exposed
after the caller is authorized for the parent case.

The public compatibility routes remain:

`/api/v1/cases/{caseId}/documents/**`

They are owned by Document Service; the case-nested path does not transfer
ownership to Case Management.

## 2. Authentication and tenant context

Every document route requires an Authentication Service RS256 access token.
Document Service:

- verifies its signature with `JWT_JWKS_URL` and validates `JWT_ISSUER`;
- requires `type: "access"`, UUID `sub` and `tenantId`, `tokenId`, `iat` and
  `exp` claims; expired, malformed and refresh tokens are rejected;
- checks Redis markers `session:revoked:{tokenId}`,
  `organization:suspended:{tenantId}`, and
  `organization:membership-revoked:{principalId}:{tenantId}` (using `sub`
  when `principalId` is absent);
- fails closed with `503` if JWKS or Redis cannot be reached.

The tenant and user IDs used in database queries come from those verified
claims, not route, query or body fields. Suspended organizations and revoked
tenant memberships are rejected before document operations.

## 3. Authorization flow and permission mapping

Before any document query, write, idempotency response replay, or signed URL
generation, Document Service performs these checks:

1. Ask RBAC `POST /internal/v1/authz/check` whether the verified subject in the
   active tenant has the operation permission. This distinguishes a missing
   general capability (`403`) from an inaccessible record (`404`).
2. Obtain a tenant-scoped Case authorization context from Case Management.
3. Read the caller's own profile from
   `GET /api/v1/users/{userId}` using the same access token, and take current
   active `teamIds` from that authoritative profile.
4. Ask RBAC `POST /internal/v1/authz/record-check` to evaluate the permission
   and caller's data scope against the Case snapshot. The caller token and
   Document Service credential are both sent to RBAC; RBAC derives actor and
   tenant identity from the token.
5. Query Document Service storage with both the verified tenant and route case
   ID. A download URL is generated only after all checks pass and the scan gate
   allows the file.

The Case record is the authorization chain for documents. A document inherits
its parent's visibility; Document Service does not invent an independent
document relationship that could bypass or contradict Case policy.

| Document operation | Required permission |
|---|---|
| Upload a document | `DOCUMENT_UPLOAD` |
| Add a document version | `DOCUMENT_UPLOAD` |
| List documents or read metadata | `DOCUMENT_READ` |
| List version metadata | `DOCUMENT_READ` |
| Download a document or historical version | `DOCUMENT_DOWNLOAD` |

`DOCUMENT_MANAGE` is not a canonical permission and must not be used. The
Document Service does not currently expose a delete route.

General permission denial returns `403 DOCUMENT_FORBIDDEN`. A missing,
cross-tenant or record-inaccessible case returns `404 CASE_NOT_FOUND`; a
missing document or version returns its corresponding `404`. Dependency
unavailability or invalid dependency data fails closed with `503` or `502`.

## 4. Internal Case authorization-context endpoint

Case Management implements:

`GET /internal/v1/cases/{caseId}/authorization-context`

Required headers:

- `X-Internal-Service-Token`: Document Service's internal credential.
- `Authorization: Bearer <access-token>`: the original, verified caller token.

Case Management verifies both credentials, derives tenant identity from the
access token, and looks up the case using `(tenantId, caseId)`. It returns
`404` for a nonexistent or cross-tenant case. It returns a direct JSON object
with this exact shape (all relationship arrays are present, including when
empty):

```json
{
  "resourceType": "case",
  "resourceId": "33333333-3333-4333-8333-333333333333",
  "organizationId": "22222222-2222-4222-8222-222222222222",
  "creatorUserId": "11111111-1111-4111-8111-111111111111",
  "ownerUserId": null,
  "assignedUserIds": [],
  "assignedTeamIds": [],
  "assignedRoleIds": [],
  "relatedUserIds": [],
  "relatedRoleIds": []
}
```

Relationship facts must come from Case Management's authoritative records.
`creatorUserId` is required; `ownerUserId` may be `null`; all ID arrays are
required and contain no more than 100 values. The response organization and
resource IDs must match the verified tenant and requested case. The endpoint
is internal-only and exists to supply trusted facts to a resource policy
check; it does not replace the subsequent RBAC record check.

Document Service currently fails closed if Case Management is unavailable or
has not implemented this endpoint. It does not treat an unconfigured or
unreachable Case Service as a successful existence check.

## 5. User & Team and RBAC contracts

Document Service obtains current team membership using the existing
self-profile route `GET /api/v1/users/{userId}` and the caller's access token.
It validates `id`, `organizationId`, active `status`, and `teamIds`. It does
not trust team IDs supplied by the browser or a stale token claim.

RBAC's `/internal/v1/authz/check` accepts:

```json
{
  "userId": "11111111-1111-4111-8111-111111111111",
  "organizationId": "22222222-2222-4222-8222-222222222222",
  "permission": "DOCUMENT_READ"
}
```

RBAC's `/internal/v1/authz/record-check` receives the original bearer token,
Document Service credential, `permission`, trusted `teamIds`, and a
`recordChain` containing the Case snapshot. Its response is `{ "allowed":
boolean }`. A false result is not overridden by Document Service.

## 6. Persistence and signed downloads

All document lookups and list/count queries include both
`organization_id = verifiedTenantId` and `case_id = routeCaseId`. A child ID
cannot bypass its Case authorization. Idempotency response records are only
read after current authorization succeeds, and their request fingerprint
includes tenant, user, case and file checksum.

Document bytes remain private in S3-compatible storage. The service creates a
60-second signed URL only after `DOCUMENT_DOWNLOAD`, parent Case visibility,
tenant-scoped document lookup and any enabled clean-scan gate have passed.
Unauthorized requests never receive an object key or signed URL.

## 7. Configuration and health

The Document Service requires:

- `JWT_JWKS_URL`, `JWT_ISSUER`, `REDIS_URL`;
- `INTERNAL_SERVICE_TOKEN`;
- `RBAC_SERVICE_URL`, `USER_TEAM_SERVICE_URL`,
  `CASE_MANAGEMENT_SERVICE_URL`;
- positive dependency timeouts (`AUTH_SERVICE_TIMEOUT_MS`,
  `RBAC_SERVICE_TIMEOUT_MS`, `USER_TEAM_SERVICE_TIMEOUT_MS`,
  `CASE_SERVICE_TIMEOUT_MS`).

Liveness is dependency-independent. Readiness includes PostgreSQL, object
storage and the Redis authorization store. Authentication and authorization
calls have explicit timeouts and do not fall back to allow decisions.
