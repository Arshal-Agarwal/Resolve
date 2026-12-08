# RBAC Service Contract

This contract defines the Resolve RBAC Service as the source of truth for
permission codes, system/custom roles, tenant-scoped user-role assignments,
and effective permissions. It complements §9 of
[Backend_Architecture_and_API_Contracts.md](./Backend_Architecture_and_API_Contracts.md),
which specifies the frontend-to-backend permission mapping and legacy-code
migration rules.

## 1. Ownership and authorization

- RBAC owns the `permissions`, `roles`, `role_permissions`, and `user_roles`
  tables. Other services call RBAC APIs; they do not read or write its
  database.
- A permission is a canonical, case-sensitive backend code. Frontend dotted
  permissions are translated using the complete mapping in the architecture
  contract; the frontend never authorizes a request by itself.
- `user_roles.organization_id` scopes every assignment. A global system role
  (`roles.organization_id IS NULL`) still has a separate assignment for each
  tenant where the user holds it.
- The authenticated tenant comes from the verified `tenantId` claim. A
  request parameter cannot select another tenant's roles or assignments.
- Role data scopes are persisted on the role and are evaluated together with
  the required permission. A scope is not a permission and never grants an
  action by itself.
- Resource services own record facts and tenant-scoped retrieval. They call
  RBAC's internal record-check endpoint with the verified caller access token
  and their service token; RBAC derives subject and tenant from the JWT rather
  than trusting body fields. Resource services must load creator, owner,
  assignee, team, role and related-user facts from storage, not caller input.

## 2. Permission catalog

The catalog is seeded by migration
`1700000000005_align-frontend-permissions-and-roles.js`; data-scope assignments
are added by `1700000000006_add-role-data-scopes.js`. Case lifecycle
permissions are additionally granted to `ORG_ADMIN` and `CASE_MANAGER` by
`1700000000007_add-case-lifecycle-permissions-to-roles.js`; `1700000000008`
aligns the `CASE_REOPEN` description with the lifecycle graph. The catalog includes every
frontend permission plus backend-only operations needed by service APIs.
The permission groups and canonical codes are:

| Group | Canonical codes |
|---|---|
| Dashboard | `DASHBOARD_READ` |
| Organization | `ORG_READ`, `ORG_CREATE`, `ORG_UPDATE`, `ORG_ARCHIVE`, `ORG_LIST`, `ORG_READ_ALL`, `ORG_UPDATE_ALL`, `ORG_SUSPEND`, `ORG_MEMBERSHIP_MANAGE` |
| User | `USER_READ`, `USER_CREATE`, `USER_UPDATE`, `USER_ARCHIVE` |
| Role | `ROLE_READ`, `ROLE_MANAGE`, `PLATFORM_ADMIN_ASSIGN` |
| Case | `CASE_READ`, `CASE_CREATE`, `CASE_UPDATE`, `CASE_ASSIGN`, `CASE_ARCHIVE`, `CASE_BLOCK`, `CASE_REOPEN` |
| Task | `TASK_READ`, `TASK_CREATE`, `TASK_UPDATE`, `TASK_DELETE`, `TASK_ASSIGN` |
| Workflow | `WORKFLOW_READ`, `WORKFLOW_CREATE`, `WORKFLOW_UPDATE`, `WORKFLOW_MANAGE` |
| Approval | `APPROVAL_READ`, `APPROVAL_REQUEST`, `APPROVAL_APPROVE`, `APPROVAL_REJECT` |
| Document | `DOCUMENT_READ`, `DOCUMENT_UPLOAD`, `DOCUMENT_DOWNLOAD`, `DOCUMENT_DELETE` |
| Team | `TEAM_READ`, `TEAM_MANAGE` |
| Audit/security | `AUDIT_READ`, `SECURITY_READ` |
| Notification | `NOTIFICATION_READ`, `NOTIFICATION_MANAGE` |
| Authentication settings | `AUTH_SETTINGS_MANAGE` |

`GET /api/v1/rbac/permissions` returns `{ permissions: [{ id, code,
description }] }`. The `id` is the database UUID and is stable for that
catalog entry. Role responses include both `permissionIds` (for role-editor
forms) and canonical `permissions` codes (for authorization and integrations).
Role create/update requests accept either `permissionIds` or `permissionCodes`,
but not both.

## 3. System-role mappings

The nine frontend role identifiers map to immutable, global system roles:

| Frontend role ID | Backend role code | Scope |
|---|---|---|
| `role-platform-admin` | `PLATFORM_ADMIN` | Platform |
| `role-org-admin` | `ORG_ADMIN` | Organization and team |
| `role-security-analyst` | `SECURITY_ANALYST` | Organization, team, assigned |
| `role-case-manager` | `CASE_MANAGER` | Organization, team, assigned, related |
| `role-workflow-manager` | `WORKFLOW_MANAGER` | Organization, related |
| `role-approval-manager` | `APPROVAL_MANAGER` | Organization, assigned, related |
| `role-compliance-analyst` | `COMPLIANCE_ANALYST` | Organization, team, assigned, related |
| `role-auditor` | `AUDITOR` | Organization, team, related |
| `role-standard-user` | `STANDARD_USER` | Self, related |

Scopes have the exact meanings in architecture contract §10: `platform`
allows cross-tenant records only to the immutable `PLATFORM_ADMIN` system role;
`organization` allows otherwise-authorized records in the active tenant;
`team` requires assignment to one of the caller's current teams; `assigned`
matches the caller, a current team, or any role the caller holds; `related`
matches creator/owner or explicitly related user/role; `self` is limited to
the caller's own profile/self-service record. Parent records in a
`recordChain` must also pass the same role's scope check.

System role API objects retain their database UUID as `id`, expose the stable
prototype identifier as `frontendRoleId`, and use the backend role code as
`name`. Their permission sets exactly match
`resolve-web/src/auth/config/roles.config.ts` after applying the canonical
permission map in §9 of the architecture contract. `ORG_ADMIN` also receives
the backend-only tenant administration permissions `TEAM_READ`, `TEAM_MANAGE`,
`TASK_ASSIGN`, `APPROVAL_REQUEST`, `CASE_BLOCK`, `CASE_REOPEN`,
`NOTIFICATION_READ`, `NOTIFICATION_MANAGE`, `ORG_MEMBERSHIP_MANAGE`, and
`AUTH_SETTINGS_MANAGE`. `PLATFORM_ADMIN` receives the complete catalog.

System roles cannot be renamed, edited, or deleted through the public API.
Custom roles default to `related` and may be configured with any non-platform
scope. Platform scope cannot be granted to a tenant custom role.
Platform-only codes (`ORG_CREATE`, `ORG_ARCHIVE`, `ORG_LIST`, `ORG_READ_ALL`,
`ORG_UPDATE_ALL`, `ORG_SUSPEND`, and `PLATFORM_ADMIN_ASSIGN`) may only be
granted by a caller who has `PLATFORM_ADMIN_ASSIGN`. Assigning the
`PLATFORM_ADMIN` role has the same requirement.

## 4. Custom roles and user assignments

- Custom roles belong to exactly one tenant and may only be listed, read,
  created, updated, or deleted within that tenant.
- `ROLE_READ` is required to read the permission catalog, role definitions,
  and user-role assignments. `ROLE_MANAGE` is required for custom-role
  mutations and assignment/revocation.
- Unknown permission codes or IDs fail validation; duplicate values are
  de-duplicated.
- The first assignment for a user in a tenant becomes primary. An explicit
  `isPrimary: true` promotes the new assignment and demotes the previous
  primary. Revoking the primary deterministically promotes the earliest
  remaining assignment.
- Organization Service provisions a tenant's initial administrator through
  the authenticated internal endpoint
  `POST /internal/v1/provisioning/organization-admin`. The operation is
  idempotent and assigns the global `ORG_ADMIN` role within the supplied
  tenant.
- Revoking an `ORG_ADMIN` assignment is rejected with
  `AUTHZ_LAST_ORG_ADMIN` if it would leave the tenant with no administrator.
  Administrator assignment/revocation is serialized per tenant in the same
  database transaction. A replacement administrator must be assigned before
  the existing final assignment can be revoked.

## 5. Effective permissions and cache

Effective permissions are the distinct union of all permissions reachable
through a user's roles in the current tenant. No role assignment means an
empty set and all protected actions are denied.

RBAC returns effective permissions through
`GET /api/v1/rbac/users/{userId}/permissions` and internal
`POST /internal/v1/authz/check` / `check-bulk`. A user may retrieve their own
permissions; retrieving another user's permissions requires `ROLE_MANAGE`.
Authentication uses this permission result in session/bootstrap responses;
JWTs do not embed roles or permissions.

`POST /internal/v1/authz/record-check` and `record-check-bulk` additionally
require both the internal service token and the caller's verified access
token. They evaluate the requested action permission and record scope on the
same role assignment. The bulk response aligns with checks by array position;
the owning service must apply decisions before pagination, totals, facets,
dashboard counts, or search ranking are calculated. A missing role grant,
tenant mismatch, invisible parent, or non-matching scope returns `false`.

Document Service uses `DOCUMENT_READ` for metadata and version listings,
`DOCUMENT_UPLOAD` for initial uploads and new versions, and
`DOCUMENT_DOWNLOAD` for bytes. It obtains team membership from the
authenticated user's User & Team self-profile and passes those trusted IDs
with the parent Case authorization snapshot. `DOCUMENT_MANAGE` is not a
canonical permission code.

Redis key format is
`resolve:rbac:permissions:{organizationId}:{userId}` (prefix configurable).
The configured TTL is 60 seconds by default. Assignment/revocation and role
permission edits/deletion invalidate affected user entries immediately. Redis
is a cache only: a cache read/write failure is logged and authorization falls
back to Postgres. A failed invalidation is logged and the old entry expires
within the configured TTL.

## 6. API surface and error behavior

The OpenAPI spec at `resolve-rbac-service/docs/openapi.yaml` is the endpoint
source of truth. Public routes are under `/api/v1/rbac`; internal authorization
and provisioning routes are under `/internal/v1`.

| Operation | Required permission |
|---|---|
| List permission catalog, roles, role details, or user roles | `ROLE_READ` |
| Create/update/delete a custom role | `ROLE_MANAGE` |
| Assign/revoke a user role | `ROLE_MANAGE` |
| Read own effective permissions | Self |
| Read another user's effective permissions | `ROLE_MANAGE` |
| Internal permission check / provisioning | Service authentication |
| Internal record-level check | Service authentication and verified delegated access token; role permission and scope must match on the same role |
| Resolve Case assignment role references | Case Management service JWT; system/current-tenant role scope is enforced |

`POST /internal/v1/assignment-targets/roles/resolve` accepts an organization ID
and role references (UUIDs or role names). It returns canonical role UUIDs only
for global system roles and roles owned by that organization; unknown or
ambiguous references have a null ID so Case Management can reject them without
revealing another tenant's custom roles.

Relevant errors include `AUTHZ_FORBIDDEN` (403),
`AUTHZ_SYSTEM_ROLE_IMMUTABLE` (403), `AUTHZ_UNKNOWN_PERMISSION` (400),
`AUTHZ_ROLE_NAME_CONFLICT` (409), `AUTHZ_ROLE_ALREADY_ASSIGNED` (409),
`AUTHZ_LAST_ORG_ADMIN` (409), and `NOT_FOUND` (404). Errors use the
platform-standard error envelope and carry request/trace identifiers.

## 7. Data migration

The alignment migration adds the complete catalog, maps the nine system roles,
converts legacy permission assignments without retaining broad aliases, and
preserves tenant custom-role permissions where an explicit canonical mapping
exists. `CASE_APPROVE` and `APPROVAL_DECIDE` are translated to both
`APPROVAL_APPROVE` and `APPROVAL_REJECT`; `DOCUMENT_READ` retains its metadata
meaning and existing assignments also retain the legacy download behavior
through `DOCUMENT_DOWNLOAD`. Migration
`1700000000006_add-role-data-scopes.js` persists the exact frontend scope
arrays and defaults tenant-defined roles to `related`.
