# Document Service Contract

## 1. Ownership

Document Service owns document metadata, immutable versions, per-version
malware results, object-storage keys and normalized typed resource
associations. Resource owners remain authoritative for target existence and
visibility. Document
metadata and bytes are exposed only after the caller is authorized for at
least one associated resource.

The canonical routes are `/api/v1/documents/**`. Case-nested compatibility
routes remain:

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

Before returning document metadata, writing an association or generating a
signed URL, Document Service performs these checks:

1. Ask RBAC `POST /internal/v1/authz/check` whether the verified subject in the
   active tenant has the operation permission. This distinguishes a missing
   general capability (`403`) from an inaccessible record (`404`).
2. Resolve the typed association target through its authoritative owner using
   the verified tenant. Missing and cross-tenant targets are indistinguishable
   (`404`).
3. For Cases and runtime tasks/approvals, obtain the parent Case authorization
   context from Case Management. Workflow definitions and runtime resource
   types additionally require their corresponding `WORKFLOW_READ`, `TASK_READ`
   or `APPROVAL_READ` permission.
4. Read the caller's own profile from
   `GET /api/v1/users/{userId}` using the same access token, and take current
   active `teamIds` from that authoritative profile.
5. Ask RBAC `POST /internal/v1/authz/record-check` to evaluate the permission
   and caller's data scope against the Case snapshot. The caller token and
   Document Service credential are both sent to RBAC; RBAC derives actor and
   tenant identity from the token.
6. Query Document Service storage with the verified tenant and normalized
   association IDs. A download URL is generated only after all checks pass,
   the document is not archived and the requested version is marked CLEAN.

The Case record is the authorization chain for documents. A document inherits
its parent's visibility; Document Service does not invent an independent
document relationship that could bypass or contradict Case policy.

| Document operation | Required permission |
|---|---|
| Upload a document or add an association/version | `DOCUMENT_UPLOAD` |
| List the library or read metadata/associations/version metadata | `DOCUMENT_READ` |
| Download or preview a document or historical version | `DOCUMENT_DOWNLOAD` |
| Unlink one association or archive a document | `DOCUMENT_DELETE` |

`DOCUMENT_MANAGE` is not a canonical permission and must not be used.
`DELETE /api/v1/documents/{documentId}` archives the document and does not
delete the object, versions or association history. Unlink removes only the
selected association and never removes shared bytes.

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

## 6. Normalized associations, persistence and signed downloads

The `document_associations` table stores tenant ID, document ID, resource type
and resource ID. Its source-document foreign key is tenant-composite; a
document-to-document association also has a tenant-composite target foreign
key. Case IDs are a nullable compatibility projection, not the association
store. Library queries are tenant-scoped, filter by association and filename,
and return only documents with at least one currently visible association.
Inaccessible association rows are omitted from responses.

The association type enum is `document`, `case`, `case_task`, `workflow_task`,
`workflow` and `approval`. A `document` association links two documents; it
does not represent an unassociated upload. `case_task` denotes an independent
case-created runtime task and `workflow_task` denotes a task instantiated from
a workflow template. When a task has both a case and a workflow, use its
canonical task association and derive its case through the parent rather than
creating duplicate associations.

Idempotency keys are scoped to tenant, user and operation. Concurrent duplicate
uploads serialize against a transaction lock; a replay with the same
fingerprint returns the original response, while a changed request conflicts.
Replays happen only after current permission and resource visibility checks.

Document bytes remain private in S3-compatible storage. The service creates a
60-second signed URL only after `DOCUMENT_DOWNLOAD`, parent Case visibility,
tenant-scoped document lookup, archive checks and a persisted CLEAN scan
result for the requested immutable version. PENDING, SCANNING, INFECTED and
FAILED versions are always blocked; this gate cannot be disabled by
configuration.
Unauthorized requests never receive an object key or signed URL.

The Document Service scan relay claims pending versions with row locks,
downloads private object bytes and scans them using ClamAV. It persists each
version's state, attempt count, completion time, signatures and scanner error.
Transient failures retry with bounded exponential backoff; scanner calls time
out after `SCAN_TIMEOUT_MS`, which must be less than `SCAN_STALE_AFTER_MS`.
Exhausted retries produce a terminal FAILED state. Stale SCANNING claims are
eligible for recovery. The version state update and terminal
`DocumentScanned` outbox row commit in one database transaction, and current
document scan status mirrors only its current version. Historical version
downloads are gated by their own scan result.

## 7. Internal Workflow resource-context endpoint

Workflow & Work Execution implements:

`GET /internal/v1/document-resources/{resourceType}/{resourceId}?organizationId={tenantId}`

The endpoint accepts the shared `X-Internal-Service-Token` and supports
`case_task`, `workflow_task`, `workflow` and `approval`. It returns
`resourceType`, `resourceId`, `organizationId` and nullable `caseId`. The
service validates the resource in the supplied tenant; `case_task` must be an
independent runtime task and `workflow_task` must be instantiated from a
workflow. Tasks and approvals return their owning case ID, which Document
Service then checks using the Case authorization-context and RBAC
record-check contracts. A missing or cross-tenant target returns `404`.

## 8. Configuration and health

The Document Service requires:

- `JWT_JWKS_URL`, `JWT_ISSUER`, `REDIS_URL`;
- `INTERNAL_SERVICE_TOKEN`;
- `RBAC_SERVICE_URL`, `USER_TEAM_SERVICE_URL`,
  `CASE_MANAGEMENT_SERVICE_URL`, `WORKFLOW_SERVICE_URL`;
- positive dependency timeouts (`AUTH_SERVICE_TIMEOUT_MS`,
  `RBAC_SERVICE_TIMEOUT_MS`, `USER_TEAM_SERVICE_TIMEOUT_MS`,
  `CASE_SERVICE_TIMEOUT_MS`, `WORKFLOW_SERVICE_TIMEOUT_MS`).

Liveness is dependency-independent. Readiness includes PostgreSQL, object
storage and the Redis authorization store. Authentication and authorization
calls have explicit timeouts and do not fall back to allow decisions.
